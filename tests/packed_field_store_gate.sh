#!/usr/bin/env bash
# TypeScript accepts a number variable stored in a numeric enum. A materialized
# int32 field rejects a value outside its range and preserves its previous value.
set -euo pipefail
cd "$(dirname "$0")/.."
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cat > "$work/tsconfig.json" <<'JSON'
{"compilerOptions":{"strict":true,"target":"ES2022"},"files":["main.ts"]}
JSON
cat > "$work/main.ts" <<'TS'
enum Tag { Low = -1, High = 2147483647 }
class Row {
  tag: Tag; marker: boolean;
  constructor() { this.tag = Tag.Low; this.marker = true; }
}
function allocate(C: new () => Row): Row { return new C(); }
function store(r: Row, n: number): void { r.tag = (n | 0) + 3000000000; }
function storeUnsigned(r: Row, n: number): void { const u = n >>> 0; r.tag = u; }
function storeBounded(r: Row, n: number): void { r.tag = (n & 255) + 1; }
function main(): void {
  const rows = [new Row(), allocate(Row)];
  for (const row of rows) {
    try { store(row, 0); console.log("stored", row.tag); }
    catch (e) { console.log((e as Error).name, row.tag, row.marker); }
    try { storeUnsigned(row, -1); console.log("stored", row.tag); }
    catch (e) { console.log((e as Error).name, row.tag, row.marker); }
    storeBounded(row, 255); console.log(row.tag, row.marker);
  }
}
main();
TS
TSAOT_PACK_STRUCTS=1 TSAOT_INT_FIELDS=1 ./garnet --pgo off -p "$work/tsconfig.json" -o "$work/packed.c" "$work/main.ts"
grep -q 'ts_int32_i64_field_value_k(' "$work/packed.c"
"$work/packed" > "$work/output"
printf '%s\n' 'TypeError -1 true' 'TypeError -1 true' '256 true' 'TypeError -1 true' 'TypeError -1 true' '256 true' > "$work/expected"
cmp "$work/expected" "$work/output"
echo "[packed-fields] PASS"
