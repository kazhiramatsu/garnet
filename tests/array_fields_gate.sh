#!/usr/bin/env bash
# The array fields' one deviation (docs/receiver_proofs_design.md, "Array fields"): a class field the
# compiler proved to hold arrays is read without a test, so a store the compiler does not see (a computed
# key, Object.assign, Reflect.set on a value whose type hides the class; a wide body, which a call the program does not
# resolve enters with what the parameters' facts did not test) is checked where it runs, and a value that is no array
# is refused with a TypeError that names the field, where V8 stores it.
#   1. the refusals, and that what the field held stays (the proof in use: a closed program, known accesses);
#   2. TSAOT_ARRAY_FIELDS=0: the same program as V8 runs it;
#   3. a program with open receivers (a Proxy): no proof, as V8 runs it.
set -uo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT" || exit 2
. scripts/difftest.sh || exit 2
fail=0
PROGRAM='class Bag {
  items: number[] = [];
  extra: string[] | undefined = undefined;
  size(): number { return this.items.length; }
  first(): number | undefined { return this.items[0]; }
  extraSize(): number { return this.extra === undefined ? -1 : this.extra.length; }
}
function poke(o: object, k: string, v: unknown): void { (o as Record<string, unknown>)[k] = v; }
function merge(o: object, from: object): void { Object.assign(o, from); }
function attempt(label: string, f: () => unknown): void {
  try { console.log(label + ": " + String(f())); }
  catch (e) { console.log(label + ": " + (e as Error).constructor.name + ": " + (e as Error).message.split(" (garnet")[0]); }
}
const b = new Bag();
b.items.push(1);
attempt("an array by key", () => { poke(b, "items", [7, 8]); return b.size() + " " + b.first(); });
attempt("a string by key", () => { poke(b, "items", "xy"); return b.size(); });
attempt("after it", () => b.size() + " " + b.first());
attempt("undefined by key", () => { poke(b, "items", undefined); return "stored"; });
attempt("a typed array by Object.assign", () => { merge(b, { items: new Uint8Array(3) }); return b.size(); });
attempt("an array by Object.assign", () => { merge(b, { items: [5] }); return b.size() + " " + b.first(); });
attempt("a string by Reflect.set", () => { Reflect.set(b, "items", "abc"); return b.size(); });
attempt("extra: undefined by key", () => { poke(b, "extra", undefined); return b.extraSize(); });
attempt("extra: an array by key", () => { poke(b, "extra", ["p", "q"]); return b.extraSize(); });
attempt("extra: a string by key", () => { poke(b, "extra", "xyz"); return b.extraSize(); });
attempt("extra after it", () => b.extraSize());
class Holder {
  items: number[] = [];
  put(p: number[]): void { if (p.length > 1000000) console.log("big"); this.items = p; }
  put2(p: number[]): void { if (p.length > 2000000) console.log("big"); this.items = p; }
  size(): number { return this.items.length; }
}
const h = new Holder();
h.put([1]); h.put2([2, 3]);
const putKeys: ("put" | "put2")[] = ["put", "put2"];
const notArray = new Map<string, number[] | string>([["s", "xy"]]);
attempt("a string through a call by key", () => { h[putKeys[0]](notArray.get("s") as number[]); return h.size(); });
attempt("the holder after it", () => h.size());'
WANT="an array by key: 2 7
a string by key: TypeError: the array field 'items' receives a value that is not an array
after it: 2 7
undefined by key: TypeError: the array field 'items' receives a value that is not an array
a typed array by Object.assign: TypeError: the array field 'items' receives a value that is not an array
an array by Object.assign: 1 5
a string by Reflect.set: TypeError: the array field 'items' receives a value that is not an array
extra: undefined by key: -1
extra: an array by key: 2
extra: a string by key: TypeError: the array field 'extra' receives a value that is not an array
extra after it: 2
a string through a call by key: TypeError: the array field 'items' receives a value that is not an array
the holder after it: 2"

# 1. the proof in use, and the refusals
DT_EXPORT_FLAGS=--strict dt array_fields_refusals "$PROGRAM" > /dev/null 2>&1
if [[ ! -x build/dt ]]; then echo "[array-fields] FAIL: the program did not build"; exit 1; fi
closed=$(node -e 'const p=require(process.argv[1]); console.log(p.closedReceivers && p.closedReceivers.closed === true)' "$ROOT/build/dt.json")
[[ "$closed" == "true" ]] || { echo "[array-fields] FAIL: the program is not one of closed receivers (no proof to test)"; fail=1; }
grep -q 'ts_array_len_known(' build/dt.c || { echo "[array-fields] FAIL: no access of a proven array in the generated C"; fail=1; }
grep -q 'ts_array_len_maybe(' build/dt.c || { echo "[array-fields] FAIL: no access of an array-or-undefined field in the generated C"; fail=1; }
got=$(./build/dt 2>&1)
if [[ "$got" != "$WANT" ]]; then
  echo "[array-fields] FAIL: the refusals"; diff <(echo "$WANT") <(echo "$got") | head -20; fail=1
fi

# 2. without the proof: as V8
out=$(TSAOT_ARRAY_FIELDS=0 DT_EXPORT_FLAGS=--strict dt array_fields_off "$PROGRAM" 2>&1)
[[ "$out" == *" OK"* ]] || { echo "[array-fields] FAIL: TSAOT_ARRAY_FIELDS=0 differs from V8"; echo "$out" | head -4 | cut -c1-600; fail=1; }
grep -q 'ts_array_len_maybe(' build/dt.c && { echo "[array-fields] FAIL: TSAOT_ARRAY_FIELDS=0 left an access of a proven field"; fail=1; }

# 3. open receivers: no proof, as V8
out=$(DT_EXPORT_FLAGS=--strict dt array_fields_open "$PROGRAM
const veil = new Proxy({ n: 1 }, {});
console.log(veil.n);" 2>&1)
[[ "$out" == *" OK"* ]] || { echo "[array-fields] FAIL: a program with open receivers differs from V8"; echo "$out" | head -4 | cut -c1-600; fail=1; }

if [[ $fail -eq 0 ]]; then echo "[array-fields] PASS (the refusals; TSAOT_ARRAY_FIELDS=0 and open receivers as V8)"; fi
exit $fail
