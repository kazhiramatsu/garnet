#!/usr/bin/env bash
# A project with `@types/node` is checked against Node's types and compiled with lib/node's modules:
#   1. tests/node_types/modules.ts prints what Node prints;
#   2. what Node's types have and lib/node lacks (a module, an export, a member) is refused before any code is made.
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT" || exit 2
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
mkdir -p "$WORK/node_modules"
ln -s "$ROOT/exporter/node_modules/@types" "$WORK/node_modules/@types"
echo '{"compilerOptions":{"target":"ESNext","module":"NodeNext","strict":true}}' > "$WORK/tsconfig.json"
echo '{"type":"module"}' > "$WORK/package.json"
cp tests/node_types/modules.ts "$WORK/modules.ts"
rc=0
( cd "$WORK" && node --no-warnings --experimental-strip-types modules.ts ) > "$WORK/node.out" 2>&1
if ./garnet -p "$WORK" -o "$WORK/modules.c" "$WORK/modules.ts" > "$WORK/build.log" 2>&1; then
  ( cd "$WORK" && ./modules ) > "$WORK/garnet.out" 2>&1
  diff "$WORK/garnet.out" "$WORK/node.out" || { echo "[node-types] FAIL: modules.ts differs from Node"; rc=1; }
else
  grep -v "^gcc\|warning" "$WORK/build.log" | head -5; echo "[node-types] FAIL: modules.ts is not compiled"; rc=1
fi
refused() { # <name> <what the message says> <source>
  printf '%s\n' "$3" > "$WORK/$1.ts"
  if ./garnet -c -p "$WORK" -o "$WORK/$1.c" "$WORK/$1.ts" > "$WORK/$1.log" 2>&1 || [[ -f "$WORK/$1.c" ]] || ! grep -q "$2" "$WORK/$1.log"; then
    echo "[node-types] FAIL: $1 is not refused with '$2'"; head -5 "$WORK/$1.log"; return 1
  fi
}
refused module "Cannot find module 'node:vm'" 'import * as vm from "node:vm"; console.log(vm.runInNewContext("1"));' &
refused export "createHook" 'import { createHook } from "node:async_hooks"; console.log(typeof createHook);' &
refused member "does not exist on type" 'import process from "node:process"; console.log(process.resourceUsage().maxRSS);' &
for j in $(jobs -p); do wait "$j" || rc=1; done
[[ $rc -eq 0 ]] && echo "[node-types] PASS: the modules of lib/node under @types/node, and three uses refused"
exit $rc
