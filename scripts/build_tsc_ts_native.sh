#!/usr/bin/env bash
# Build vercel-labs/tsc-ts (a TypeScript port of tsgo) with Garnet.
# TSAOT_THREADS=1 selects OS threads with independent isolates. This is the
# default for the upstream entry on Apple Silicon. TSAOT_THREADS=0 selects fork.
# benchmarks/tsc_ts_native/README.md, docs/tsc_ts_native_design.md.
#   usage: scripts/build_tsc_ts_native.sh <tsc-ts checkout> [work-directory]
# The checkout is left unchanged: its packages/tsc-ts/src is copied next to
# the garnet entry and the Node module shims (benchmarks/tsc_ts_native/garnet),
# and the copy takes the patches of benchmarks/tsc_ts_native/patches in the
# order of their names (changes to how fast the compiler runs, none to what it
# reports; the README there). TSAOT_TSC_TS_PATCHES=0 builds the sources as
# they are. TSAOT_TSC_TS_ENTRY=<dir> takes the garnet entry and its tsconfig
# from <dir>/garnet and <dir>/tsconfig.json instead: another revision of tsc-ts
# has another entry (benchmarks/tsc_ts_native/upstream uses its own patches).
# The build is profile-guided (docs/pgo_design.md): an instrumented build is
# trained on the TypeScript compiler project (build/typescript_603) and the
# profile, written to <work>/default.pgo, guides the final build. TSAOT_PGO=off
# builds plain, TSAOT_PGO=<file> applies that profile, TSAOT_PGO_TRAIN='<cmd>'
# trains with another command (the instrumented executable is $TSAOT_PGO_BIN).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
if [[ $# -lt 1 || $# -gt 2 ]]; then
  echo "usage: $0 <tsc-ts checkout> [work-directory]" >&2
  exit 2
fi
CHECKOUT="$(cd "$1" && pwd)"
PKG="$CHECKOUT/packages/tsc-ts"
test -f "$PKG/src/main.ts"
# Keep the historical entry and custom worker configurations unchanged.
# The upstream parser can reuse its threads and their published graphs for
# checking. runtime_flags.sh selects the isolate ABI for both compilers.
if [[ -z "${TSAOT_THREADS:-}" && -z "${TSAOT_ISO_MODE:-}" && -z "${TSAOT_ISOLATE:-}" &&
      "${TSAOT_TSC_TS_ENTRY:-}" -ef "$ROOT/benchmarks/tsc_ts_native/upstream" &&
      "$(uname -s)" == Darwin && "$(uname -m)" == arm64 ]]; then
  export TSAOT_THREADS=1
fi
# The class fact of the freeze analysis (docs/frozen_classes_design.md) is asked for here: tsc-ts freezes by
# publish and by its parse threads' arenas only, the flow finds 681 of its 1,012 classes never frozen, and
# the runtime refuses a freeze that reaches one (no refusal in the five projects in four checking modes).
# It is the frozen tests of those classes' stores back: -0.6% of one thread's instructions.
# TSAOT_FROZEN_CLASSES=0 builds without it.
export TSAOT_FROZEN_CLASSES="${TSAOT_FROZEN_CLASSES:-1}"
# Class fields that hold a reference in four bytes (docs/compact_refs_design.md): the list beside the patches names
# them, -12% of one thread's peak memory. TSAOT_COMPACT_REFS=0 builds without them.
if [[ "${TSAOT_TSC_TS_ENTRY:-}" -ef "$ROOT/benchmarks/tsc_ts_native/upstream" ]]; then
  export TSAOT_COMPACT_REFS="${TSAOT_COMPACT_REFS:-$ROOT/benchmarks/tsc_ts_native/upstream/compact_refs.txt}"
fi
mkdir -p "${2:-$ROOT/build/tsc_ts_native}"
WORK="$(cd "${2:-$ROOT/build/tsc_ts_native}" && pwd)"
SOURCE="$WORK/source"
PATCHES=()
# TSAOT_TSC_TS_REUSE=<an earlier build's work directory>: take its emitted units as they are and build
# the rest again (the runtime, the regexp and fetch objects, the link), for a change to the runtime alone:
# no copy of the sources, no export, no emit (the units' objects come from the unit cache). The build
# records the earlier build's checkout and patches.
REUSE="${TSAOT_TSC_TS_REUSE:-}"
if [[ -n "$REUSE" ]]; then
  REUSE="$(cd "$REUSE" && pwd)"
  [[ -f "$REUSE/units/prog.h" && -f "$REUSE/units.order" ]] || { echo "TSAOT_TSC_TS_REUSE: $REUSE has no emitted units" >&2; exit 1; }
  [[ "$REUSE" != "$WORK" ]] || { echo "TSAOT_TSC_TS_REUSE: the work directory is the reused build" >&2; exit 1; }
  [[ ! -e "$WORK/units" ]] || { echo "Refusing to overwrite the existing units of $WORK" >&2; exit 1; }
  mkdir -p "$WORK/units"
  cp "$REUSE"/units/*.c "$REUSE"/units/*.h "$WORK/units/"
  cp "$REUSE/units.order" "$WORK/units.order"
  while IFS= read -r p; do [[ -n "$p" ]] && PATCHES+=("$p"); done < <(python3 -c 'import json,sys; [print(p) for p in json.load(open(sys.argv[1])).get("tsc_ts_patches", [])]' "$REUSE/build.json")
  UNITS=1; MAIN_C="$WORK/units/data.c"; MARKERS_C="$WORK/units/prog.h"; SOURCE="$REUSE/source"
  echo "[tsc-ts] reusing the units of $REUSE"
else
python3 - "$PKG" "$SOURCE" "$ROOT" <<'PY'
import os, pathlib, shutil, sys
pkg, source, repo = map(pathlib.Path, sys.argv[1:])
if source.exists():
    raise SystemExit(f"Refusing to overwrite an existing source copy: {source}")
source.mkdir(parents=True)
shutil.copytree(pkg / "src", source / "src")
shutil.copy2(pkg / "package.json", source / "package.json")   # "type": "module"
# The garnet entry and its tsconfig: the benchmark's, or with TSAOT_TSC_TS_ENTRY a directory that
# holds a garnet/ and a tsconfig.json of its own (another tsc-ts revision's entry).
entry = pathlib.Path(os.environ.get("TSAOT_TSC_TS_ENTRY") or repo / "benchmarks/tsc_ts_native")
shutil.copytree(entry / "garnet", source / "garnet")
shutil.copy2(entry / "tsconfig.json", source / "tsconfig.json")
PY
# The patches, applied to the copy (a patch names packages/tsc-ts/src/..., the
# copy's src/...; no backup files, also when a hunk applies at an offset: the
# copy is the program that is built). One that does not apply stops the build
# by its name. (Not --posix: it leaves no backups either, but cannot name the
# file a patch adds, whose old side is /dev/null.)
PATCHES=()
# A checkout of the fork at the commit its pin names (<entry>/fork.pin: benchmarks/tsc_ts_native/upstream/README.md,
# "The fork") has the patches in its history: it is built as it is, and the build records the commit.
ENTRY_DIR="${TSAOT_TSC_TS_ENTRY:-$ROOT/benchmarks/tsc_ts_native}"
FORK_COMMIT=""
if [[ -f "$ENTRY_DIR/fork.pin" ]]; then
  FORK_COMMIT="$(sed -n 's/^commit=//p' "$ENTRY_DIR/fork.pin")"
  HEAD_COMMIT="$(git -C "$CHECKOUT" rev-parse HEAD 2>/dev/null || true)"
  if [[ -n "$FORK_COMMIT" && "$HEAD_COMMIT" == "$FORK_COMMIT" ]]; then
    if [[ -n "$(git -C "$CHECKOUT" status --porcelain -- packages/tsc-ts/src 2>/dev/null)" ]]; then
      echo "the tsc-ts checkout $CHECKOUT is the fork's pinned commit with changes of its own in packages/tsc-ts/src: commit them (and pin the commit) or build another checkout" >&2
      exit 1
    fi
    echo "[tsc-ts] $CHECKOUT is the fork's pinned commit ${FORK_COMMIT:0:12}: built without the patches, which its history has"
    export TSAOT_TSC_TS_PATCHES=0
    PATCHES=("fork:$FORK_COMMIT")
  fi
fi
if [[ "${TSAOT_TSC_TS_PATCHES:-1}" != "0" ]]; then
  # another entry (TSAOT_TSC_TS_ENTRY) has the patches for its revision beside it
  PATCH_DIR="${TSAOT_TSC_TS_ENTRY:-$ROOT/benchmarks/tsc_ts_native}/patches"
  for patch_file in "$PATCH_DIR"/*.patch; do
    [[ -e "$patch_file" ]] || continue
    if ! patch --no-backup-if-mismatch -p3 -s -N -d "$SOURCE" < "$patch_file" > "$WORK/patch.log" 2>&1; then
      echo "the tsc-ts patch $(basename "$patch_file") does not apply to $CHECKOUT (check the entry's base revision; TSAOT_TSC_TS_PATCHES=0 builds without patches):" >&2
      cat "$WORK/patch.log" >&2
      exit 1
    fi
    PATCHES+=("$(basename "$patch_file" .patch)")
  done
fi
. "$ROOT/scripts/lib/stage.sh"   # (what each stage takes, where TSAOT_STAGES asks for it)
(
  cd "$SOURCE"
  tsaot_stage export node --max-old-space-size=8192 "$ROOT/exporter/exporter.js" \
    --project tsconfig.json garnet/main.ts "$WORK/program.json" "$WORK/labels.json"
)
# The generated C as parallel units (docs/build_split_design.md; main lives in
# the data unit), or with TSAOT_NATIVE_UNITS=0 as one file.
UNITS="${TSAOT_NATIVE_UNITS:-1}"
if [[ "$UNITS" == "1" ]]; then
  rm -rf "$WORK/units"
  tsaot_stage analyze "$ROOT/analyzer/target/release/tsaot" "$WORK/program.json" emit --units "$WORK/units" > "$WORK/units.order"
  tsaot_stage_file ir "$WORK/program.json"; tsaot_stage_file c "$WORK"/units/*.c "$WORK"/units/*.h
  MAIN_C="$WORK/units/data.c"; MARKERS_C="$WORK/units/prog.h"
else
  "$ROOT/analyzer/target/release/tsaot" "$WORK/program.json" emit > "$WORK/tsc-ts.c"
  MAIN_C="$WORK/tsc-ts.c"; MARKERS_C="$WORK/tsc-ts.c"
fi
fi   # TSAOT_TSC_TS_REUSE
python3 - "$MAIN_C" "$UNITS" <<'PY'
import json, os, pathlib, re, sys
file = pathlib.Path(sys.argv[1])
units = sys.argv[2] == "1"
code = file.read_text()
exceptions = []
if units:
    # the cold functions are units of their own, compiled at -O0
    order = file.parent.with_name("units.order").read_text().split("\n")
    exceptions = [dict(unit=l.split()[0]) for l in order if l.endswith(" cold")]
elif os.environ.get("TSAOT_NATIVE_COLD_O0") == "1":
    for match in re.finditer(r'^static (?:tsv|int|double|long long) (fn_\d+_\w+)\((?:tsv\* args, int nargs|[^()]*)\)\{', code, re.M):
        end = code.find('\n}\n', match.end()) + 3
        lines = code.count('\n', match.start(), end)
        if lines >= 10000 or (lines >= 2000 and re.search(r'_create[A-Z]', match[1])):
            exceptions.append(dict(offset=match.start(), function=match[1], lines=lines))
    annotation = ('#if defined(__clang__)\n__attribute__((optnone, noinline))\n'
                  '#elif defined(__GNUC__)\n__attribute__((optimize("O0"), noinline))\n#endif\n')
    for item in reversed(exceptions):
        offset = item.pop("offset")
        code = code[:offset] + annotation + code[offset:]
(file.parent.parent if units else file.parent).joinpath("optimization_exceptions.json").write_text(json.dumps(exceptions, indent=2) + "\n")
file.write_text(code)
PY
# Keep optimizations enabled in the generated checker, including the PGO use
# pass. units.sh still compiles cold functions and module initialization separately.
DEFAULT_CC="cc -O2 -g -fomit-frame-pointer"
if [[ "$(uname -s)" == Darwin ]]; then DEFAULT_CC="cc -O2 -gline-tables-only -fomit-frame-pointer"; fi
CC="${TSAOT_HOST_CC:-$DEFAULT_CC}"
GEN_CC="${TSAOT_NATIVE_CC:-$DEFAULT_CC}"
TSAOT_USE_MIMALLOC="${TSAOT_USE_MIMALLOC:-1}"
TSAOT_LDLIBS="${TSAOT_LDLIBS:-}"
. "$ROOT/scripts/lib/runtime_flags.sh"
. "$ROOT/scripts/lib/regexp_link_flags.sh"
. "$ROOT/scripts/lib/pgo.sh"
. "$ROOT/scripts/lib/generated_c_flags.sh"
. "$ROOT/scripts/lib/stage.sh"
if [[ -n "${TSAOT_MIMALLOC_ACTIVE:-}" ]]; then
  GEN_CC="$GEN_CC -DTSAOT_USE_MIMALLOC -I$ROOT/third_party/mimalloc/include"
fi
# One pass of the native build: the runtime, the host, the optional runtime
# objects and the program, compiled with the pass's extra flags (none, the
# instrumentation, or a profile) into the pass's directory.
native_build() { # <extra cflags> <output executable> <pass directory>
  local extra="$1" out="$2" pw="$3"
  local CC="$CC${extra:+ $extra}" GEN_CC="$GEN_CC${extra:+ $extra}"
  mkdir -p "$pw"
  # the instrumented objects are keyed by this build's directory: they would
  # never be reused, so they bypass the shared cache
  case "$extra" in *-fprofile-generate*) local TSAOT_UNITS_CACHE="$pw/unit-cache" ;; esac
  local rt_lto=""
  if [[ "$UNITS" == "1" && "${TSAOT_UNITS_LTO:-1}" == "1" && "${TSAOT_RT_LTO:-1}" == "1" ]]; then
    rt_lto="-flto=thin"
  fi
  tsaot_stage runtime $CC $rt_lto -c "$ROOT/runtime/ts_rt.c" -I"$ROOT/runtime" -o "$pw/rt.o"
  tsaot_prepare_regexp_objs "$MARKERS_C" "$pw"
  # the native matchers of the regexps the training run recorded (docs/regexp_vm_design.md)
  if [[ -n "${RX_PROFILE:-}" && -n "$TSAOT_REGEXP_OBJ_ARGS" ]]; then
    local rx_table_obj
    tsaot_regexps_table "$ROOT/analyzer/target/release/tsaot" "$RX_PROFILE" "$CC" "$pw" rx_table_obj
    [[ -n "$rx_table_obj" ]] && TSAOT_REGEXP_OBJ_ARGS="$TSAOT_REGEXP_OBJ_ARGS $rx_table_obj"
  fi
  tsaot_prepare_unicode_objs "$MARKERS_C" "$pw"
  tsaot_prepare_fetch_runtime "$MARKERS_C" "$pw" "$pw/rt.o" "$rt_lto"
  if [[ "$UNITS" == "1" ]]; then
    . "$ROOT/scripts/lib/units.sh"
    TSAOT_UNITS_CC="$GEN_CC" \
    TSAOT_UNITS_CFLAGS="-I$ROOT/runtime" \
      tsaot_units_build "$WORK/units" "$out" "$TSAOT_FETCH_RT_OBJ_ARG" \
        $TSAOT_REGEXP_OBJ_ARGS $TSAOT_UNICODE_OBJ_ARGS -lm $TSAOT_FETCH_LDLIBS $TSAOT_LDLIBS
  else
    local gen_ssp
    gen_ssp="$(tsaot_generated_stack_flags "$GEN_CC")"
    $GEN_CC $gen_ssp -c "$WORK/tsc-ts.c" -I"$ROOT/runtime" -o "$pw/tsc-ts.o"
    $GEN_CC "$pw/tsc-ts.o" "$TSAOT_FETCH_RT_OBJ_ARG" \
      $TSAOT_REGEXP_OBJ_ARGS $TSAOT_UNICODE_OBJ_ARGS -lm $TSAOT_FETCH_LDLIBS $TSAOT_LDLIBS \
      -o "$out"
  fi
}
# The profile-guided build (docs/pgo_design.md): the default trains an
# instrumented build on the TypeScript compiler project with one checker (the
# measured workload) and applies the profile; TSAOT_PGO=off builds plain,
# TSAOT_PGO=<file> applies that profile.
PGO="${TSAOT_PGO:-train}"
PGO_PROFILE=""
PGO_TRAINED_WITH=""
# the regexps the training run records (default.regexps, docs/regexp_vm_design.md); TSAOT_REGEXPS=<file>
# applies a given record with a given profile
RX_PROFILE="${TSAOT_REGEXPS:-}"
case "$PGO" in
  off)
    native_build "" "$WORK/tsc-ts" "$WORK/pass" ;;
  train)
    tsaot_pgo_supported "$CC" || { echo "[pgo] the profile-guided build needs clang (TSAOT_PGO=off builds plain)" >&2; exit 1; }
    tsaot_pgo_profdata > /dev/null || exit 1
    TRAIN="${TSAOT_PGO_TRAIN:-}"
    if [[ -z "$TRAIN" ]]; then
      TS_SRC="$ROOT/build/typescript_603/source"
      # Bypass the disk cache for both runs. Train the fast checker as well
      # when building the revision that includes that option.
      CHECK_FLAGS="--checkers 1"
      if [[ -f "$SOURCE/src/compiler/fast-mode.ts" ]]; then CHECK_FLAGS="--singleThreaded --fast"; fi
      LIB="${TSC_TS_LIB_DIR:-$(ls -d "$CHECKOUT"/node_modules/@scriptc/cli-*/dist/lib/typescript/lib 2>/dev/null | head -1)}"
      if [[ ! -f "$TS_SRC/src/compiler/tsconfig.json" || -z "$LIB" ]]; then
        echo "[pgo] no training workload at hand: the TypeScript compiler project ($TS_SRC/src/compiler) and its lib directory (TSC_TS_LIB_DIR, or the checkout's @scriptc package) are needed; set TSAOT_PGO_TRAIN='<command>' or TSAOT_PGO=off" >&2
        exit 1
      fi
      TRAIN="cd '$TS_SRC' && TSAOT_CPUS=1 TSC_TS_CACHE=0 TSC_TS_LIB_DIR='$LIB' \"\$TSAOT_PGO_BIN\" -p src/compiler/tsconfig.json --composite false --incremental false --declaration false --declarationMap false --emitDeclarationOnly false --isolatedDeclarations false --sourceMap false --pretty false --checkers 1 --outDir '$WORK/pgo/out' > /dev/null && TSAOT_CPUS=1 TSC_TS_CACHE=0 TSC_TS_LIB_DIR='$LIB' \"\$TSAOT_PGO_BIN\" -p src/compiler/tsconfig.json --composite false --incremental false --declaration false --declarationMap false --emitDeclarationOnly false --isolatedDeclarations false --sourceMap false --pretty false $CHECK_FLAGS --noEmit > /dev/null"
    fi
    native_build "$(tsaot_pgo_gen_flags "$WORK/pgo/raw")" "$WORK/tsc-ts.pgo-gen" "$WORK/pass_gen"
    echo "[pgo] training run: $TRAIN"
    tsaot_pgo_train "$TRAIN" "$WORK/tsc-ts.pgo-gen" "$WORK/pgo/raw" "$WORK/default.pgo"
    if tsaot_regexps_write "$WORK/pgo/raw" "$WORK/default.regexps"; then RX_PROFILE="$WORK/default.regexps"; echo "[pgo] regexps $RX_PROFILE ($(grep -vc '^#' "$RX_PROFILE") built at run time)"; fi
    rm -rf "$WORK/tsc-ts.pgo-gen" "$WORK/pgo" "$WORK/pass_gen"
    PGO_PROFILE="$WORK/default.pgo"
    PGO_TRAINED_WITH="$TRAIN"
    echo "[pgo] profile $PGO_PROFILE ($(du -k "$PGO_PROFILE" | cut -f1) KB)"
    native_build "$(tsaot_pgo_use_flags "$PGO_PROFILE")" "$WORK/tsc-ts" "$WORK/pass" ;;
  *)
    [[ -f "$PGO" ]] || { echo "[pgo] TSAOT_PGO: no such profile: $PGO" >&2; exit 1; }
    PGO_PROFILE="$(cd "$(dirname "$PGO")" && pwd)/$(basename "$PGO")"
    native_build "$(tsaot_pgo_use_flags "$PGO_PROFILE")" "$WORK/tsc-ts" "$WORK/pass" ;;
esac
python3 - "$WORK" "$CHECKOUT" "$CC" "$GEN_CC" "$UNITS" "${TSAOT_UNITS_LTO:-1}" "$PGO" "$PGO_PROFILE" "$PGO_TRAINED_WITH" "$RX_PROFILE" ${PATCHES[@]+"${PATCHES[@]}"} <<'PY'
import json, pathlib, subprocess, sys
work, checkout = map(pathlib.Path, sys.argv[1:3])
commit = subprocess.run(["git", "-C", str(checkout), "rev-parse", "HEAD"], capture_output=True, text=True).stdout.strip()
units = sys.argv[5] == "1"
metadata = dict(checkout=str(checkout), commit=commit, source=str(work / "source"),
                runtime_cc=sys.argv[3], generated_cc=sys.argv[4],
                units=units, thin_lto=units and sys.argv[6] == "1",
                pgo=dict(mode=sys.argv[7], profile=sys.argv[8] or None, trained_with=sys.argv[9] or None, regexps=sys.argv[10] or None),
                tsc_ts_patches=sys.argv[11:],
                optimization_exceptions=json.loads((work / "optimization_exceptions.json").read_text()))
(work / "build.json").write_text(json.dumps(metadata, indent=2) + "\n")
PY
"$WORK/tsc-ts" --version
