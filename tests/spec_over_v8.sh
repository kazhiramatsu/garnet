#!/bin/bash
# What garnet does as the specification says where V8 does not, so no V8-differential fixture can hold it (Session 371,
# test262): an assignment that reads and writes `o[k]` converts an object key once (V8 converts it twice); a class field
# named by an escaped contextual keyword before a line break is that field (the oracle's TypeScript transpile misreads
# it); TSAOT_UNHANDLED_REJECTIONS=none leaves a rejection nothing handles unreported (Node's --unhandled-rejections=none).
set -e
cd "$(dirname "$0")/.."
ROOT="$(pwd)"
CC="${TSAOT_CC:-gcc -O2}"
TSAOT_LDLIBS="${TSAOT_LDLIBS:-}"
. "$ROOT/scripts/lib/mimalloc_flags.sh" || exit 1
. "$ROOT/scripts/lib/regexp_link_flags.sh" || exit 1
tmp=$(mktemp -d); fail=0
$CC -c runtime/ts_rt.c -Iruntime -o "$tmp/rt.o" 2>/dev/null

check() { # <name> <source> <expected output, lines joined by |> [env for the run]
  { echo '// @ts-nocheck'; cat <<< "$2"; } > "$tmp/t.ts"   # (printf would read the source's \u escapes)
  if ! TSAOT_UNTYPED=1 node exporter/exporter.js "$tmp/t.ts" "$tmp/t.json" "$tmp/tl.json" >/dev/null 2>&1; then
    echo "[spec-over-v8] FAIL: $1 refused"; fail=1; return
  fi
  analyzer/target/release/tsaot "$tmp/t.json" emit > "$tmp/t.c" 2>/dev/null
  tsaot_prepare_regexp_objs "$tmp/t.c" "$tmp" >/dev/null 2>&1; tsaot_prepare_unicode_objs "$tmp/t.c" "$tmp" >/dev/null 2>&1
  tsaot_prepare_fetch_runtime "$tmp/t.c" "$tmp" "$tmp/rt.o" >/dev/null 2>&1
  $CC "$tmp/t.c" "$TSAOT_FETCH_RT_OBJ_ARG" $TSAOT_REGEXP_OBJ_ARGS $TSAOT_UNICODE_OBJ_ARGS -Iruntime -lm $TSAOT_FETCH_LDLIBS $TSAOT_LDLIBS -o "$tmp/t" 2>/dev/null
  got=$(env ${4:-} "$tmp/t" 2>&1 | tr '\n' '|')
  if [ "$got" != "$3" ]; then echo "[spec-over-v8] FAIL: $1 got '$got' expected '$3'"; fail=1; fi
}

check "an object key converted once" 'let n = 0; const key = { toString() { n++; return "p"; } }; const o = {};
o[key] ^= 1; o[key] += 2; o[key]++; ++o[key]; o[key]--; o[key] ??= 5; o[key] ||= 6;
console.log(n, JSON.stringify(o));' "7 {\"p\":4}|"
check "escaped keyword fields" 'class C {
  g\u0065t
  a() { return 1; }
  static stati\u{63}
  ["b"] = 2;
}
const c = new C();
console.log(Object.keys(c).join(), Object.keys(C).join(), c.a(), c.b);' "get,b static 1 2|"
check "an unhandled rejection, none" 'Promise.reject(new Error("x")); setTimeout(() => console.log("still running"), 0);' "still running|" "TSAOT_UNHANDLED_REJECTIONS=none"
check "a top-level await's rejection, none" 'await Promise.reject(new Error("tla"));' "tsaot: Unhandled promise rejection: Error: tla|" "TSAOT_UNHANDLED_REJECTIONS=none"
check "an unhandled rejection, default" 'Promise.reject(new Error("x")); setTimeout(() => console.log("still running"), 0);' "tsaot: Unhandled promise rejection: Error: x|"

[ $fail -eq 0 ] && echo "[spec-over-v8] PASS: object keys converted once, escaped keyword fields, unhandled rejections none"
exit $fail
