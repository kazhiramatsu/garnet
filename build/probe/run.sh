#!/usr/bin/env bash
# run.sh <name>: node vs garnet on build/probe/<name>.ts (worktree runtime)
cd /Users/hiramatsu/dev/garnet/build/wt360
source scripts/difftest.sh >/dev/null || exit 1
n=$1; P=build/probe
node build/noderun.js $P/$n.ts && node $P/$n.mjs > $P/$n.node.txt 2>&1
node exporter/exporter.js ${EXFLAGS:-} $P/$n.ts $P/$n.json 2>&1 | head -5
./analyzer/target/release/tsaot $P/$n.json emit > $P/$n.c || exit 1
tsaot_prepare_regexp_objs $P/$n.c build && tsaot_prepare_unicode_objs $P/$n.c build && tsaot_prepare_fetch_runtime $P/$n.c build build/rt.o || exit 1
$CC $P/$n.c "$TSAOT_FETCH_RT_OBJ_ARG" $TSAOT_REGEXP_OBJ_ARGS $TSAOT_UNICODE_OBJ_ARGS -Iruntime -lm $TSAOT_FETCH_LDLIBS $TSAOT_LDLIBS -o $P/$n || exit 1
./$P/$n > $P/$n.aot.txt 2>&1
if cmp -s $P/$n.node.txt $P/$n.aot.txt; then echo "$n: IDENTICAL"; else echo "$n: DIFF"; diff $P/$n.node.txt $P/$n.aot.txt; fi
