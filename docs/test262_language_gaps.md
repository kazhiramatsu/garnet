# test262: what is not implemented, after `language` (Session 371)

The night run of 2026-12-01 (`build/wt_dc`, the toolchain of 743290a) finished every directory of `language` (28) and
`built-ins/AbstractModuleSource`, `built-ins/AggregateError`; it was stopped at 12:59 inside `built-ins/Array` (Kaz),
whose chunk is redone when it goes on (`scripts/test262/night.sh` from `build/wt_dc`).

Its logs read with this branch's `summary.py`: 23,861 cases, in scope 21,005, pass 20,739 (98.73%), not passing 266.
Those 266, and the 102 cases outside the module directories the old harness counted as V8's failure (fixtures,
`asyncTest`), and what was left of the module directories, run again on `s371-test262` (c3f7b0d, 399 cases,
`build/t262_saved/list_rerun.log` in `build/wt_fix`): 180 pass now, 46 are V8's failures under the fixed harness,
**166 do not pass**. Below, every one of them by cause. "Silent" marks a wrong value or a program that should have
been refused and ran; the size is a guess (S: a check or a rewrite, M: one mechanism, L: a design).

**Status, end of 2026-12-01 (Session 371 (2), `docs/TODO.md`).** Done: A3, A6, A7, A8 (2 of 3), B2, B3 (before-init cases; the
2 factory-class cases belong to B1), B5 and B6 (the
static constructor's cases, the dynamic class's return checks), B7, B8, B9, B10, B11, C1, C2, C4, D1-D4, E1 (the `for` head's
dead zone, `await using` not evaluated, `delete C.name`), F1, F2, F3, F4, F5, F6. Left: A1 (classes) / A2, A4, A5, B1, B4, B5/B6 through arrows
(super() or `this` in an arrow of a derived constructor, super() in a finally), C3, G1. The cases
V8 fails too and garnet passes now count as passes (`summary.py`); what is left of them is in the TODO entry.

## Modules

| | What | Cases | Silent | Size |
|---|---|---|---|---|
| A1 | A `let` / `const` / `class` export read before its module evaluated (an import cycle, a self-import) is no ReferenceError (`module-code/instn-iee-bndng-*`, `instn-named-bndng-*`; `docs/tdz_design.md` does not see through a cycle) | 8 | yes | L |
| A2 | The same read through the namespace object (`namespace/internals/*-uninit`) | 7 | yes | with A1 |
| A3 | `export default unresolvable;` evaluates nothing: no ReferenceError (an identifier default is taken as an alias) | 1 | yes | S |
| A4 | Top-level await: a sibling module waits for an async one, a self-import's resolution ticks | 2 | yes | M |
| A5 | `export const x = await {}` is TypeScript's parse error (TS1005) | 2 | no | parser |
| A6 | `export * as "a string" from` is refused | 1 | no | S |
| A7 | `import defer` of a missing module is a compile reject (a resolution error is expected) | 1 | no | S |
| A8 | `import()` of a specifier the program builds (`x + a`, a patched `Array.prototype.toString`) | 3 | no | S (concatenation of literals) |

## Classes

| | What | Cases | Silent | Size |
|---|---|---|---|---|
| B1 | Private names are one per class declaration, not per evaluation (`*-multiple-evaluations-of-class*`; CLAUDE.md) | 11 | yes | L |
| B2 | Private methods and accessors are usable before `super()` returns (`prod-private-*-before-super-return-*`) | 6 | yes | M |
| B3 | A private field read or written before its initializer ran answers undefined, no TypeError (`privatefield{get,set}-typeerror-*`; CLAUDE.md) | 4 | yes | M |
| B4 | A private element through a Proxy receiver is refused where the Proxy's own brand answers (`private*-on-proxy`) | 3 | no | M |
| B5 | The constructor's this-binding state: `this` before `super()` (in an argument, an arrow, a derived class that never calls super), a second `super()` (it calls the parent, then throws) | 13 | yes | M |
| B6 | A derived constructor's return override (`return 0` → TypeError, `return undefined` after a missing super); 4 of the 10 abort with "dynamic method dispatch is not yet implemented" | 10 | 6 yes, 4 loud | M |
| B7 | `class A extends fn` where fn is an arrow, async or generator function: no TypeError | 4 | yes | S |
| B8 | The class's inner name binding: a method reads the outer binding after `C = null`; a class body's assignment to its own name | 5 | yes | M |
| B9 | The class's name in its own `extends` expression is a compile reject (cyclic extends), V8 throws at run time | 3 | no | S |
| B10 | A static field declared twice, or over a static method of its name (`static g() {}; static g = this.g()`) | 1 | yes | S |
| B11 | A class prototype's key order with computed members (`getOwnPropertyNames`) | 1 | yes | M |

## Iteration and scopes

| | What | Cases | Silent | Size |
|---|---|---|---|---|
| C1 | `for..of` over an iterable whose `@@iterator` was assigned (not declared in a literal or a class): `break`, `continue`, `return`, `throw` and a throwing assignment do not call `return()`; a non-object result of `return()` and a null or throwing `return` getter are not checked | 10 | yes | M |
| C2 | `for await` over an iterable whose `@@asyncIterator` was assigned: a compile reject ("for-await over a non-async-iterable") | 5 | no | M |
| C3 | `for await` over a sync iterator: the continuation after an abrupt `constructor` read | 1 | yes | M |
| C4 | Per-iteration bindings seen by closures in a `for` head (`for (let x = ..., f = () => x; ...)`, the test and increment positions), in `for-in` / `for-of` heads (TDZ of the head's names in the expression), in a `catch` parameter's defaults | 9 | yes | M |

## Early errors (a program V8 refuses runs here)

| | What | Cases | Silent | Size |
|---|---|---|---|---|
| D1 | `using` / `await using` directly in a `case` / `default` clause, and as a `for` head with an initializer of the wrong form | 12 | yes | S |
| D2 | `for (let x; ;) { var x; }` (a head's bound name redeclared by a `var` of the body), for, for-in and for-of | 6 | yes | S |
| D3 | `for-in` heads: a rest element or property not last | 5 | yes | S |
| D4 | `catch (e) { function e() {} }` and its lexical form; `return` in a static block | 3 | yes | S |

## Explicit resource management and smaller built-in gaps

| | What | Cases | Silent | Size |
|---|---|---|---|---|
| E1 | `using` / `await using`: an anonymous class's name from the binding, the TDZ of a `for` head's binding, no await when the declaration was not evaluated | 5 | yes | M |
| F1 | `arguments[Symbol.iterator]` is not an own property, `delete arguments.length` (CLAUDE.md) | 3 | yes | M |
| F2 | `AggregateError`: `length` 2, a Symbol message's ToString, `prototype` read only | 3 | yes | S |
| F3 | A function's own `prototype` set to undefined drops the property (`async-generator/default-proto`) | 1 | yes | S |
| F4 | `0..x = v` through a Proxy on `Number.prototype`'s chain: TypeError where the trap answers | 1 | yes | M |
| F5 | `yield*` over a boolean through a patched `Boolean.prototype[Symbol.iterator]` | 1 | yes | M |
| F6 | `Object.constructor` (the Function constructor) as a value | 1 | no | S |
| G1 | Identifier characters of Unicode 16 and 17: TypeScript's scanner refuses them (TS1127) | 4 | no | parser |

## Not garnet's (10 of the 166)

- `extends Function` (6: `subclass-builtins/subclass-Function`, `subclass/builtin-objects/Function/*`): every case
  builds a function from a string (`new Fn('a', 'return a')`): code at run time, out of scope as `no-eval` is.
- `literals/numeric/legacy-octal-integer`, `non-octal-decimal-integer` (`flags: [noStrict]`): sloppy only; the V8 oracle
  passed them because TypeScript's transpile rewrote the literal.
- `global-code/decl-lex-restricted-global`: a script's early error, which a module has not; V8 accepts it too, but
  summary.py's PASS path counts an accepted negative case as wrong even when V8's output is the same (to fix there).
- `async-arrow-function/prototype`: the harness's `wellKnownIntrinsicObjects.js` obtains `%AsyncFunction%` from source
  text.

Also hidden under V8's failure: the 12 `class/elements/escaped-{get,static}-field-*` cases (an escaped `get` or
`static` as a field's name before a line break) fail in the oracle too, as TypeScript's transpile mis-reads them; garnet
refuses them with TS1260 / TS1005. A source rewrite of the escaped word into a string name would pass them.
