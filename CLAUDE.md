# garnet — Claude Code working guide

**garnet** is an AOT compiler from TypeScript to C (formerly named tsaot). The frontend
(exporter) is TypeScript; the analyzer/emitter is **implemented mainly in Rust** (self-hosting
was demonstrated in §313, but for build-performance reasons the main development was moved back to
Rust in §315; selfhost is kept as a performance metric).
**Write commit messages, code comments, and documentation in English.**

> Note: the internal identifiers and the cargo binary name are still `tsaot` (renaming is on hold
> because the blast radius is large). Do not bulk-replace `tsaot` in the source without an explicit
> instruction.

## Read these first, in order
1. **The end of `docs/TODO.md`** (by session number) — this is the **single source of truth for
   progress**. Read the tail first to grasp the current state.
2. On first use, or before setup is complete, `CLAUDE_CODE_HANDOFF.md` (setup steps and workflow details).
3. **For how to actually do the work (build / V8 diff / debugging / search map / post-fix gates /
   pitfalls), see `docs/agent_workflow.md`** — the practical handbook covering "fixing one bug through
   to committing it safely."

## Progress-logging rules
- **Accumulate the progress log by appending to the end of `docs/TODO.md`. Do NOT store progress in
  memory (MEMORY.md)** (putting it in memory bloats and stales the context; what the repo should record
  belongs in the repo).
- Append a numbered summary of each completed session to TODO.md.
- Write new log entries in English. (The existing history is Japanese; new entries go in English.)

## Discipline
- **Fix bugs one at a time via V8 diff.** Source `scripts/difftest.sh` and run
  `dt "name" 'function main(){...}main();'`, or use `diff` from `build/diff.sh`. Compare garnet's native
  output against node (= V8).
- **Prioritize eliminating silent miscompiles (silently wrong values).** A reject must be loud (a
  compile-time error or a catchable throw). Silently ignoring is not allowed.
- **Keep perf regressions at zero.** Do not add branches/cost to the hot path (if you must, gate it
  behind a single predictable branch).
- Completion criteria: **all conformance green + ci_fast/unit + bench (perf budget) + bundler all
  green.** Add a minimal conformance test for each new feature.
- **The heavy gates run on GitHub's runners, not on the development machine** (`docs/hosted_ci.md`, Session
  373): before a push `scripts/gate.sh local '<filter>'` (build, a smoke, the change's fixtures, the benchmark
  budgets: about a minute); the push starts every correctness gate in parallel; `scripts/gate.sh hosted wait`
  reads the result, which is green before main. Times (budgets, A/Bs) are measured locally only. **The GC
  stress is hosted only** (`scripts/gate.sh gc` refuses to run on a development machine).

## Layout
- `exporter/` … TS→IR. The sole frontend implementation. A primary development target.
- `analyzer/` … Rust. **The main implementation and the locus of development (unfrozen in §315**; the
  cargo binary name is `tsaot`). emit_c (`analyzer/src/emit_c.rs`) does IR→C. Behavior-invariant
  refactors are verified by byte-parity against the frozen analyzer_ts (`scripts/emitc_diff.sh`
  327/327). Changes that alter the output come after parity graduation (plan P4).
- `analyzer_ts/` … The TS-based analyzer (the self-hosted version). **Frozen in §315 (source changes
  forbidden; no porting of new features).** Its roles are ① the flagship benchmark (a real-program load
  of 66k instructions) ② the byte-parity oracle during the mechanical-Rust-refactor phase.
- `runtime/ts_rt.c` … The shared runtime. A primary development target.
- `runtime/regexp/` … garnet's regular expression engine (`docs/regexp_vm_design.md`): parser, bytecode
  compiler, backtracking VM, generated Unicode tables, and the adapter that owns the RegExp objects.
- `lib/garnet/` … garnet's own modules (`garnet:shared`, `garnet:arena`, `garnet:json`, `garnet:ndarray`, `garnet:metal`,
  `garnet:llama`, `garnet:llama_metal`): TypeScript compiled with the program (the exporter maps `garnet:*`
  here); a `<name>_node.ts` beside one is the V8 oracle's polyfill (`scripts/garnet_scheme_loader.mjs`).
  The runtime side is a `__garnet*` host object in ts_rt.c (`runtime/node_host.c`, `runtime/metal_host.c`
  are included at its end).
- `lib/node/` … the Node.js modules (`node:path`, `node:fs`, ...; `docs/node_compat_design.md`): TypeScript
  compiled with the program over `runtime/node_host.c` (`__garnet_node`). Under the V8 oracle a `node:`
  import is Node itself, so every fixture in `tests/conformance/exhaustive/node/` is a differential test.

## Development policy (since session 315: Rust-centric)
- **Do new development in Rust (analyzer/), the exporter, and the runtime.** Do not port features into
  analyzer_ts (it is frozen; the only exception is the minimal fixes needed to keep the selfhost bench
  compilable, with output-invariance proven by parity).
- **selfhost is a performance metric**: as the flagship benchmark, measure the speed at which garnet
  compiles the frozen analyzer_ts and the emit speed of the generated native. Typed-native builds go
  through `scripts/typed_selfhost.sh` (selfhost_typed.ts).
- Verification is two-tier: behavior-invariant Rust changes = byte-parity (`emitc_diff.sh`) / changes
  that alter output = V8 diff (conformance + bundler + diffall/fixpoint) + bench budget. See
  `docs/refactor_master_plan.md` (v2) for details.

## Cross-cutting lessons (not obvious from the code, and they bite every time)
- **TS/ESM is always strict.** Sloppy behavior (e.g. silently ignoring a write to a frozen object) is a
  silent miscompile. Running the oracle in the same module format as the execution engine (ESM) surfaces
  hidden semantic drift.
- **Whole-program AOT is inherently bundling-oriented.** `ts.Symbol` keying + the checker's alias
  resolution make module linking almost free.
- **When you add a new field to an IR struct (Local/ClassDef etc.), you must also update the
  construction sites in `analyzer/.../sroa.rs` and the literal files under `tests/*.rs` (six build a `Function` literal as of Session 356,
  `tests/devirt_tests.rs` a `ClassDef`).** What the exporter tells the analyzer about a class goes in such a field, not in the
  class's name (a specialization was read from `Box$number` until Session 373: a class named `Box$` broke it).
- **GC: a function that allocates must root its live tsv arguments** (root/unroot around clone/new).
  Confirm with the GC-stress probe.
- **A runtime array the collector marks as roots must shrink as it is consumed.** The microtask
  queue was drained by a local index and marked from 0: a promise-only program (one drain from start
  to end) kept every coroutine it had resumed alive (Session 358: hono_app 2.2x, 234 -> 19 MB). Mark
  the pending range only.
- **When a closure captures a loop variable, writes to the variable must always go through the capture
  cell (StoreField VALUE).** A raw direct write to the local bypasses the cell and yields undefined.
- **Type-driven optimizations (unbox/SROA) tend to drop values.** Watch out for `never`/conditional
  types and per-body processing (array SROA does not see whole-function escape). Err on the safe side.
- **Methods boxed onto the proto must be created after g_function_proto is initialized** (so that
  `.call`/`.apply`/`.bind` resolve).
- **A namespace mismatch between the METHOD key and the FIELD key is a regular cause of silent DIFFs.**
- **A field has one struct view** (`field_struct`, Session 362). The class structs are flat, a subclass's
  does not contain its parent's, so clang's TBAA takes `((Sub*)p)->f3` and `((Base*)p)->f3` for two
  objects and a load passes a store (silent, default and strict). Every access to a class field, new
  emission included, goes through the declaring class's struct.
- **What a reader caches of a cell goes beside the cell when the cell is a shared worker's.** A region is one
  memory for every process that maps it: a cache written into its cell is every reader's, and an id of one
  process (a string's property key) names something else in the next (silent, Session 372; the hash and a
  collection's order before it, `docs/published_graphs_design.md`). `TSAOT_PUBLISH_PROTECT=1` makes such a
  write a fault: run it on a new workload, not only on the one the gates know (fork workers only: it protects nothing
  under the isolates). Under the OS-thread workers the same holds for a published cell and another isolate's
  (`ts_string_cell_mine`): an append in place, a cache in a string's words, a lazily made prototype (the publisher
  makes it now) were each a race or a dangling cell (Session 374); and an exiting isolate finalizes every cell it
  made, its open runs' included, before its blocks go back (a process-wide table keyed by address kept their entries,
  and the next isolate freed through them). `scripts/gate.sh threads` runs the worker fixtures under the threads.
- **A cache keyed by a class word assumes one prototype chain per word.** A class in a function has a
  prototype per evaluation: an instance of a later evaluation carries `TS_CLS_RELINKED`
  (`ts_instance_of_evaluation`) and takes the full lookup, or a site's cache answers the first evaluation's
  method (silent, Session 363). A cache that found its answer up the chain checks the holder it found, not what lies
  between: a method put on a subclass's prototype after a site had called the inherited one was not seen (silent,
  Session 374); a property added to a class prototype moves the relink epoch the caches are filled in. `instanceof` by the class's interval is such a cache: a relinked instance, a class's
  prototype object and what `new F()` makes behind a class prototype are outside the interval and behind the
  prototype, so the interval answers for a sized instance and the chain walk for the rest (the interval alone
  answered false, Session 373).
- **What a side table keeps by a cell's address leaves with the cell, and a young cell dies unvisited.** Only the
  logged young cells are visited at their death (`gc_young_log_once`: the kinds with something to release, a large
  cell). A Map's iteration order ids went into a table keyed by the cell's address; the dead Map's entry stayed and
  the next Map made at that address took it (a `for..of` visited an entry twice, silent, Session 373). Whatever
  makes such an entry logs the cell.
- **An assumption about the whole program is held where it would break, or it is a proof; and held is not yet
  right.** The branch's freeze facts took the frozen test off a store on a flow analysis's word, and the flow
  missed every route it had no rule for (33 programs, silent). The class fact came back with the runtime
  refusing the freeze that would break it (`docs/frozen_classes_design.md`): wrong became loud. The reviewer
  that had not written it then found valid programs that stop (an arena, a `deepFreeze` over a type guard), so
  it is asked for, not the default: a check makes a guess safe, and only a program's own runs make it a good
  guess for that program.
- **A formula two paths must agree on is one function.** A Map's delete hashed a reference key in `sv0_hash`, its
  insertion in `ts_ref_hash`: one expression written twice, until one of them changed its shift and delete missed
  every object and symbol key of an indexed collection (silent, Session 373: vue's compiler kept a helper it had
  removed).
- **`TS_HDR_PUBLISHED` says "another heap's" under the isolates only.** In a process without them `publish` flags
  the cell where it is, a young one included: a collector's filter that skips the flag in both builds frees the
  graph under its owner (Session 373).
- **A fact about a parameter needs every call that reaches the entry, the function's own calls among them.** An argument
  the first pass could not prove was skipped, so the integer entry of a recursive function took the one outside call's
  constant for the parameter (`gcd(1071, 462)` was 147, Session 363). What is assumed of a recursive call holds only as
  far as something validates it: an integer, here, and no constant, range or sign. And a call the program does not
  resolve enters too: a method called through an interface, read as a value or by a computed key, a function handed to
  `map`, passed a fraction to a parameter the resolved calls gave integers, and the generic entry cut it (silent,
  Session 372). A typed call site's arguments are in the join, every other entry tests its arguments and enters the
  function's wide entry when one does not fit (`docs/param_facts_design.md`). Every kind of fact has its test in
  that entry (`emit_direct_forwarder`) and its function a wide entry: the array and typed-array facts had neither,
  and a method called by a computed key with undefined was a fault (Session 373); the object-or-undefined fact neither
  (Session 374). A wide body is entered with what failed those tests: it uses no fact proved from the direct bodies
  (its callees' returns; a field's contents, whose stores it makes through the runtime's checking store). And a fact found by starting from
  "every parameter is one" and removing what a round refutes is a fact at the fixed point only: a loop that stops
  at a bound of rounds keeps what it had not reached yet (a parameter 33 calls down a chain, a fault; Session 373).
- **Every value with the object selector is read before its kind is known.** Generated guards take `cls` and `shape` at
  their offsets from anything `ts_is_obj` admits, so a cell that does not begin with `ts_obj_common` keeps both words zero and
  says so in a `_Static_assert` (`TS_CELL_ZERO_WORDS`). A BigInt's first limb stood there: `1n instanceof A` was true (Session 363).
  What must leave such a cell out of an object test is `ts_is_prim_cell`; `ts_is_obj` alone says "selector", not "object".
  The property path reads the map's length and index the same way: a cell `ts_is_propbag` admits covers the prefix's
  extent (a Symbol's ended before the index word once the size classes went to 8 bytes: the next cell's header, a
  fault; Session 373).
- **The test runners' batch export checks no types.** A program the driver refuses as ill-typed passes the conformance
  and bundler suites (90 fixtures are ill-typed under the batch's options). A rewrite of the user's source must refuse
  itself when it leaves a module ill-typed, as the worker entries' does (their root module's types went through every
  gate, Session 374).
- **The runtime is a native object beside the ThinLTO units: a declaration in `ts_rt.h` is all the C
  compiler knows of a runtime function** (`docs/c_for_the_compiler_design.md`, Session 367). A function
  every path of which throws is `TS_RT_NORETURN`; the out-of-line half of a test generated code makes in
  line is `TS_RT_SLOW_CALL` (`preserve_most`: every declaration must carry it, the convention is part of
  the call); a guard's failing side is written `TS_RT_UNLIKELY`. A returning call left in a hot function,
  taken or not, puts its live values in callee-saved registers that every call of the function saves.
- **The module initialization's frame is under everything.** A build in units cuts it into chunks
  (`docs/startup_design.md`); when the split gives up it stays one function compiled at `-O0`, whose
  30 K locals the conservative stack scan then walks at every collection of every process (tsc-ts: 2.4%
  of a compile, unnoticed for five sessions). The analyzer says `[units] ... is not split`: read it.
- **A word is read through the definitions of `ts_rt.h`: an object's word is its address, a number's word its
  bits xor a constant** (`docs/unmasked_pointers_design.md`, Sessions 369 and 370). The NaN-boxing before it
  (representation 0, removed in Session 370) read a raw double, two integers of a cell header and the zero word as
  numbers, which hid a specialization's double field read through its generic class's struct, `instanceof` walking
  a BigInt's length as a prototype, and Object.prototype's unwritten prototype field; such a word now reads as
  another number or as a reference, and the checking build (`-DTS_VALUE_CHECK`) aborts on the zero word. Only the
  marked definitions blocks read a word's bits (`tests/value_rep_gate.sh`). A bisect across the switch builds
  commits from before it (a link guard refuses objects of the two representations together).
- **A proof about a field's contents is a proof about instances: ask first what can stand behind the receiver's
  type.** A parameter typed with a class and the `this` of a call resolved by the receiver's type are read through
  the class's layout untested. Array fields (Session 373: a field every store of which is an array, read without
  the array test) passed every gate and were crashed by a review through receivers that were no instances: a
  sibling behind the type, a plain `Object.assign({}, c)`, a function type. The last two were wrong values on main
  (fixed in the exporter's structural flows); array fields came back for the fields the hierarchy's root declares,
  which a sibling has too; the siblings themselves are open (`tests/open_cases/typed_receivers/`,
  `docs/receiver_proofs_design.md` "The ground under a class type"). **A change that takes a test away from a
  typed access runs the suite under the proof-check build** (`TSAOT_PROOF_CHECK=1 TSAOT_CONF_STRICT=1
  scripts/gate.sh conf all`: the generated code asserts what it trusts and names the place), **and is reviewed
  by an agent that did not write it.**
- **A class type says nothing about undefined.** `xs[5]`, a hole, `m.get(k)!` have the element's type and hold
  undefined; `ts_obj_ptr` tells the C compiler its word is an object's (`__builtin_assume`), so an access no
  guard tested is undefined behavior, not a clean fault (`xs[5].show()` was a SIGSEGV until Session 373). A
  class-typed receiver is an object only where something made it one: an allocation in the function, a guard,
  the object test of `nullish_receivers` (a parameter's access, a resolved call's receiver).
- **An object type admits more than objects, and a local more than its instructions define.** A string is assignable to
  `{ length: number }`, a function to an interface of its members: a field may be stored as a reference only when no
  primitive and no function has all of its type's members (`exporter.ts` `holdsOnlyHeapObjects`). A fact about a local
  made from its definitions leaves out its parameters and what a `catch` binds, which no instruction defines
  (`compact_value_locals`; a caught value was taken for an object, Session 376).
- **`ts_to_num` is a raw bit reinterpretation (not ToNumber).** `undefined`→NaN matches JS, but
  `null`→NaN does not.
- **Gate a new feature behind a single predictable branch** (e.g. `if (g_has_proxies && ...)`) = zero
  hot-path regression when the feature is unused.
- **Under machine load, absolute bench numbers are untrustworthy. Judge by direct A/B measurement.**
- **AOT design**: there is no runtime Environment Record. ResolveBinding is delegated to the TS
  checker's compile-time scope resolution = builtin detection is symbol-based (shadow-aware).

## Known remaining items (low priority, intentionally deferred)
- Precision of int-specialized `+`/`-` loop variables in the rare case they straddle [2^53, 2^63]
  (V8 uses double rounding).
- Array.prototype monkey-patch: a replaced method (`Array.prototype.push = f`) is not seen by a typed call
  (outside the model; replacing or deleting `Array.prototype[Symbol.iterator]` is honored: a program that
  names it walks every array through the protocol, Session 363).
- An array with accessor elements (`Object.defineProperty(a, 1, { get })`) in a program that does not name
  `Array.prototype`: the generic methods read every element first (a getter runs more often than under V8,
  `indexOf` does not stop at its find, `copyWithin` writes through an accessor it would not reach). A
  function's `length` redefined moves to the end of its keys; `delete arguments.length` is a ReferenceError
  (V8: true). V8 itself answers `Object.isFrozen` true for a non-extensible empty array and a sealed function,
  whose `length` and `prototype` stay writable; garnet answers false, as the specification does (Session 364).
- A method borrowed with a `this` of another class (`D.prototype.d.call(x)`) takes a clone whose `this.m()` calls
  dispatch by name (Session 364, `docs/foreign_receivers_design.md`), except an async or generator method and an
  arrow function inside the method (its `this` is a capture). An own method assigned through an `any` value
  (`const d: any = new D(); d.y = f`) is not seen by `this.y()` in D's methods: writes through `any` are trusted,
  where a write through a value typed as D makes the class dynamic.
- A monomorphized numeric class field (`x: number`, unboxed double) reads as 0 before its first
  assignment (V8: undefined). Boxed fields and typed cells are initialized to undefined (Session 350).
- Likewise a `number`-typed parameter that receives no argument (a call or `new` through an `any`
  cast with fewer arguments) reads as 0 in typed mode (V8: undefined); the direct entry has no
  representation for a missing number (Session 350 x32 note).
- An `any` value that holds a non-number, assigned to a `number`-typed local, is unboxed in
  typed mode (V8 keeps the value; garnet reads NaN): typed mode trusts the annotation (Session 350
  x53 note). So does a `var` TypeScript types as a number, read through a closure before its initializer runs
  (TypeScript assumes the closure runs after; garnet reads NaN where V8 has undefined, Session 371). An explicit `x as number` with nothing behind it, and a number field out of JSON, are `any`
  used in place and a TypeError flowing into a number slot (`docs/cast_to_number_design.md`).
- A property read through an index signature (`d.zz` with `d: Record<string, number>`, the key absent)
  is typed `number` by the annotation and read unboxed in typed mode: garnet reads NaN and `typeof`
  says "number" where V8 gives undefined. The keyed form (`d[k]`, `d["zz"]`) keeps the value
  (Session 353 real-projects note; lowering `obj["lit"]` as a named access was reverted for this).
- A declared class field without an initializer is laid out (and enumerated) at its declaration
  position, the ES2022 `useDefineForClassFields` semantics; under the legacy semantics (the
  conformance oracle transpiles at ES2020, a project with a lower target) V8 creates it at its first
  assignment, so its key order differs there (Session 354). A declaration without a value over a parent's field resets it
  (Session 377) unless the project's options say fields are assigned (`useDefineForClassFields`, a target below ES2022);
  with no tsconfig fields are defined. The library's own classes write `declare` where they only narrow a type. A static written through `this` on a
  subclass that has no static container of its own lands on the ancestor's container.
- A `number` class field whose every static store is an integer is an integer slot (Session 353,
  `docs/int32_fields_design.md` "Store-proven fields"); a dynamic store of a fraction into it
  (`(n as any).pos = 2.5`) throws a TypeError naming the field (V8 stores the fraction).
  `TSAOT_INT_STORE_FIELDS=0` turns it off.
- A class field declared an array whose every static store is an array is read without the array test
  in a program of closed receivers (Session 373, `docs/receiver_proofs_design.md` "Array fields"); a store
  the compiler does not see (a computed key, `Object.assign`, `Reflect.set` on a value whose type hides the
  class) of a value that is no array into it throws a TypeError naming the field (V8 stores the value).
  `TSAOT_ARRAY_FIELDS=0` turns it off. `TSAOT_OBJECT_FIELDS=1` asks for the same of a field every store of which is
  an object (or an object or undefined): a store the compiler does not see of another value is a TypeError naming the
  field. It is not the default (Session 374: such stores were faults at the next read, and the fact is 0.04% of tsc-ts).
- An ordinary (non-const) enum's member with a constant value is read as that constant at every
  `E.A` / `E["A"]` site (Session 355), as TypeScript inlines const enum members: a write to the enum
  object through `any` (`(E as any).A = 5`) is not seen by those reads, and a read before the enum's
  module has evaluated (an import cycle) gives the constant where V8 throws. The enum object itself
  is intact for `Object.keys(E)`, `E[0]` and a variable key. `TSAOT_ENUM_FOLD=0` keeps the loads.
- A private name (`docs/private_names_design.md`) is one per class declaration, not per evaluation: an
  instance of one evaluation of a class in a function passes the checks of another. An element read
  before its initializer ran answers undefined (V8: a TypeError), and a frozen object's private field
  cannot be written.
- An object made inside a shared worker's arena (`garnet:arena`, docs/arena_design.md) is frozen when the arena ends, whether a
  `publish` reaches it or not (Node's polyfill freezes what `publish` reaches); an arena's cell that refers to a mutable cell the
  worker made outside it hands that cell over unfrozen (`TSAOT_ARENA_CHECK=1` finds it).
- `Request.signal` is the init's signal itself (Node: a fresh signal following it), and
  `ArrayBuffer.isView` does not recognize the library's `DataView` (docs/web_fetch_api_design.md).
- Web Crypto (`docs/web_crypto_design.md`) provides digests and HMAC keys only: an RSA, ECDSA or AES key
  stops at `importKey` / `generateKey` with a `NotSupportedError` (Node imports them).
- WHATWG streams (`docs/web_streams_design.md`) are default streams only: `new ReadableStream({ type:
  "bytes" })` and BYOB readers are a TypeError (Node has them). `new CompressionStream("brotli")` is a
  TypeError (no brotli codec; gzip, deflate and deflate-raw run over the system's zlib loaded on first
  use, docs/web_compression_design.md).
- JSX (Session 358, `docs/jsx_react_ssr_design.md` section 8): under the automatic runtime a `key`
  attribute after a spread attribute (`<A {...p} key="k">`) is a compile-time reject (TypeScript
  calls the import source's `createElement` there); `react-jsxdev` builds the production runtime
  (`jsx` / `jsxs` of `jsx-runtime`, no source positions); `jsxImportSource` is resolved from each
  JSX file as TypeScript resolves the synthetic import. A typed `.toString()` / `.valueOf()` on a
  receiver that is not a string (a cast lied, a String wrapper) takes the receiver's own method.
- A dynamic `import()` of a module the program does not have rejects at run time with an Error (hono's
  `cloudflare:workers` probe, a specifier made at run time that names no module the importing module spells as a
  relative string, its type allows or its concatenations of those make); of a bundled module it is evaluated when asked, and a lazy module that cannot be
  linked rejects with its SyntaxError (`docs/dynamic_import_design.md`, `docs/module_linking_design.md`). An imported
  binding read before its module evaluated (an import cycle) is not a ReferenceError, through a namespace object neither. `new X()` of a constructor the environment declares but the runtime lacks
  (CustomEvent, WebSocket) is a ReferenceError where it is reached (Node without the
  global throws there too); `console.trace` as a value is the error writer (no stack).
- `Promise.prototype.finally` called on a thenable that is not a promise is a garnet TypeError (V8
  builds its thenFinally / catchFinally for any receiver); then and catch on other receivers follow V8
  (Session 358).
- Under the OS-thread workers (`TSAOT_THREADS=1`) `terminate()` reaches a worker at its event loop or in
  `Atomics.wait`, not in a synchronous loop that never returns; a growable SharedArrayBuffer's length is each
  isolate's; a cross-thread `Atomics.waitAsync` does not resolve; an unbounded `Atomics.wait` in a fork worker is a
  TypeError (nothing can notify it). Fixtures of the threads alone are in `tests/threads/`.
- `node:async_hooks` provides `AsyncLocalStorage` and `AsyncResource` (docs/async_context_design.md):
  `createHook`, `executionAsyncId` and the other tracing ids are not provided (an import of them is a
  compile-time error), and an EventEmitter's listeners run in the emitting caller's context.
- A program with no visible freezer (no `Object.freeze`, no `Object`/`Reflect`/`globalThis` as a value,
  no `freeze` read or spelled out) emits no frozen test on typed stores; `O[k](instance)` with `k`
  computed at run time and `O` obtained through `.constructor` is a TypeError at the freeze (V8 freezes,
  Session 362).
- `TSAOT_FROZEN_CLASSES=1` (the tsc-ts build asks for it; `docs/frozen_classes_design.md`, Session 373): a class
  the freeze analysis found no freeze of has no frozen test on its typed stores, and the runtime refuses to
  freeze an instance of it: `Object.freeze` and `publish` throw a TypeError that names the class, the end of an
  arena stops the program (V8 freezes). The analysis is a guess that this check makes safe, not a proof, which
  is why it is not the default: a valid program can meet the refusal (what an arena makes by a route the flow
  loses, a `publish` in a program with a generic class). The flow facts beside it (a function that freezes
  nothing, unfrozen parameters) cannot be checked at run time and are off, not sound as built
  (`tests/open_cases/freeze_elision/`): `TSAOT_FROZEN_ELIDE_V2=1` is for a measurement, and so is
  `TSAOT_INSTANCEOF_INTERVAL_ONLY=1` (`instanceof` by the class interval alone).
- `TSAOT_COMPACT_REFS=<list>|all` (the tsc-ts build asks for it with a list; `docs/compact_refs_design.md`, Session 376):
  a class field whose declared type holds heap objects and undefined only is stored in four bytes, and a store of
  another value into it (a cast, `any`, a computed key) is a TypeError that names the field where V8 stores the value.
  The heap of such a program lies at a fixed address, 32 GB at most, or the program stops at its start.
- A function's `prototype` replaced through `Object.defineProperty(F, "prototype", { value: inst })` is not what
  `new F()` links (`o instanceof Base` false where V8 says true; an assignment `F.prototype = inst` is honored, or
  stops loudly in a program of closed receivers).
- A class extending an expression, a built-in other than the Error kinds or a value, and a class whose
  methods or static initializers capture a function's locals, is a value made at run time
  (`docs/dynamic_classes_design.md`): nothing types its instances, they are read by key. `super()` inside an
  arrow function is a compile-time reject there.
- `Function.prototype.toString` answers `function name() { [native code] }` for every function (a compiled
  program keeps no source text): a library that reads a function's source sees no body. `err.stack` is the
  header and one `at <anonymous>` line, made when read. A WeakRef holds its target strongly and a
  FinalizationRegistry never calls back, as the specification allows.
- A recursion the C compiler makes a loop spins where V8 throws a RangeError, when it has an exit that is never taken
  (`if (n < 0) return 0; return f(n + 1) + 1;`); one with no exit keeps its calls and overflows (`docs/exceptions_design.md`).
  A sparse array past 2^29 elements stays sparse and a generic method over it (`indexOf`, `join`) is a RangeError
  where V8 walks its dictionary; its own keys, values and `console.log` come from the table. `new Float64Array(2 ** 33)` is a RangeError where V8 maps it lazily. V8's cycle error
  has the path in its message, garnet's is the first line; a cycle past 1024 levels is found up to 1024 levels late.
- A property name is interned for the life of the run: a program that makes unbounded distinct dynamic keys grows, and stops loudly at 1.9 G of them (64 M
  under the OS-thread workers, whose tables of names do not move).
  A dense integer-keyed plain object is a dictionary of those names (V8: elements), x35 of Node on a million keys.
- A dead-zone read of a class binding other than `new` and `instanceof` is undefined, and the static analysis sees through an import cycle only
  for an import that names the module's own `let` / `const` back (`docs/tdz_design.md`). `Number.prototype.valueOf` installed on a typed `Date` instance is not seen by `d.valueOf()` (a builtin receiver's method is static).
- A sibling class's instance behind a class type (a downcast that is wrong for a value, an override's narrower
  parameter, an array written through an alias typed with the parent), passed to a parameter typed with the class
  or called a method the class alone has, is read through the class's layout: a wrong value where the layouts
  differ (V8 reads by name), possibly a fault. Open since Session 373 (`tests/open_cases/typed_receivers/`;
  `TSAOT_PARAM_CLASS_HINTS=1` tests the parameters' classes, at +1.6 to +2.8% of tsc-ts's instructions); Kaz
  (2026-12-13): finding the routes is the soundness checker's work, a project of its own. Undefined and null
  behind a class type are not part of it: they throw as V8 does (`nullish_receivers`, about +1% of tsc-ts's
  cycles).
- A class whose constructor returns a value is a dynamic class, its subclasses too (`return new Proxy(this, h)`); a private element on a Proxy `this` is a TypeError at its read.
- A `for..in` over a Proxy does not skip a key deleted during the walk (its keys and descriptors are read at the start, V8 reads each
  descriptor at the visit). `Array.prototype.join.call(arrayLike)` through the array library has no cycle stack (a plain array has, Session 363).
- A typed receiver that is a Proxy (vue's reactive arrays and collections) takes its methods through
  the traps, but a typed `for..of` over one, and a cursor `for..of` over a Proxy of a Map or Set,
  walk a snapshot taken through the iteration protocol at loop entry (elements added during the
  loop are not visited; an array's or a Map's are). The array species lookup (`constructor`) is not
  modelled, and the generic read methods over a Proxy read each element behind a `has` (V8's `join`
  and `includes` do not): a get trap's sequence differs in those details, the values agree
  (Session 354 vue note).
