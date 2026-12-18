#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT="$(pwd)"
CC="${TSAOT_CC:-gcc -O2}"
TSAOT_LDLIBS="${TSAOT_LDLIBS:-}"
. "$ROOT/scripts/lib/mimalloc_flags.sh"
. "$ROOT/scripts/lib/regexp_link_flags.sh"

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

TSAOT="$ROOT/analyzer/target/release/tsaot"
EXPORTER="$ROOT/exporter/exporter.js"
[[ -x "$TSAOT" ]] || (cd "$ROOT/analyzer" && cargo build --release --quiet)
[[ -f "$EXPORTER" ]] || (cd "$ROOT/exporter" && ./node_modules/.bin/tsc exporter.ts class_extract.ts --module commonjs --target es2020 --skipLibCheck --moduleResolution node --esModuleInterop)

RT_OBJ="$tmp/ts_rt.o"
$CC -c runtime/ts_rt.c -Iruntime -o "$RT_OBJ" 2>"$tmp/rt.err"
if nm -u "$RT_OBJ" 2>/dev/null | grep -q 'curl_'; then
  echo "[fetch-aot] FAIL: default runtime object still references curl"
  nm -u "$RT_OBJ" | grep 'curl_'
  exit 1
fi

emit_ts() {
  local name="$1"
  (cd exporter && node exporter.js "$tmp/$name.ts" "$tmp/$name.json" "$tmp/$name.l.json") 2>"$tmp/$name.exp.err"
  "$TSAOT" "$tmp/$name.json" emit > "$tmp/$name.c" 2>"$tmp/$name.emit.err"
}

cat > "$tmp/nofetch.ts" <<'TS'
export const enum MessageType { Request = 1, Response = 4 }
console.log(MessageType.Request, MessageType["Response"]);
TS
emit_ts nofetch
if grep -q 'TSAOT_NEEDS_FETCH' "$tmp/nofetch.c"; then
  echo "[fetch-aot] FAIL: no-fetch program emitted fetch marker"
  exit 1
fi
if grep -Eq 'ts_fnval_global_fetch|ts_global_set(_enumerable)?\("fetch"|ts_fetch\(' "$tmp/nofetch.c"; then
  echo "[fetch-aot] FAIL: no-fetch program emitted fetch adapter/setup"
  exit 1
fi
tsaot_prepare_fetch_runtime "$tmp/nofetch.c" "$tmp" "$RT_OBJ"
if [[ "$TSAOT_FETCH_RT_OBJ_ARG" != "$RT_OBJ" || -n "$TSAOT_FETCH_LDLIBS" ]]; then
  echo "[fetch-aot] FAIL: no-fetch program switched runtime/link flags"
  exit 1
fi
tsaot_prepare_regexp_objs "$tmp/nofetch.c" "$tmp"
tsaot_prepare_unicode_objs "$tmp/nofetch.c" "$tmp"
$CC "$tmp/nofetch.c" "$TSAOT_FETCH_RT_OBJ_ARG" $TSAOT_REGEXP_OBJ_ARGS $TSAOT_UNICODE_OBJ_ARGS -Iruntime -lm $TSAOT_LDLIBS -o "$tmp/nofetch"
[[ "$("$tmp/nofetch")" == "1 4" ]]

cat > "$tmp/fetch.ts" <<'TS'
async function main(): Promise<void> {
  const r = await fetch("https://example.com/");
  console.log(r.status >= 0);
}
TS
emit_ts fetch
grep -q 'TSAOT_NEEDS_FETCH' "$tmp/fetch.c" || {
  echo "[fetch-aot] FAIL: fetch call did not emit fetch marker"
  exit 1
}
# (fetch is a host global Node makes enumerable: ts_global_set_enumerable since Session 370's 5860fe5)
grep -Fq 'ts_global_set_enumerable("fetch", ts_make_global_fn(ts_fnval_global_fetch,' "$tmp/fetch.c" || {
  echo "[fetch-aot] FAIL: fetch program did not register global fetch"
  exit 1
}
tsaot_prepare_fetch_runtime "$tmp/fetch.c" "$tmp" "$RT_OBJ"
if [[ "$TSAOT_FETCH_RT_OBJ_ARG" == "$RT_OBJ" || "$TSAOT_FETCH_LDLIBS" != "-lcurl" ]]; then
  echo "[fetch-aot] FAIL: fetch program did not switch to fetch runtime/link flags"
  exit 1
fi
if ! nm -u "$TSAOT_FETCH_RT_OBJ_ARG" 2>/dev/null | grep -q 'curl_'; then
  echo "[fetch-aot] FAIL: fetch runtime object does not reference curl"
  exit 1
fi
tsaot_prepare_regexp_objs "$tmp/fetch.c" "$tmp"
tsaot_prepare_unicode_objs "$tmp/fetch.c" "$tmp"
$CC "$tmp/fetch.c" "$TSAOT_FETCH_RT_OBJ_ARG" $TSAOT_REGEXP_OBJ_ARGS $TSAOT_UNICODE_OBJ_ARGS -Iruntime -lm $TSAOT_FETCH_LDLIBS $TSAOT_LDLIBS -o "$tmp/fetch.bin"

cat > "$tmp/fetch_value.ts" <<'TS'
export const enum Name { fetch = 3, Request = 4 }
console.log(Name.fetch, Name.Request);
const globals = globalThis;
console.log(typeof globals.Request);
const f = globalThis["fetch"];
console.log(typeof f);
TS
emit_ts fetch_value
grep -q 'TSAOT_NEEDS_FETCH' "$tmp/fetch_value.c" || {
  echo "[fetch-aot] FAIL: globalThis fetch value did not emit fetch marker"
  exit 1
}

echo "[fetch-aot] PASS: fetch marker controls libcurl runtime linkage"
