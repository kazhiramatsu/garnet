#!/bin/bash
set -e
cd "$(dirname "$0")/.."
cp -r /home/claude/exporter/node_modules exporter/ 2>/dev/null || true
tmp=$(mktemp -d); fail=0
chk(){ echo "$2" > "$tmp/t.ts"; if node exporter/exporter.js "$tmp/t.ts" "$tmp/t.json" "$tmp/tl.json" 2>/dev/null; then echo "[reject-syntax] FAIL: $1 accepted"; fail=1; fi; }
# multi-level labeled break/continue is now supported (conformance_fixes §44),
# EXCEPT: multi-level labeled jumps inside explicit try/finally remain rejected
# until both the plain and coroutine emitters support the same completion scopes.
chk "multi-level break inside try/finally" 'function main(): void { let r=""; outer: for(let i=0;i<3;i++){ for(let j=0;j<3;j++){ try{ if(j===1) break outer; }finally{ r+="f"; } } } console.log(r); }'
chk "self-referential class extends" 'class C extends C {} function main(): void { console.log(1); } main();'
chk "mutually-cyclic class extends" 'class A extends B {} class B extends A {} function main(): void { console.log(1); } main();'
# A base that is not a class declaration (a mixin call, a class-valued binding)
# was neither laid out nor linked: the instance lacked the base's fields and
# methods (silent wrong values before). `extends ns.Base` is a class name.
# (A member-less class over a mixin call or a class-valued binding is SUPPORTED since the rxjs
# session: a derived constructor over the value, tests/conformance/exhaustive/classes/dynamic_base_empty.ts
# and dynamic_base_sized_fields.ts.)
chk "value import linkage" 'import { value } from "./dep"; console.log(value);'
chk "lexical TDZ read" 'console.log(x); let x = 1;'
chk "lexical TDZ self read" 'let x = x; console.log(x);'
# Class capture of enclosing-function locals: constructors / field initializers /
# dynamic-keyed members now THREAD function-local cells (conformance_fixes §90), so
# the factory-function pattern works. Still loud-rejected: a NAMED (vtable) method
# or accessor capturing a function-local (the vtable ABI can't thread the cell).
# (Static dynamic/symbol computed members and dynamic/symbol instance accessors are
# now SUPPORTED — see tests/rejects_symbol.sh for what's installed vs still rejected.)
# `new X()` where X does not statically resolve to a known class or supported
# built-in: a class value held in a variable (a class can't carry a captured env
# as a runtime value), or an unsupported built-in constructor.
# Previously silently produced an empty object; now loud-rejected (§90).
# `const K = C; new K()` and the explicit-ctor factory `makeClass(z)` now work
# (§102, class value carrying classId). A NO-CTOR class that captures an enclosing
# function local is ALSO supported now (the synthesized class-value ctor threads the
# captured cells on the value's env, resolved at the value-creation site) — see
# classes/class_value_noctor_capture.ts. Still rejected: a parent EXPLICIT ctor that
# captures a function local, reached via a no-ctor subclass value (v1 conservative).
# Object.prototype.{toString,...} (§128), Array/String/Map/Set/Number/Boolean.prototype.<m>
# (§129), and Function.prototype.{call,apply,bind} (§129) are first-class values now.
# A bare `Array/String/Map/Set/Number/Boolean.prototype` object is ALSO a value now (§133/§203:
# Array.prototype is an Array exotic, so Array.isArray(Array.prototype) is true), as
# is `Array.prototype.toSorted` (toSorted/toReversed/with/toSpliced are real methods
# now, §133), and a bare `Function.prototype` (a callable no-op, typeof "function" —
# §134).
# (NOTE: now that these prototypes are values, reading an INHERITED Object.prototype
# method off one AS A VALUE — e.g. `Function.prototype.toString` / `[].hasOwnProperty`
# without calling it — yields undefined, the same pre-existing gap as `({}).toString`
# as a value. The CALL forms work. This is a known DIFF, not a reject.)
# `x instanceof C` now accepts constructor values and an `any`-typed RHS.
# Runtime validation preserves JavaScript's TypeError for a non-constructor;
# see classes/instanceof_dynamic_rhs.ts.
# (`new K(...)` on a polymorphic class value (cond ? A : B) now fully supports ctor
# args to a no-constructor member: dropped when there's no explicit-ctor ancestor, or
# forwarded as `super(...args)` to a parent ctor — even one capturing a function local
# (the parent's cells ride on the synthesized ctor's env). See §140/§141 and
# classes/new_polymorphic_args_noctor.ts. No poly-new compile-time reject remains; a
# genuinely cross-scope class value falls back to a non-constructible container that
# fails loudly at runtime.)
# An UNSUPPORTED method on a raw NUMBER read as a VALUE (not called), e.g.
# `(5).toLocaleString` without `()`. Supported number methods (toString/toFixed/
# toPrecision) are now boxed as first-class values (§101); a method we don't have
# (toLocaleString) still loud-rejects rather than silently loading undefined.
chk "unsupported number method as a value"    'function main(): void { const f:any = (5).toLocaleString; console.log(typeof f); }'
# (`super.x = v` is now fully supported — declared data field / parent accessor setter
# / static members; getter-only writes throw a catchable TypeError and undeclared
# properties create own data, both matching JS — see conformance_fixes §124–§127.)
# Untyped programs (no annotation trusted, JavaScript's early errors refused): TypeScript's "'super' can only be
# referenced in a derived class" (2335) is an early error for `super()` alone; a `super` property in a base
# class's method is valid JavaScript (its base is the home object's prototype).
chk_untyped(){ echo "$2" > "$tmp/t.ts"; if TSAOT_UNTYPED=1 node exporter/exporter.js "$tmp/t.ts" "$tmp/t.json" "$tmp/tl.json" >/dev/null 2>&1; then echo "[reject-syntax] FAIL: $1 accepted"; fail=1; fi; }
acc_untyped(){ echo "$2" > "$tmp/t.ts"; if ! TSAOT_UNTYPED=1 node exporter/exporter.js "$tmp/t.ts" "$tmp/t.json" "$tmp/tl.json" >/dev/null 2>&1; then echo "[reject-syntax] FAIL: $1 refused"; fail=1; fi; }
chk_untyped "super() in a base class" 'class C { constructor() { super(); } } console.log(new C());'
acc_untyped "a super property in a base class" 'class C { static s() { return super.toString === Function.prototype.toString; } m() { return super.toString(); } } console.log(C.s(), new C().m());'
# Session 371 (test262): JavaScript's early errors TypeScript reports as type errors only or lets through in
# untyped code: a parenthesized name deleted in strict code, two `__proto__: v` of one literal (a destructuring
# pattern's are targets), an escaped `async`, a module's `var` beside its function of one name, a lone surrogate in
# an export name, a default import in `import defer`.
chk_untyped "delete of a parenthesized name" 'let x = 1; console.log(delete ((x)));'
chk_untyped "two __proto__ in a literal" 'console.log({ __proto__: null, other: 1, "__proto__": null });'
acc_untyped "two __proto__ in a destructuring pattern" 'let a, b; ({ __proto__: a, __proto__: b } = {}); console.log(a === b);'
chk_untyped "an escaped async" 'const f = \u0061sync () => {}; console.log(f);'
chk_untyped "a module var beside its function" 'var smoosh; function smoosh() {} console.log(smoosh);'
chk_untyped "a lone surrogate in an export name" 'function Foo() {} export { Foo as "\uD83D" };'
acc_untyped "a static method named constructor" 'class C { static constructor() { return 1; } static async constructor2() {} } console.log(C.constructor());'
# Session 371 (2): the early errors of `using` the source rewrite hid (a declaration directly in a case clause, a
# `for..of` head with an initializer), and the ones `// @ts-nocheck` hides or TypeScript does not make: a catch
# parameter redeclared in its block, `return` in a static block, a for head's lexical name declared again by a `var`
# of the body, an assignment pattern's rest that is not last (a `for..in` head's included).
chk_untyped "using directly in a case clause" 'switch (0) { case 0: using x = null; }'
chk_untyped "a for..of using with an initializer" 'const o = { [Symbol.dispose]() {} }; for (using x = o of []) {}'
chk_untyped "a for..in head with an initializer" 'for (var x = 1 in {}) {}'
chk_untyped "a catch parameter redeclared by let" 'try {} catch (e) { let e; }'
chk_untyped "a catch parameter redeclared by a function" 'try {} catch (e) { function e() {} }'
chk_untyped "return in a static block" 'class C { static { return; } }'
chk_untyped "a for head name redeclared by var" 'for (let x of []) { var x; }'
chk_untyped "a rest not last in a for..in head" 'var x, y; for ([...x, y] in {}) ;'
acc_untyped "var redeclaring an identifier catch parameter" 'try {} catch (e) { var e; } console.log(1);'
acc_untyped "a spread in a default of a pattern" 'var x, a = [1]; [x = [...a, 2]] = []; console.log(x);'
[ $fail -eq 0 ] && echo "[reject-syntax] PASS: finally-crossing-label / import-linkage / TDZ / number-method-value rejected"
exit $fail
