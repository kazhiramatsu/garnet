# JSON

`JSON.stringify`, `JSON.parse` and its reviver in the runtime, and the table of property names that they and `Object.keys`
read. (`JSON.parse<T>` of `garnet:json`, which checks a text against a type, is `docs/typed_json_design.md`.)

## Property names

A property is stored under a number, the id of its name. The compiler numbers the names that a program spells
(`FIELD_NAMES` in the generated C); `ts_init_fields` puts them into the runtime's table at the start. `ts_field_name(id)`
gives the name back, `ts_intern_field(name, len)` the number: a name that the program does not spell, first met in a text,
gets the next one. So `JSON.parse(s).foo` finds what the text calls `foo`. Names are WTF-8: a name can hold a surrogate
alone. `field_is_hidden` marks the runtime's own slots (`__value`, `__date_ms`, `__coro`, ...), which no walk over a
program's properties shows.

## Writing (`runtime/json_write.c`)

A text goes into one buffer (`json_out`), a byte a character as long as every character is below U+0100, and 16-bit units
from the first that is not. Small texts stay in a buffer of the C stack, and the last text's buffer is kept for the next.
Texts are copied eight or sixteen characters at a time up to one that needs an escape (`json_quote_bytes`,
`json_quote_units`).

**Plans.** What an object writes is known from its shape or its class: which properties, in which order (integer keys
first), where each value stands, and the text `,"name":` with its quotes and escapes. `json_plan_of` makes that once for
each shape or class (`json_plan`, at most 64 properties, at most 1 MB in all) and keeps it. Dictionaries and larger
objects are walked property by property.

**The program's code.** A getter, a `toJSON`, a replacer or a Proxy's trap can change anything, while the specification
fixes an object's keys when the object is opened. So before any code of the program runs, every object that is open keeps
the keys it has left (`json_before_program`, `json_settle_frame`), and goes on by name. A text in which no such code runs
pays nothing for that. Which prototypes give their objects no `toJSON` is remembered until code of the program runs, for
`Object.prototype` and `Array.prototype` from one text to the next, as long as their shapes and the epoch of the prototypes
stay (`json_known_prototypes`). A program that nowhere has the name `toJSON` is not asked at all (`g_tojson_named`).

**Throws.** What a text holds outside the collector's heap hangs on `g_json_out`; a handler record remembers the innermost
text that was open when it was pushed, and a throw frees the ones inside (`json_abandon`).

Cycles are found against the path of open objects, every level down to 1024 and every 1024th below; past two million
levels V8's RangeError is thrown.

Numbers: `dtoa_shortest` (Schubfach) for the digits, `ts_digits8` for eight of them at once.

## Reading (`runtime/json_read.c`, `json_read_text.h`)

The text is read as it is stored: the same parser is compiled for bytes and for 16-bit units. (Until Session 382 every text
was copied to UTF-8 first, and each string decoded from it again.) No code of the program runs while a text is read.

- **Arrays and objects are made when they are complete.** Their values wait on a stack that the collector marks
  (`g_json_vals`), and then an array is allocated at its length, an object in its shape with room for what it has. An array
  past 4,096 elements is made then and grows, because every collection marks the stack; an object past 32 keys likewise,
  because a key given twice is looked for among the ones before it.
- **The next object is like the last one.** For each property (64 slots by the name's id) the shape of the last object
  found under it is kept. As long as an object's keys come in that order, a key costs one comparison of its text with the
  name expected: nothing is hashed or interned. `__proto__` is a key like any other.
- **Numbers.** Up to 19 digits are collected, eight at a time. `m * 10^e` is exact in a double's arithmetic for a small
  `m` and `e`; otherwise `json_decimal` multiplies by the power that `dtoa_shortest` uses, in 128 bits, and gives up when
  the product lies next to a tie between two doubles, or the number has more digits or is subnormal. `strtod` answers then.
- **Errors.** The parser only says that a text is none. `json_parse_failed` reads it again and words V8's message with the
  position.

## The reviver (`runtime/json_revive.c`)

The text is parsed as above, and a second walk over the text, beside the value, notes what the reviver's third argument
says: for each value where its source text stands. The notes are numbers in one array, four words each, in the order of the
text, so that a walk over unchanged objects reads them from front to back. A note serves while the holder still has what
the text said there; for keys that no longer come in the order of the text an index is made. In a text that gives a name
twice in one object (the parser says so) the names are read, and the last note of a name counts.

A new value is stored directly when the holder is an array with that element, or a plain object with that property open
to everything; otherwise `CreateDataProperty` is carried out with a descriptor, its failure ignored.

## The tree (`runtime/json_core.c`)

A `JSON.parse` whose result never leaves the function, and is read by properties and indexes that the compiler sees, is
read into a tree of C structs and no objects are made. Every read of the tree must give what the objects would, also for a
property that is not there, `length` of an object, a `toJSON` given to `Object.prototype`, an element past the end:
`json/tree_reads.ts` and `json/tree_of_large_objects.ts` hold the cases that were wrong until Session 382. Where the
program does anything else with the value, the objects are made from the tree.

## Checks and numbers

`json/texts_written_random.ts` and `json/texts_read_random.ts` compare values and texts made at random with V8, broken texts
with their messages and a reviver that changes what it is given included; `json/numbers_read.ts` compares 200,000 numbers
bit by bit, the exact decimals between two doubles among them.

Times in ms (the best of several runs of one program; macOS, arm64; Node 25), before and after Session 382:

| | before | now | Node |
| --- | --- | --- | --- |
| write: records / 20,000 small objects / instances | 1.6 / 10.6 / 6.5 | 0.4 / 3.0 / 2.0 | 0.4 / 2.7 / 2.0 |
| write: integers / doubles / texts / Japanese texts | 0.9 / 3.7 / 0.8 / 3.8 | 0.3 / 1.0 / 0.3 / 0.4 | 0.5 / 0.9 / 0.3 / 0.9 |
| write: indented / with `toJSON` / with a replacer | 1.9 / 2.7 / 1.9 | 0.7 / 1.5 / 1.3 | 1.0 / 2.5 / 1.7 |
| read: records / 20,000 small objects | 1.1 / 6.3 | 0.5 / 2.9 | 1.3 / 10.5 |
| read: integers / doubles / texts / Japanese texts | 0.8 / 2.3 / 0.9 / 3.1 | 0.5 / 1.3 / 0.5 / 0.4 | 0.5 / 1.3 / 0.8 / 0.8 |
| read: with a reviver | 16.9 | 2.5 | 8.2 |

Writing doubles costs about a fifth more cycles than in Node; nothing else here is behind it by more than a twentieth.
