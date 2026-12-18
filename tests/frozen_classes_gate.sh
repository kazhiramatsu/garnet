#!/usr/bin/env bash
# The class fact of the freeze analysis and its one deviation (emit_c.rs `frozen_class_facts_enabled`,
# docs/frozen_classes_design.md), asked for with TSAOT_FROZEN_CLASSES=1: a class the compiler found no freeze
# of has no frozen test on its typed stores, and the runtime refuses to freeze an instance of it
# (`ts_register_never_frozen_classes`): a TypeError that names the class, where V8 freezes. A freeze whose
# argument's type names the class is never refused: the class is not in the set, whatever the flow found.
#   1. the fact in use, the refusal of a freeze the compiler did not see (a builtin's result under a cast
#      that hides the class), and that the object stays as it was;
#   2. without the knob (the default): the same program as V8 runs it, no class registered;
#   3. a way to Object.freeze the compiler does not type (`Object` as a value): no fact, as V8 runs it.
set -uo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT" || exit 2
. scripts/difftest.sh || exit 2
fail=0
PROGRAM='class Hidden { x = 1; setX(v: number): void { this.x = v; } }
class Seen { y = 1; setY(v: number): void { this.y = v; } }
class Other { z = 1; }
function attempt(label: string, f: () => unknown): void {
  try { console.log(label + ": " + String(f())); }
  catch (e) { console.log(label + ": " + (e as Error).constructor.name + ": " + (e as Error).message.split(",")[0]); }
}
const h = new Hidden();
const s = new Seen();
attempt("a freeze the type names", () => { Object.freeze(Object.seal(s)); return Object.isFrozen(s); });
attempt("its store", () => { s.setY(2); return s.y; });
attempt("a freeze the type hides", () => { Object.freeze(Object.seal(h) as unknown as Other); return Object.isFrozen(h); });
attempt("its store", () => { h.setX(2); return h.x; });
attempt("after it", () => Object.isFrozen(h) + " " + h.x);'
WANT="a freeze the type names: true
its store: TypeError: Cannot assign to read only property 'y' of object '#<Seen>'
a freeze the type hides: TypeError: Cannot freeze an instance of class Hidden
its store: 2
after it: false 2"

# 1. the fact in use, and the refusal
TSAOT_FROZEN_CLASSES=1 DT_EXPORT_FLAGS=--strict dt frozen_classes_refusal "$PROGRAM" > /dev/null 2>&1
if [[ ! -x build/dt ]]; then echo "[frozen-classes] FAIL: the program did not build"; exit 1; fi
grep -q 'ts_register_never_frozen_classes(' build/dt.c || { echo "[frozen-classes] FAIL: no class registered as never frozen in the generated C"; fail=1; }
got=$(./build/dt 2>&1)
if [[ "$got" != "$WANT" ]]; then
  echo "[frozen-classes] FAIL: the refusal"; diff <(echo "$WANT") <(echo "$got") | head -20; fail=1
fi

# 2. without the knob: as V8
out=$(DT_EXPORT_FLAGS=--strict dt frozen_classes_off "$PROGRAM" 2>&1)
[[ "$out" == *" OK"* ]] || { echo "[frozen-classes] FAIL: the default differs from V8"; echo "$out" | head -4 | cut -c1-600; fail=1; }
grep -q 'ts_register_never_frozen_classes(' build/dt.c && { echo "[frozen-classes] FAIL: a class registered without the knob"; fail=1; }

# 3. a freezer reached without a typed call: no fact, as V8
out=$(TSAOT_FROZEN_CLASSES=1 DT_EXPORT_FLAGS=--strict dt frozen_classes_indirect "$PROGRAM
const O: any = Object;
attempt(\"by a value\", () => { O.freeze(h); return Object.isFrozen(h); });
attempt(\"its store\", () => { h.setX(3); return h.x; });" 2>&1)
[[ "$out" == *" OK"* ]] || { echo "[frozen-classes] FAIL: a program that holds Object as a value differs from V8"; echo "$out" | head -4 | cut -c1-600; fail=1; }
grep -q 'ts_register_never_frozen_classes(' build/dt.c && { echo "[frozen-classes] FAIL: a class registered in a program that can reach Object.freeze untyped"; fail=1; }

if [[ $fail -eq 0 ]]; then echo "[frozen-classes] PASS (the refusal under TSAOT_FROZEN_CLASSES=1; the default and an untyped freezer as V8)"; fi
exit $fail
