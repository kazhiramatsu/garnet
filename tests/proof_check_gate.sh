#!/usr/bin/env bash
# The proof-check build (docs/receiver_proofs_design.md, "Checking what the compiler trusts"): with
# TSAOT_PROOF_CHECK=1 the generated code asserts, where a function is entered, what it otherwise uses without a
# test: a parameter typed with a class and a method's `this` hold an instance of the class, or undefined or null.
#   1. programs with a sibling behind a class type (tests/conformance/exhaustive/classes/sibling_*.ts), compiled with
#      the annotations trusted (TSAOT_PARAM_CLASS_HINTS=0), are reported, with the function, the parameter and the two
#      classes, and the program aborts;
#   2. TSAOT_PROOF_CHECK=report in the program's environment reports and goes on;
#   3. programs that keep the facts run as V8 runs them: instances, subclasses, undefined, a generic class's
#      specialization in the generic method, a class in a function (its `this` comes after the captured cells).
# The whole suite under the check: TSAOT_PROOF_CHECK=1 TSAOT_CONF_STRICT=1 scripts/gate.sh conf all.
set -uo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT" || exit 2
. scripts/difftest.sh || exit 2
export TSAOT_PROOF_CHECK=1
fail=0
want() { # <file> <text the report must have>
  TSAOT_PARAM_CLASS_HINTS=0 DT_EXPORT_FLAGS=--strict dt open "$(cat "tests/conformance/exhaustive/classes/$1")" > /dev/null 2>&1
  [[ -x build/dt ]] || { echo "[proof-check] FAIL: $1 did not build"; fail=1; return; }
  local out rc
  out=$(./build/dt 2>&1); rc=$?
  if [[ "$out" != *"garnet: proof check: "*"$2"* || $rc -ne 134 ]]; then
    echo "[proof-check] FAIL: $1: wanted a report with '$2' and an abort, got rc=$rc: $(echo "$out" | head -2 | cut -c1-200)"; fail=1
  fi
}
want sibling_wrong_downcast.ts "head, parameter 0 is typed A and holds an instance of B"
want sibling_narrower_override.ts "Sub_m, parameter 1 is typed A and holds an instance of B"
want sibling_array_alias.ts "head, parameter 0 is typed A and holds an instance of B"
want sibling_method_call.ts "A_show, parameter 0 is typed A and holds an instance of B"
# 2. report and go on (the last program built is sibling_method_call.ts)
out=$(TSAOT_PROOF_CHECK=report ./build/dt 2>&1); rc=$?
if [[ $rc -ne 0 || "$out" != *"proof check"* || "$out" != *"2:a;"* ]]; then
  echo "[proof-check] FAIL: report mode: rc=$rc: $(echo "$out" | head -3 | cut -c1-200)"; fail=1
fi
# 3. programs that keep the facts
res=$(DT_EXPORT_FLAGS=--strict dt kept 'class P { id: number = 1; }
class A extends P { items: number[] = [1, 2]; show(): string { return "A" + this.items.length + this.id; } }
class A2 extends A { more: string = "m"; show(): string { return super.show() + this.more; } }
function head(a: A): string { return a.show(); }
function maybe(a: A | undefined): string { return a === undefined ? "none" : a.show(); }
class Box<T> { v: T; constructor(v: T) { this.v = v; } get(): T { return this.v; } self(): Box<T> { return this; } }
function make(step: number) {
  return class Counter { n: number = 0; inc(): number { this.n += step; return this.n; } };
}
const K = make(3);
const k = new K();
k.inc();
const xs: A[] = [new A(), new A2()];
console.log(xs.map(head).join(","), maybe(undefined), maybe(xs[1]), new Box<number>(2.5).self().get(), new Box<string>("s").get(), k.inc());' 2>&1)
[[ "$res" == *" OK"* ]] || { echo "[proof-check] FAIL: a program that keeps the facts: $(echo "$res" | head -3 | cut -c1-300)"; fail=1; }
grep -q 'ts_proof_check_class(' build/dt.c || { echo "[proof-check] FAIL: no check in the generated C"; fail=1; }
if [[ $fail -eq 0 ]]; then echo "[proof-check] PASS (four sibling programs reported; report mode; a program that keeps the facts runs as V8)"; fi
exit $fail
