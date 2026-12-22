#!/bin/bash
# same.sh <binA> <binB> [env...]: the diagnostics of the five projects, as printed (exit status too), on fixed ranges,
# on the shared queue, on one thread and with four checkers; and what one thread's check made (the files, lines,
# identifiers, symbols, types and instantiations of --extendedDiagnostics): a patch that skips or adds a type, an
# instantiation or a symbol moves those counts, and every later id, before it moves a diagnostic.
# SAME_PROJECTS="compiler hono": these projects only (the comparisons do not depend on each other, so the
# five can run as separate processes).
A=$1; Bn=$2; shift 2
L71=/Users/hiramatsu/dev/tsc-rs/target/claude-tools/perf11/tsrs-src-7.1.0-beta.tsrs3/crates/tsrs_vfs/libs
B=/Users/hiramatsu/dev/bench-corpora
C="--composite false --incremental false --declaration false --declarationMap false --emitDeclarationOnly false --isolatedDeclarations false --sourceMap false"
fail=0
for spec in "compiler|/Users/hiramatsu/dev/garnet/build/typescript_603/source/src/compiler/tsconfig.json|$C" "vue|$B/vue/tsconfig.bench-noemit.json|" "hono|$B/hono/tsconfig.bench-noemit.json|" "zod|$B/zod/tsconfig.json|" "playwright|$B/playwright/tsconfig.json|"; do
  n=${spec%%|*}; r=${spec#*|}; p=${r%%|*}; x=${r#*|}
  case " ${SAME_PROJECTS:-$n} " in *" $n "*) ;; *) continue ;; esac
  for mode in "fixed|TSC_TS_CHECK_DYNAMIC=0|" "queue|TSC_TS_CHECK_DYNAMIC=1|" "one|TSC_TS_CHECK_DYNAMIC=1|--singleThreaded" "four|TSC_TS_CHECK_DYNAMIC=1|--checkers 4"; do
    mn=${mode%%|*}; r2=${mode#*|}; ev=${r2%%|*}; fl=${r2#*|}
    a=$(env TSC_TS_CACHE=0 TSC_TS_LIB_DIR=$L71 $ev "$@" $A -p $p $x --noEmit --pretty false $fl 2>&1; echo "exit $?")
    b=$(env TSC_TS_CACHE=0 TSC_TS_LIB_DIR=$L71 $ev "$@" $Bn -p $p $x --noEmit --pretty false $fl 2>&1; echo "exit $?")
    if [ "$a" == "$b" ]; then printf "%s/%s same (%d lines)  " $n $mn "$(echo "$a" | wc -l)"; else printf "%s/%s DIFFER  " $n $mn; fail=1; fi
  done
  counts() { env TSC_TS_CACHE=0 TSC_TS_LIB_DIR=$L71 "${@:2}" "$1" -p $p $x --noEmit --pretty false --singleThreaded --extendedDiagnostics 2>&1 | grep -aE '^(Files|Lines|Identifiers|Symbols|Types|Instantiations):' | tr -s ' ' | tr '\n' ' '; }
  a=$(counts $A "$@"); b=$(counts $Bn "$@")
  if [ -n "$a" ] && [ "$a" == "$b" ]; then printf "%s/counts same  " $n; else printf "%s/counts DIFFER\n    %s\n    %s\n" $n "$a" "$b"; fail=1; fi
  echo
done
exit $fail
