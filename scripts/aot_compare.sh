#!/usr/bin/env bash
# tsc-ts, the TypeScript compiler written in TypeScript, compiled by garnet and by other ahead-of-time compilers: what the build
# takes, what comes out, and how fast that is (docs/aot_compare.md). Linux, on GitHub's runners (.github/workflows/aot_compare.yml).
#
#   scripts/aot_compare.sh build WHO WORK    WHO: garnet, garnet-plain, bun, bun-jit, perry, node -> WORK/WHO/{run,build.tsv,build.log,...}
#   scripts/aot_compare.sh run WORK [ROUNDS] every WHO that WORK has, in turns on this machine -> WORK/results.tsv and a table
#
# A compiler that does not get through is a row that says where it stopped.
set -uo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"; cmd="${1:-}"
. "$ROOT/benchmarks/aot_compare/versions.sh"
UP="$ROOT/benchmarks/tsc_ts_native/upstream"
sources() { # the program, as every one of them gets it
  [[ -d "$W/tsc-ts" ]] && return 0
  git clone -q "$(sed -n 's/^repository=//p' "$UP/fork.pin")" "$W/tsc-ts" && git -C "$W/tsc-ts" checkout -q "$(sed -n 's/^commit=//p' "$UP/fork.pin")" || exit 1
  (cd "$W/tsc-ts" && npm install --ignore-scripts --no-audit --no-fund > "$W/npm.log" 2>&1 &&
    npm install --ignore-scripts --no-audit --no-fund --no-save "@scriptc/threads@$SCRIPTC_VERSION" "@scriptc/experimental@$SCRIPTC_VERSION" "@scriptc/types@$SCRIPTC_VERSION" "@types/node@$NODE_TYPES_VERSION" >> "$W/npm.log" 2>&1) ||
    { tail -5 "$W/npm.log"; exit 1; }
}
build() {
  local who="$1" d="$W/$1" from rc; mkdir -p "$d"; from="$W/tsc-ts/packages/tsc-ts"
  local timed=(/usr/bin/time -o "$d/time" -f '%e %U %S %M' timeout 2700) tool=()
  sources
  case "$who" in
    bun|bun-jit) npm install --prefix "$d/tool" --no-audit --no-fund "bun@$BUN_VERSION" > "$d/tool.log" 2>&1 || exit 1; tool=("$d/tool/node_modules/.bin/bun"); "${tool[@]}" --version > "$d/version" ;;
    perry) npm install --prefix "$d/tool" --no-audit --no-fund "@perryts/perry@$PERRY_VERSION" > "$d/tool.log" 2>&1 || exit 1; tool=("$d/tool/node_modules/.bin/perry"); "${tool[@]}" --version > "$d/version" ;;
    node) node --version > "$d/version" ;;
    garnet*) git -C "$ROOT" rev-parse --short=10 HEAD > "$d/version" ;;
  esac
  case "$who" in
    bun)     (cd "$from" && "${timed[@]}" "${tool[@]}" compile src/main.ts --outfile "$d/program") > "$d/build.log" 2>&1 ;;
    bun-jit) (cd "$from" && "${timed[@]}" "${tool[@]}" build --compile --bytecode --format=esm --production src/main.ts --outfile "$d/program") > "$d/build.log" 2>&1 ;;
    # (for a plain CPU, as the others: by itself it compiles for the machine's own, whose SVE instructions its assembler refuses)
    perry)   (cd "$from" && PERRY_TARGET_CPU=generic "${timed[@]}" "${tool[@]}" compile src/main.ts -o "$d/program") > "$d/build.log" 2>&1 ;;
    node)    (cd "$from" && "${timed[@]}" npx tsc --outDir "$d/js" --rootDir .. --target es2024 --module nodenext --moduleResolution nodenext --strict --skipLibCheck --types node src/main.ts) > "$d/build.log" 2>&1
             printf '{"type":"module"}\n' > "$d/js/package.json"
             printf '#!/usr/bin/env bash\nexec node "$(dirname "$0")/js/tsc-ts/src/main.js" "$@"\n' > "$d/program"; chmod +x "$d/program"
             mkdir -p "$d/js/node_modules/@scriptc" && cp -RL "$W/tsc-ts/node_modules/@scriptc/"{threads,experimental} "$d/js/node_modules/@scriptc/" ;;
    garnet|garnet-plain)
             # garnet: with the entry that its benchmark has (a worker's memory, the threads started together: benchmarks/tsc_ts_native/upstream).
             # garnet-plain: the program's own main.ts, as the others get it
             local entry="$UP"
             if [[ "$who" == garnet-plain ]]; then
               entry="$d/entry"; mkdir -p "$entry"; cp -R "$UP/garnet" "$UP/tsconfig.json" "$UP/fork.pin" "$entry/"; printf "import '../src/main.js';\n" > "$entry/garnet/main.ts"
             fi
             TSAOT_TSC_TS_ENTRY="$entry" TSAOT_PGO=off TSAOT_UNITS_JOBS="$(nproc)" TSAOT_NATIVE_CC="${TSAOT_CC:-clang -O2} -fomit-frame-pointer" TSAOT_HOST_CC="${TSAOT_CC:-clang -O2} -fomit-frame-pointer" \
               "${timed[@]}" bash "$ROOT/scripts/build_tsc_ts_native.sh" "$W/tsc-ts" "$d/work" > "$d/build.log" 2>&1
             [[ ! -x "$d/work/tsc-ts" ]] || cp "$d/work/tsc-ts" "$d/program" ;;
    *) echo "unknown: $who" >&2; exit 2 ;;
  esac
  rc="$(sed -n 's/^Command exited with non-zero status //p' "$d/time")"; rc="${rc:-0}"
  [[ "$who" == node && -s "$d/js/tsc-ts/src/main.js" ]] && rc=0
  [[ -x "$d/program" || "$rc" != 0 ]] || rc="no program"
  { printf 'build.status\t%s\n' "$rc"
    [[ "$rc" == 0 ]] || printf 'build.said\t%s\n' "$(grep -vi "warning" "$d/build.log" | grep -i -m1 "^error\|error:" | sed "s|$W/||g" | tail -c 160)"
    tail -1 "$d/time" | awk '{printf "build.wall\t%s\nbuild.cpu\t%.2f\nbuild.memory\t%s\n", $1, $2 + $3, $4}'
    [[ ! -x "$d/program" ]] || { [[ "$who" == node ]] || { cp "$d/program" "$d/stripped"; strip "$d/stripped" 2> /dev/null || true
      # (what a compiler appends behind the sections is not to be stripped: the smaller file counts only where it still runs)
      "$d/stripped" --version > /dev/null 2>&1 && printf 'size.stripped\t%s\n' "$(stat -c %s "$d/stripped")"; }
      if [[ "$who" == node ]]; then printf 'size\t%s\n' "$(du -sb "$d/js" | cut -f1)"; else printf 'size\t%s\n' "$(stat -c %s "$d/program")"; fi; }; } > "$d/build.tsv"
  cat "$d/build.tsv"; tail -25 "$d/build.log" | cut -c1-400
}
run() {
  local rounds="${1:-11}" who d i; R="$W/runs"; mkdir -p "$R"; cd "$W" || exit 1
  if [[ ! -d typescript ]]; then
    git clone -q --branch v6.0.3 --depth 1 https://github.com/microsoft/TypeScript.git typescript && (cd typescript && npm ci --ignore-scripts --no-audit --no-fund > "$W/ts.log" 2>&1 && npx hereby generate-diagnostics >> "$W/ts.log" 2>&1) || { tail -5 "$W/ts.log"; exit 1; }
    mkdir -p library && (cd library && npm pack --silent "$LIBRARY_PACKAGE" > /dev/null && tar xzf ./*.tgz) || exit 1
  fi
  export TSC_TS_LIB_DIR="$W/library/package/dist/lib/typescript/lib" TSC_TS_CACHE=0 TSAOT_CPUS=1
  [[ -f "$TSC_TS_LIB_DIR/lib.es5.d.ts" ]] || { echo "no library files" >&2; exit 1; }
  local options=(--composite false --incremental false --declaration false --declarationMap false --emitDeclarationOnly false --isolatedDeclarations false --sourceMap false --pretty false --singleThreaded)
  local check=(-p typescript/src/compiler/tsconfig.json --noEmit "${options[@]}")
  mkdir -p wrong; printf 'export const a: number = "x";\n' > wrong/a.ts; echo '{"compilerOptions":{"strict":true,"noEmit":true,"types":[],"target":"es2022"},"files":["a.ts"]}' > wrong/tsconfig.json
  local all=(); for who in node garnet garnet-plain bun bun-jit perry; do [[ -f "$who/build.tsv" ]] && all+=("$who"); done
  local able=(); for who in "${all[@]}"; do [[ -x "$who/program" ]] && able+=("$who"); done
  # is it right? nothing to say of a right program, the one wrong line of a wrong one, and the same JavaScript as Node's
  for who in "${able[@]}"; do
    d="$R/$who"; mkdir -p "$d"; : > "$d/tsv"; local right=yes said=""
    timeout 300 "$who/program" "${check[@]}" > "$d/check.out" 2>&1 || right="exit $? of a right program: $(head -c 200 "$d/check.out" | head -1)"
    [[ "$right" != yes || ! -s "$d/check.out" ]] || right="says $(head -c 200 "$d/check.out" | head -1)"
    timeout 60 "$who/program" -p wrong --singleThreaded --pretty false > "$d/wrong.out" 2>&1; said="$(head -1 "$d/wrong.out")"
    [[ "$right" != yes || "$said" == *"a.ts(1,14): error TS2322"* ]] || right="of a wrong line: $said"
    timeout 300 "$who/program" -p typescript/src/compiler/tsconfig.json --outDir "$d/js" "${options[@]}" > "$d/emit.out" 2>&1
    (cd "$d/js" 2> /dev/null && find . -type f | sort | xargs sha256sum | sha256sum | cut -c1-16) > "$d/js.sum"
    [[ "$right" != yes || "$(cat "$d/js.sum")" == "$(cat "$R/node/js.sum" 2> /dev/null || cat "$d/js.sum")" ]] || right="other JavaScript than Node's"
    printf 'right\t%s\n' "$right" >> "$d/tsv"
    perf stat -x, -e instructions:u -o "$d/perf" timeout 300 "$who/program" "${check[@]}" > /dev/null 2>&1; printf 'check.instructions\t%s\n' "$(awk -F, '/instructions/{print $1}' "$d/perf")" >> "$d/tsv"
  done
  # in turns, so that what the machine does meanwhile comes to all of them
  for ((i = 0; i < rounds; i++)); do for who in "${able[@]}"; do
    d="$R/$who"
    /usr/bin/time -o "$d/t" -f '%e %U %S %M' timeout 300 "$who/program" "${check[@]}" > /dev/null 2>&1; tail -1 "$d/t" | awk '{printf "check.wall\t%s\ncheck.cpu\t%.2f\ncheck.memory\t%s\n", $1, $2 + $3, $4}' >> "$d/tsv"
    python3 -c 'import subprocess, sys, time
t = time.perf_counter()
for _ in range(5): subprocess.run([sys.argv[1], "--version"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
print(f"start\t{(time.perf_counter() - t) / 5:.5f}")' "$who/program" >> "$d/tsv"
  done; done
  python3 "$ROOT/scripts/aot_compare_table.py" "$W" "${all[@]}"
}
case "$cmd" in
  build) mkdir -p "${3:?WORK}"; W="$(cd "$3" && pwd)"; build "$2" ;;
  run) W="$(cd "${2:?WORK}" && pwd)"; run "${3:-}" ;;
  *) sed -n '2,8p' "$0" | sed 's/^# \{0,1\}//'; exit 2 ;;
esac
