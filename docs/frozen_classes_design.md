# The classes that are never frozen (Session 373)

A typed store to a class instance tests the receiver's frozen bit when the program can freeze an instance
at all (`frozen_tests_on`: main's rule, a visible freezer). The s373-perf branch added whole-program freeze
facts that take the test away (`analyzer/src/soundness/freeze.rs`, the callable flow in `emit_c.rs`). Its
review found 33 programs in which a frozen object's store went through: the flow follows what the program
spells out and misses a freeze by every route it has no rule for (a builtin's result, a hook's `this`, a
value behind `any`, `tests/open_cases/freeze_elision/`). The facts went off; that cost tsc-ts +0.63% of one
thread's instructions and +1.5% of its cycles on the compiler project.

This is what came back: the one fact the runtime can hold the program to, **for a program that asks for it**
(`TSAOT_FROZEN_CLASSES=1`; the tsc-ts build does, `scripts/build_tsc_ts_native.sh`). Without the knob every
typed store keeps its test, as on main.

## The fact

`never_frozen_classes`: no instance of the class is ever frozen. A typed store whose receiver's class is in
the set (its subtree for a guarded receiver, its hierarchy for an untested one: `build_freeze_facts`) has no
frozen test (`nf_class_elide` in the store's emission). On tsc-ts it is 681 of 1,012 classes, and the frozen
tests in the generated C go from 11,735 to 4,278 (the flow facts took them to 2,135).

The other facts of that analysis stay off (`TSAOT_FROZEN_ELIDE_V2=1`): a function that freezes nothing, an
unfrozen parameter, `this` and result. They are facts about a moment of the run, and nothing at run time can
check them for the price of the test they replace.

## Sound or loud

A class fact that is wrong must not be silent. The generated program registers the set
(`CLASS_NEVER_FROZEN_TAB`, by class index word; `ts_register_never_frozen_classes`), and whatever sets the
frozen bit refuses an instance of one where it stands (`ts_never_frozen_cell`; a relinked instance keeps
its allocation class's word, a prototype object's mark is past the table):

| freezer | refusal |
|---|---|
| `Object.freeze(x)` | a TypeError: `Cannot freeze an instance of class C, which the program was compiled never to freeze (...)`; `x` stays as it was |
| `publish(graph)` (garnet:shared) | a TypeError: `Cannot publish an instance of class C, ...`; the walk is undone as for an unpublishable kind |
| the end of an arena in a shared worker | the program stops (`garnet: internal error: an arena made an instance of class C, ...`): no exception can leave an arena half stamped |

So what the flow gets wrong is a program that stops and names the class and the knob, where it was a store
into a frozen object. The fact is a guess the runtime checks, and the check is what makes it safe.

## Keeping the refusal away from valid programs

The refusal is a deviation (V8 freezes). Two rules keep it from what programs do, whatever the flow found:

1. **The type of a freeze's argument.** The exporter records, for every direct `Object.freeze(arg)`, the
   classes `arg`'s static type admits (`freezeArgs` in the program; `noteFreezeArg`): each class whose
   instance type is assignable to it, every class for `any`, `unknown`, an unbound type parameter. For
   garnet:shared's `publish(graph)` it is the classes of everything the type reaches through fields,
   elements and type arguments (`noteFreezeGraph`), when that walk closes on types that say what they hold:
   a graph whose type has a function in it (an environment is in no type), `any`, or more than the walk's
   bound is left to the flow, since a compiler that publishes its whole program would name every class and
   have no fact left (tsc-ts: `publish(program)`). The analyzer takes the recorded classes, with their
   generic families, out of the set (`shallow_freeze_classes`). The type system follows a value where the flow does not: through
   `Object.seal`, into a hook's `this`, out of another class's field. All 33 programs of the review print
   what V8 prints with the fact on.
2. **A freezer reached without a typed call.** `Object` or `Reflect` as a value, `globalThis` used for
   anything but a named read or write of something else, the name `freeze` read, called on an untyped
   receiver or spelled as a string: the program has no class fact (`indirect_freezer_route`;
   `TSAOT_FROZEN_CLASSES_LOG=1` says which function).

What is left to refuse: a cast that is wrong for a value (`Object.freeze(a as unknown as B)`), a key computed
at run time on a value that happens to hold `Object`, and for `publish` and the arena, whatever the flow
misses that the argument's type does not name. `tests/frozen_classes_gate.sh` holds the refusal, the default
and the untyped route.

## Why it is not the default

A reviewer that had not written the change looked for a silent store and found none (every setter of the
frozen bit is behind the test; the class word a relinked instance, a compact cell, a specialization carries is
the one the table is indexed by). It found valid programs that stop:

- **The arena has no second rule.** No argument's type names what a shared worker's arena makes, so every
  allocation the flow misses inside one stops the program: an `Options` made by a default parameter (the flow
  read a proven class as "not undefined" and pruned `if (p === undefined) p = new C()`; fixed), a table filled
  on first use, an object made in a `toString` or a `valueOf` the runtime runs, `new kinds[k]()`.
- **The type rule under-approximated** where the checker relates no class to the type: inside a generic
  function or class, against a string index signature (`deepFreeze` over `v is Record<string, unknown>`),
  against a class made at run time (its instance carries a base's class word). Each is every class now
  (`noteFreezeArg`, `noteFreezeType`), and an argument's declared type is read beside its narrowed one.
- **`publish` with a generic class in the program**: a generic class is admitted against any object type that
  names no class, its declared type has its unbound parameter, the walk does not close and the flow decides,
  which loses what enters a `Set` or a `Map` through its constructor. Open.
- In the threads build a publish refused a cell it would only keep (fixed), and with `TSAOT_CLASS_INDEX=0`
  the stores lost their test with no table to refuse by (fixed: no class index, no fact).

So the flow's guess is good for a program whose runs say so, and not for every program. One more thing the
review turned up says how much of a guess it is: the audit read constructors' function ids as class ids, so a
`new K()` of a class value allocated nothing it saw. Read right (`TSAOT_FROZEN_DYNAMIC_NEW=1`), 646 of tsc-ts's
681 never-frozen classes go (the parser's `new` through a node table is taken to make every class whose value
is held anywhere). Without that knob the guess stays the one tsc-ts was measured with.

## What it costs and gives

tsc-ts, compiler project, one thread, plain builds, against the branch's tip (which had every flow fact):
instructions +1.11%, cycles +0.56% (7 rounds; +1.82% and +1.4% without the fact). Of the instructions, +0.2%
is the frozen tests the class fact does not cover and +0.95% is `instanceof` (below). The five projects print
the same in the four checking modes (fixed, queue, one thread, four checkers), and no refusal fires: the parse
threads' arenas and the publishes meet no instance of a class in the set.

A refusal's own cost: one byte load per cell at the end of an arena and in a publish walk, nothing on a store.

## `instanceof`, the rest of the increase

The branch answered `x instanceof C` by C's class interval alone, which is wrong for what stands behind C's
prototype with a class word outside the interval (a relinked instance, a prototype object, an object given
the prototype by other means). The test is main's again in another order: the interval first (one compare for
an instance of the class), then, outside it, whether the word is a plain index (no) or one to walk. A test
that fails costs two instructions more than the interval alone, and tsc-ts has 3,682 such tests that mostly
fail: +0.95% of its instructions, no cycles that an A/B can see.

The proofs built on the true side (an access after `if (x instanceof C)` without its receiver test) were
measured with a walk that refuses a yes for a non-instance: 5,000 guards fewer in the C, -0.04% of the
instructions. Not kept.

Taking the second compare away needs "nothing but an instance stands behind a class prototype" as a fact
the runtime holds the program to, the way it holds this one: a relinked instance can answer through the
interval with its flag masked (`((cls - lo) & 0x7FFFFFFF) < span` on the yes side only), but a prototype
object and an object linked to a class prototype by hand must be stopped where they are made or handed out
(`fn_prototype_assigned` does it for a function's `prototype` over a class with fields; `Reflect.construct`
with another `newTarget`, a class without fields, and a prototype object read by a computed key are not
covered). That is a slice of its own.
