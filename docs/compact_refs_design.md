# Class fields that hold a reference in four bytes

Status: **built, asked for with `TSAOT_COMPACT_REFS`** (Session 376, 2026-12-22). The tsc-ts build asks for it with
the list `benchmarks/tsc_ts_native/upstream/compact_refs.txt`; the default compiles without it.

A class instance is an 8-byte header and its fields. In a program that builds a large graph (a compiler: nodes,
symbols, types, links) almost every field is a reference, eight bytes each, and nothing is collected before the end:
the instances are the peak. Of the 129 MB of class instances tsc-ts made on the TypeScript 6.0.3 compiler project,
88 MB would do if a reference took four bytes.

## Which fields

A field may be compact when its **declared type admits heap objects and undefined only** (`exporter.ts`
`compactFieldIds`, `holdsOnlyHeapObjects`): each member of the type is undefined, an array, a tuple, or an object type
that asks for members no primitive and no function has all of. (An optional member asks for nothing, and every value has
the members of `Object`: `{ length: number; label?: string }` holds a string, `{ constructor: Function }` a number.) A
string, a function, null, a number, `any`, a type parameter, `{}` in the type leaves the field whole, and so do a generic
class with specializations and a program compiled without its types (`TSAOT_UNTYPED=1`).

`ClassDef::compact_fields` carries them, `compact_objects` those that hold an object at every read as far as the types
say: the type leaves undefined out, and no assignment gives the field an element read, whose type says nothing of the end
of the array (`this.token = this.tokens[++this.at]`, `mayBeMissing`).

`TSAOT_COMPACT_REFS` says which of the eligible fields are made compact (`analyzer/src/compact_refs.rs`):

- unset or `0`: none, and the generated program is the one it was;
- `all`: every one;
- a path: a list, one entry a line, `Class`, `Class.field`, or with a leading `-` an exception. What follows the
  entry on its line is a comment, and so is a line that begins with `#`. A class's entry is about the fields it
  declares: a parent has its own. An entry the program does not have is said on stderr.

## The representation

`ts_cref` (`ts_rt.h`, beside `ts_obj_ptr`): the cell's distance from the cage's base in units of eight bytes, 0 for
undefined. It is a struct of its own, so that a load or a store that does not convert is an error of the C compiler.

- **The base is a constant of the program**, `TS_CAGE_BASE` (`1 << 46`): a decode is a shift and an or, and reads no
  memory. A program with compact fields calls `ts_use_compact_fields()` first in `main`, and its cage is reserved at
  that address (32 GB, down to 2 GB when the address space is limited) or the program stops and says so. A program
  without them reserves its cage where the system puts it, as before.
- **The first GB of the cage is not used**, so that neither 0 nor a small integer is a cell's code: the conservative
  scan reads both halves of every stack word as codes.
- **Undefined is 0.** A fresh cell is zeroed, so a field is undefined without a store, and a test of the value is a
  test of the code. (With undefined as the base's own address a decode would be the same two instructions without a
  select, and every object test of the program one instruction longer.)

A load of a field that may be undefined is `code ? BASE | code << 3 : undefined`. The C compiler folds a comparison of
that value with undefined into a test of the code; it does not fold the object test (`word >> 48 == 0`) of a value with
more than one use. So a local every definition of which is an object or undefined, one of them such a load, is declared
`ts_refv` (another 64-bit integer type), and for it `ts_is_obj` is the comparison with undefined
(`emit_c.rs` `compact_value_locals`, the `_Generic` at the end of `ts_rt.h`).

A field whose type leaves undefined out, and that every instance stores before anything can read it
(`first_stored_fields`), is `FieldKind::CompactObject`: its load has no select, and the reads after it have no object
test. It is the array fields' argument (`docs/receiver_proofs_design.md`), held at the stores as below.

## What holds it

**The declared type is the program's claim, and every store checks it.** A generated store encodes with
`ts_cref_of_k` (or `_object_k`): the distance from the base must be below 32 GB, which no other kind of value and no
object outside the heap satisfies, else the value must be undefined, else a TypeError names the field. A store by a
computed key, `Object.assign`, `Reflect.set` goes through `struct_field_set`, which encodes with the same function and
keeps the field's fact; for a field that holds an object at every read no fact lets undefined through, whatever the
stores prove of the array it holds (`field_fact_level`: it did, and the next read made an address of code 0). So what V8
stores and garnet cannot is loud: `tests/compact_refs_gate.sh`.

A valid program can meet the refusal, which is why it is asked for: a value that reached the field through `any`, null
from outside the types (`JSON.parse`), a function or a class with the members of an interface by its own properties, an
element past the end of an array that a call brought to a field whose type leaves undefined out.

An object on the C stack (an allocation the escape analysis proved local) is never a value of a field: a site stored
into any container is a heap site.

## The collector, publishing, the scan of the stack

- A class's registry entry has its compact fields' offsets behind its boxed ones (`ts_class_reg.ncrefs`): the mark and
  the publish walk decode them. The write barrier takes the value, not the code.
- The conservative scan of a program with compact fields also tries each word's two halves as codes, and a word below
  32 GB as a shifted code: the C compiler may keep a field's code across a call and decode it after.
- Shared workers' regions are blocks of the cage at the same address in each process, and isolates share one cage: a
  code means the same cell everywhere.

## What it costs, what it gives, and which fields to leave whole

Per execution, measured on tsc-ts: a load that may be undefined costs about two instructions more, a load of an
object about one, a store about three. Making every eligible field compact cost 6.7% of the instructions; the 152
classes with a thousand instances or more, 2.9%; with `ts_refv` and the object fields, 1.6%; with the fields of the
next paragraph whole, 1.1%, and 0.9% fewer cycles than before, since there are fewer cache lines and pages.

The size class rounds a cell up to eight bytes (and 24 mod 32 to a whole line), so a compact field often saves nothing
in a class whose other fields leave a gap. `scripts/compact_refs.py` weighs each field's executions (a coverage build)
against the bytes it takes over the instances of two heap snapshots, and names the fields to leave whole: they are the
exceptions at the end of tsc-ts's list, and give 40% of the cost back for 2% of the bytes.

tsc-ts, one thread, `--noEmit`, plain build (peak footprint of the process, MB):

| project | 8-byte references | with the list |
|---|---|---|
| TypeScript 6.0.3 compiler | 255 | 224 |
| Effect | 694 | 613 |

## How it is tested

- `tests/compact_refs_gate.sh` (`gate.sh unit`): the refusals and their messages, the default without such a field, a
  list, and a graph that only compact fields keep, a collection at every allocation.
- The hosted suites `conf-compact` and `gc-compact`: the conformance suite and the GC stress with `all`. A fixture that
  stores what a field's declared type leaves out says so in a line `// conf: whole fields` and keeps its fields whole.
- The proof-check build (`TSAOT_PROOF_CHECK=1`) aborts when a field proven to hold an object is read before its store.
- tsc-ts: its output against the build with whole fields, five projects at one thread, four checkers and `--fast`.

## Not done

- A field that may also hold a string, a function or null: strings are cells of the cage too, but a short string is an
  immediate, and the kind would have to be read from the cell.
- Array elements, a map's keys and values.
- 39-bit address spaces and ThreadSanitizer builds have no such address: the program stops at its first allocation.
