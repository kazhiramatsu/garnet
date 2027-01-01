#!/usr/bin/env bash
# Build a program the emitter wrote as units (`tsaot <ir> emit --units <dir>`,
# docs/build_split_design.md): every unit compiled in parallel, the largest
# first, each object cached by a hash of its unit, the shared header as the
# compiler sees it (preprocessed, with its macros) and the compile command,
# then one link. Units are ThinLTO bitcode by default, so calls between units
# are still inlined at link time; the cold units (the giant run-once
# functions) are native objects at -O0. The module initialization's units
# (`init_*`, docs/startup_design.md) are native objects at -O1: code that runs
# once gains little from ThinLTO's link-time work or a profile, so a
# profile-generating build compiles them like the cold units, uninstrumented.
# Source this file.
#
#   tsaot_units_build <unit-dir> <output> [objects or link arguments...]
#
# Environment:
#   TSAOT_UNITS_CC      compile command for the units (default "cc -O2")
#   TSAOT_UNITS_CFLAGS  extra compile arguments (include paths, -include, -D)
#   TSAOT_UNITS_LTO     1 (default): ThinLTO; 0: native objects, plain link
#   TSAOT_UNITS_JOBS    parallel compiles (default: the CPU count)
#   TSAOT_UNITS_CACHE   object and LTO cache directory (default build/unit-cache)
#   TSAOT_UNITS_CACHE_DAYS  cache entries unused this many days are removed (default 7)
#   TSAOT_UNITS_INIT_OPT    the init units' optimization flags (default -O1, native)
#   TSAOT_UNITS_INLINE_THRESHOLD  the ThinLTO link's inlining threshold (default 600; 0: the C compiler's)
#   TSAOT_UNITS_EXT_TSP     0: LLVM's default block placement at the ThinLTO link (default 1: ext-TSP)
#   TSAOT_STACK_PROTECTOR   1 keeps the compiler's default stack protection
# A `-fprofile-use=<file>` in the compile command keys the objects by the
# profile's content too (docs/pgo_design.md).

tsaot_units_build() {
  local dir="$1" out="$2"; shift 2
  local root; root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
  local cc="${TSAOT_UNITS_CC:-cc -O2}"
  local cflags="${TSAOT_UNITS_CFLAGS:-}"
  . "$root/scripts/lib/generated_c_flags.sh" || return 1
  . "$root/scripts/lib/stage.sh" || return 1
  local gen_ssp
  gen_ssp="$(tsaot_generated_stack_flags "$cc" "$cflags")"
  cflags="$cflags${gen_ssp:+ $gen_ssp}"
  local lto="${TSAOT_UNITS_LTO:-1}"
  local jobs="${TSAOT_UNITS_JOBS:-$(sysctl -n hw.ncpu 2>/dev/null || nproc 2>/dev/null || echo 4)}"
  local cache="${TSAOT_UNITS_CACHE:-$root/build/unit-cache}"
  mkdir -p "$cache"
  local ltoflag="" coldflag="-O0"
  [[ "$lto" == "1" ]] && ltoflag="-flto=thin"
  # GlobalISel's passes are quadratic on the giant cold functions (clang, AArch64)
  if $cc -O0 -fno-global-isel -x c -c /dev/null -o /dev/null 2>/dev/null; then coldflag="-O0 -fno-global-isel"; fi
  local ccver; ccver="$($cc --version 2>&1 | head -1)"
  # the header as the compiler sees it: every header it includes, every macro
  $cc $cflags -E -P -dD -x c "$dir/prog.h" -o "$dir/.prog.i" || return 1
  local hhash; hhash="$(shasum -a 256 "$dir/.prog.i" | cut -c1-64)"
  rm -f "$dir/.prog.i"
  local pgohash=""
  if [[ "$cc $cflags" =~ -fprofile-use=([^[:space:]]+) ]]; then
    pgohash="$(shasum -a 256 "${BASH_REMATCH[1]}" | cut -c1-64)" || return 1
  fi
  # TSAOT_UNITS_INIT_OPT: the init units' flags (native -O1; "-flto=thin": like the rest)
  local initflag="${TSAOT_UNITS_INIT_OPT:--O1}"
  # TSAOT_UNITS_WIDE_OPT: wide fallback units (native -Os: compact, non-LTO, cold-linked)
  local wideflag="${TSAOT_UNITS_WIDE_OPT:--Os}"
  if [[ "$cc $cflags" == *-fprofile-generate* ]]; then
    initflag="$coldflag -fno-profile-generate"
    wideflag="$coldflag -fno-profile-generate"
  fi
  # one compile script: the cache lookup, the compile, the store
  cat > "$dir/.cc_unit.sh" <<EOF
#!/usr/bin/env bash
set -eu
f="\$1"
case "\$f" in cold_*) opt="$coldflag";; init_*) opt="$initflag";; zwide_*) opt="$wideflag";; *) opt="$ltoflag";; esac
key=\$( { printf '%s\n' "$hhash" "$cc $cflags" "\$opt" "$ccver" "$pgohash"; cat "\$f"; } | shasum -a 256 | cut -c1-64)
obj="$cache/\$key.o"
if [[ -f "\$obj" ]]; then
  touch "\$obj"
else
  $cc $cflags \$opt -c "\$f" -o "\$obj.\$\$.tmp" 2> "\$f.err" || { echo "[units] FAIL \$f"; head -20 "\$f.err"; exit 1; }
  mv -f "\$obj.\$\$.tmp" "\$obj"
fi
ln -f "\$obj" "\${f%.c}.o" 2>/dev/null || cp -f "\$obj" "\${f%.c}.o"
EOF
  chmod +x "$dir/.cc_unit.sh"
  ( cd "$dir" && ls -S *.c > .units.list && tsaot_stage compile xargs -P "$jobs" -n 1 ./.cc_unit.sh < .units.list ) || return 1
  local objs=()
  local f
  for f in "$dir"/*.c; do objs+=("${f%.c}.o"); done
  local days="${TSAOT_UNITS_CACHE_DAYS:-7}"
  local linklto=()
  if [[ "$lto" == "1" ]]; then
    linklto=(-flto=thin)
    # The link's inliner takes 600 for its threshold where the C compiler's own is 225
    # (TSAOT_UNITS_INLINE_THRESHOLD; 0 keeps the C compiler's). Measured on tsc-ts, Session 373: one
    # thread's instructions -1.5 to -1.9% on five projects and its cycles -0.3 to -1.5%, a default
    # run's processes together -1.4 to -2.0% and -0.4 to -1.5%, the binary +4.9%. 1000 (with imports to
    # match) takes another point of the instructions, no more cycles, and 14% more binary; a larger
    # import limit alone (-import-instr-limit) changes nothing.
    local inl="${TSAOT_UNITS_INLINE_THRESHOLD:-600}"
    [[ "$inl" != "0" ]] && linklto+=("-Wl,-mllvm,-inline-threshold=$inl")
    # The blocks of a function laid out by the ext-TSP model (LLVM's own; TSAOT_UNITS_EXT_TSP=0: its
    # default placement). A compiler's generated code is limited by its fetch, a third of tsc-ts's cycles on
    # one thread: cycles -1.3% on five projects (-0.9 to -1.6) with the instructions unchanged. Placing the
    # functions by an order file, or splitting their cold blocks away on top of this, gained nothing.
    [[ "${TSAOT_UNITS_EXT_TSP:-1}" != "0" ]] && linklto+=("-Wl,-mllvm,-enable-ext-tsp-block-placement=1")
    # The ThinLTO cache keys an object by its module and its imports, not by the LLVM options of
    # the link (-Wl,-mllvm,...): a link with another inlining threshold and the same imports was
    # handed the objects of the first (Session 373: an A/B that compared a binary with itself).
    # A link with such options has a cache of its own, named by them.
    local ltocache="$cache/lto" mllvm
    mllvm="$(printf '%s\n' $cc $cflags "${linklto[@]}" "$@" | { grep -e '-mllvm' || true; } | sort | tr '\n' ' ')"
    [[ -n "$mllvm" ]] && ltocache="$cache/lto-$(printf '%s' "$mllvm" | shasum -a 256 | cut -c1-12)"
    case "$(uname -s)" in
      Darwin) linklto+=("-Wl,-cache_path_lto,$ltocache" "-Wl,-prune_after_lto,$((days * 86400))") ;;
      *) linklto+=("-fuse-ld=lld" "-Wl,--thinlto-cache-dir=$ltocache") ;;   # (GNU ld has none of the options above)
    esac
  fi
  # the link takes the optimization level from the compile command (ThinLTO
  # backends); bash 3.2 rejects an empty array's "${a[@]}" under set -u
  tsaot_stage link $cc $cflags ${linklto[@]+"${linklto[@]}"} "${objs[@]}" "$@" -o "$out" || return 1
  # a hit refreshes an object's time; what no build used for a while goes
  find "$cache" -maxdepth 1 -name '*.o' -mtime +"$days" -delete 2>/dev/null
  return 0
}
