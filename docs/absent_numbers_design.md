# Numbers that are not there

TypeScript gives the type `number` to values that are undefined as the program runs, and says nothing: a key that a
`Record<string, number>` does not have, `xs[i]` past the end, `m.get(k)!`, a field declared `x!: number`, a parameter
that a call through `any` leaves out. garnet keeps a number typed local as a raw double (or an integer), where
undefined becomes NaN. For arithmetic that is right, undefined is NaN there. For everything that looks at the value
it was another value than V8's, silently: `console.log(d.missing)` printed NaN, `d.missing === undefined` was false.

`d["missing"]`, `d[k]` and `xs[i]` were right within the function that reads them: `maybe_undef_numeric_locals` starts at the
instructions that can give undefined, follows copies, and `needs_box_numeric_locals` boxes such a local where something
observes it. Session 381 makes that hold for the whole program.

## Where an unsure number comes from

- a read by name through an index signature (`d.zz`): the exporter marks the load's local (`markIndexSignatureRead`),
  where the receiver's type declares no such property;
- a field without a value (`ClassDef.unset_fields`): declared `x!: number`, or in a project that does not ask for a value, and
  not assigned on every way through the constructor (`unsetNumberFields`);
- a field that is read before it is assigned: by the constructor, by a method or an arrow function that it calls or makes, by a
  parent's constructor through a method that the class overrides (`readsOfThis` follows `this.m` over the class's parents and
  subclasses; where `this` itself goes out, `register(this)`, every field that has no value yet counts as read);
- a parameter that is not given;
- a value held boxed whose type says number: `m.get(k)!`, `xs.pop()!`, a type parameter's, an `any`'s.
  (Not what an operator gives, boxed or not: `sum = sum + r.length + r.indexOf("+")` leaves `sum` a double.)

## Where it goes

`mark_unsure_numbers` (emit_c.rs) sets `Local.nullable_numeric` on every local that such a value can reach:

- the result of a call whose function can hand one back, over the call graph; the result of a call of a value, of an
  `await` and of a `yield` (they come boxed as it is). A method found by its name has the results of the program's methods
  of that name, unless an object can carry a function of the name itself (the program stores or spells it) or a built-in
  object has a method of it;
- the loads of a module's variable that one is stored in, or that nothing is stored in;
- the parameter that a resolved call gives one to;
- the loads of a field, or of a captured variable, that one is stored in: the loads through the class that holds it, those
  through a type that names no class, and those of every class whose type the object can stand behind ("What stands behind a
  class type" below). What the object holds is below too;
- the parameters of a closure: a value is called with anything;
- the parameters of a method or a constructor, where a call by the method's name or a `new` of a class value gives it an
  unsure argument or too few, or where the method is read as a value. Not always, as for a closure: a constructor that
  stores its numbers is hot, and a boxed parameter costs it a write barrier per field;
- the loads of the property that a getter answers, where the object that has the getter can stand.

A method's call by its name enters the methods of what can stand behind the receiver's class, where the receiver has one.
`new Timeout(...)` of a class made at run time (docs/dynamic_classes_design.md) enters that class (`NewDynamic.dynamic_class`),
where a `new` of a value can enter every class that is a value; what such a class extends is given an array by its `super(...)`.
A prototype of a class made at run time that extends nothing is an object literal's equal: none of the program's classes has it
behind it. So is an array, a Map or another container of the library (`Local.builtin`): `list.length = n` and `bytes.set(a, i)`
say nothing of a class of the program that has a `length` or a `set`.

It runs before the scalar replacement, which takes a field's representation for the local that replaces it and copies the
marks into what it inlines. An unused closure is pruned first: every function declaration makes one.

## What stands behind a class type

TypeScript's types are structural: `const p: P = { x: d.zz }` is a P where P declares `x` alone, and so is an instance of an
unrelated class that has an `x`. The first versions took a store of undefined into one `id` for every `id` of the program,
which was right and boxed the hot fields of tsc-ts for a literal that no function of theirs ever sees.

The exporter already follows what flows into a class type (`scanStructuralFlows`, docs/closed_receivers_design.md): an object
literal, another class's instance, an interface's value, an `any`. Where nothing does, `ClassDef.closed_type`, the class's
instances and its subclasses' are all there is behind it. Where something does, another class's instance can be it if it has
every member the type asks for (`ClassDef.required_members`: those that are not optional, and "#" where one is private or
protected). A store through one class type marks the loads through every type that an object behind the first can stand
behind: `put(p: P)` stores undefined into a Q, and `q.x` reads it.

What a cast claims to be an instance and its own type does not say (`{} as C`, `JSON.parse(s) as C`, `load<C>(s)`) can lack a
member, so every number field of such a class is one without a value.

A field typed as an enum has a four-byte slot that refuses undefined with a TypeError, so a store into one marks nothing.

A function that is called directly and is a value too (`fib(38)`, `[10, 20].map(fib)`) would lose its raw parameters. Where they
would be boxed it gets a clone for the value (`split_value_entries`), and its direct calls stay as they are.

## What ends it

`+x`, and the old value of `x++`, are ToNumber: a copy into a `Local.converted` ends the mark.

A value that the program asked is what the answer says: `const hit = m.get(k); if (hit !== undefined) f(hit)` hands f a number.
The exporter copies such a read into a local of its own (`Local.narrowed`), which is no source, where TypeScript's flow analysis has
a number for the identifier, its declaration has more, and nothing in the file writes the variable again. A variable that is
written again stays unsure, since the analysis does not follow a write by a closure that is called between the question and the
read; so does a property. A parameter with a default (`k = 0`) is a number where the default is one whatever the types say
(`isCertainNumber`; `n = d.missing` is not). What `a ?? b` and `a || b` keep of `a` is a number too.

## Who looks

A mark costs where something looks at the value, and the first versions took every call for a look: `f(d.zz)` boxed the argument
though f only counts with it. `settle_unobserved_numbers` goes the way back. It starts at the uses that tell undefined from
NaN (`observed_numeric_locals`: a comparison with a number that can be undefined too, a store, a string, a call that is not
resolved) and follows a parameter to the arguments of the calls that enter the function, and a result to the callers' locals. An
argument that the other side only counts with is copied into a local that is a number (`Local.converted`), and so is a result
that every caller only counts with, where nothing but resolved calls enters the function; both stay raw. A field is always
looked at: something can read an object by its keys.

`a === b` of two such numbers asks for two numbers first and compares their doubles (`ts_number_eq`); a string's content is out of
line. Where both were read from fields and nothing else looks at them they are not boxed at all: they stay the slots' doubles
(`coded_numeric_locals`), and the comparison is the doubles', with a look at the bits only where one is a NaN (`ts_slot_eq`).

## The field that can hold one

The first version made such a field a boxed one. tsc-ts has 298 of them among its 823 number fields (`pos`, `end`, `flags`,
`id`: their values come out of maps and of parameters that are not always given), and it took 19% more instructions and
10% more memory: every store ran the write barrier, and every one of the slots was traced.

The slot stays eight bytes that hold a double, of a kind of its own (`FieldKind::Number`, `TS_FIELD_NUMBER`). A number's
word is its double's bits xor a constant, so the double whose word is undefined's is a NaN: undefined is stored as that NaN, and
no other than it has those bits as long as every NaN that arithmetic makes is stored as the canonical one (`ts_settled`). So

- a store of a boxed value puts its double in as it is (`ts_to_num`), a store of a computed one settles it;
- a load that nothing observes reads the double, NaN where the value is undefined, as ToNumber says;
- an observed load is `ts_slot_value`: a number, or the immediate (undefined, null, a boolean, a short string) whose word it is.
  A reference's word is never handed back from it, so the slot needs no barrier and the collector passes it over.

A field of a class whose own stores are all numbers, but whose name another class's instance or a literal holds undefined
by, has the same slot (`STRAY_NUMBER`), except where every store of it is an integer: that slot stays an integer's
(`docs/int32_fields_design.md`), and a store of undefined into it through the other type is a TypeError there, as before.

## What an observer costs

A marked local that only arithmetic reads stays raw. One that is observed is boxed, which is one xor for a number
(docs/unmasked_pointers_design.md) and the write barrier's test where it is stored. None of the kernels that the KPIs time
changes; 16 of the 102 programs in `benchmarks/` do, by a dozen lines.

## What an `any` gives: a string, null, a boolean behind the type number

`const n: number = row.count` with `row: any` can be `"5"`, and `n + 1` is then "51". The mark has a level (Session 382): 0 a number, 1
(`ABSENT`) a number or undefined, 2 (`ANYTHING`) whatever an `any` can hold. A level goes where a mark goes, with these sources:

- a local of type `any` or `unknown` (`Local.loose` 2, by the exporter) copied, passed, stored or returned into a number's place;
- a store into a property by a key that the program does not spell (`o[k] = v`, `Object.assign`, `Reflect.set`) through an `any` or an
  object of any class (`Local.loose` 1): every number field the receiver's type can have, all of them where it has none;
- a read of a method by such a key (`o[k]`): its parameters are a closure's, given anything or nothing;
- a generic class's value where another instance of the class can stand (`Box<string>` behind `Box<number>` by way of an `any`);
- the elements of arrays, Maps and dictionaries of numbers, and the number properties of literals: what is in them nobody sees, so
  the exporter says for the program whether one can hold something else (`looseContents`, the next section).

A local of level 2 is no number to the code generator: it becomes a local of type `any` before the scalar replacement, and its
operators are the dynamic ones. What an operator makes of it is known again (`x - 1` is a number or a BigInt, `x + 1` is not
known), so a mark ends where the program counts with the value.

A sum of a loop over such values would be a boxed value at every step. It is held as a double beside the value
(`number_first_sums`): every word that is no number reads as a NaN and a NaN goes through the additions, so one test at the end of
`t + (x + y)` says that all three were numbers. Only where it fails are the additions made one by one, in V8's order.
(`property_pic_kernel`: 4% fewer instructions than when the types' word was taken.)

garnet's own library (`libraryModules`, `libraryInitLocals`) is no source of unknown keys: `proto[name] = f` is how it is written.

### How something else gets into an array of numbers

An element is one boxed word, and a read takes its type's word for what it is. Testing every element costs (`benchmarks`: an array's sum is
all reads), so the exporter asks once for the whole program whether an element typed number can be something else at all, and
names the properties of which the same is true (`unsureProperties`, by name). There are two halves of it, and the answer is yes where both are there:

- **who sees the numbers as more than numbers**: an assignment, an argument, a result, a cast from a type with numbers in it to one that has an
  `any`, a union or nothing known in that place. The two types are walked side by side (`relate`), through objects, unions, the
  parameters and results of functions, a method's `this`; a place by a property's name is noted by that name. What a library function only
  looks at is no such view (`LOOKS_ONLY`, `libraryArgument`: `console.log(xs)`); what it keeps or hands to the program's own function
  is (`box.push(m)`, `f.call(m)`, `Reflect.apply`).
- **who writes what is no number**: a store, an insert, a pattern, a `for (m.q of values)`, a `+=`, by a type that is wider, or by a key the
  program does not spell.

Some ways need one half only, for the value and its place come together: a cast of a value made elsewhere (`JSON.parse(text) as number[]`), an
`any` that comes to stand for a type with numbers inside, `Object.assign`, `defineProperty` and `Reflect.set` on an object that has numbers
deeper inside (`replaced`, `spoils`), a method of a tuple that moves one place's value to another's (`reverse`).

With the answer yes an element is of level 2 wherever it is read: `[i]`, `.at`, `.pop`, `find`, `reduce`, `get`, a `for..of`, a pattern, an
`await`. In a large program it is tested where a number takes it, and the test follows a copy (`const v = m.get(k); if (v === undefined)
return; v + 1`: the copy was not tested, and was NaN).

### The other types

A string, a boolean, an object and an array behind an untrue type are kept as they are (one word each, whatever it is), so only what
the compiler does with them by their type can go wrong. Session 382 went through it:

- **`if (b)` with `b: boolean`** compared the word with `true`, and a 1, an object or `"false"` was not. The comparisons by the type
  (`ts_truthy_ref`, `_str`, `_bool`) hold for a word of that type only; any other goes to the general test (`ts_truthy_other`).
- **A string's method on something else** answered the receiver (`slice`, `trim`, `repeat`), an empty string (`charAt`) or made it a
  string first (`indexOf`, `replace`), where V8 takes the value's own method or has none to call. So does garnet now
  (`str_method_of_other`): `[1, 2].slice(1)` behind the type string is the array's slice. Its `length` and a `for..of` are a TypeError.
- **`a.length` with an `a` that is no array** was 0: a TypeError now. So is a number that one of the library's objects has (`size`,
  `byteLength`, a typed array's or a function's `length`) where it is read as a double and is none (`ts_builtin_double`).
- **A Date out of `JSON.parse` is a string**, and `created.getTime()` was NaN: the method is not a function, as in V8
  (`cast.dateTime`). `n.toFixed(2)` on a string typed number is the same.
- **`const [x, y] = a`** reads by index where the type is an array's. Of a value that is none V8 says that it is not iterable, garnet
  gives undefined: open.
- **`a + +b`** was compiled as `a - b` where a sum could be a string: the constant 1 of `x++` and what `+b` gives carried the same mark.

### Large programs

In tsc-ts one `any` that is stored by an unknown key reached all 823 number fields, and the numbers of 10,271 locals became values:
+36% instructions. A program of more than 2,000 functions (`checked_numbers`; `TSAOT_CHECKED_NUMBERS=1` and `=0` choose) is compiled
another way: level 2 is followed inside one function only, and what would carry it further is tested. An argument, a store into a
class's number field and into an array of numbers, a call's result, an element, a captured variable: a value there that is neither a
number nor undefined is a TypeError that says what it is and where ("an argument of 'f' is typed number, and an 'any' gives it a
string"). It is loud where a small program does as V8 does. `tests/checked_numbers_gate.sh` compiles the small programs so.

`TSAOT_UNSURE_NUMBERS=0` takes the types' word, `TSAOT_UNSURE_NUMBERS_LOADS=class` marks the loads of the class alone,
`TSAOT_UNSURE_NUMBERS_DEMAND=0` takes every call for a look,
`TSAOT_VALUE_ENTRIES=0` makes no clones: for measurements. `TSAOT_UNSURE_NUMBERS_LOG=1` prints the counts and, for each
field, the first store that can give it such a value. Fixtures: `tests/conformance/exhaustive/numbers/{absent,lie}_*.ts`; random
programs: `scripts/fuzz/run.sh absent` and `scripts/fuzz/run.sh lies`.

## Checking it

`scripts/fuzz/nan_table.py` lays out every kind of number that is none, every place it goes through and every way it is looked at, a
program each row, against Node. It passed while 46 of the 81 ways by which something gets into an array were not known: what the exporter asks is a
fact of the whole program, and every one of the table's programs had several ways in it, one of which was known. So
`scripts/fuzz/nan_routes.py` writes one program for one way (628 of them: 23 places, each with the ways that lead there) and reads the place in 18
ways before and after. **Two things can make such a table blind**, and both did:

- the table itself switches the fact on. Readers that were handed on as function values, or gave `unknown`, made every element an
  unsure one. They are called by name and give strings.
- something else holds the value. `TSAOT_LOOSE_CONTENTS=0` takes the answer no for every program, and with it most of the table has to be
  wrong (`--blind`: 57%). What is right all the same is held by the analyzer: a store by the property's name through an `any`, a variable that a function
  shares.

`scripts/gate.sh nan` runs the table and the routes as a small and as a large program, and the routes blind.
