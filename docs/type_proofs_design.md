# Class types that are proved, and the test everywhere else

A parameter typed with a class and the receiver of a resolved call are read through the class's layout without a
test (`docs/receiver_proofs_design.md`, "The ground under a class type"). A sibling's instance can stand there
without a cast: the read is a wrong value, a store can land in the next cell. Since Session 382 every such
place is tested unless it is proved (`docs/receiver_proofs_design.md`, "A sibling behind the type"), and the other object is read by name. This
is the other half: no test where touchstone has proved the type.

[touchstone](https://github.com/kazhiramatsu/touchstone) follows the values of a program from where they are made
to every place, has the result checked by a kernel whose rules are proved in Lean, and says of each place with a type
whether something else can stand there. A type that names a class is asked for by that class: an object with the
same fields is none.

```bash
node touchstone/src/cli.ts check --json entry.ts > proofs.json
TSAOT_TYPE_PROOFS=proofs.json node exporter/exporter.js --strict entry.ts entry.json labels.json
```

## What the exporter does with it (`exporter/type_proofs.ts`)

| the place | the goal it needs | where that is not proved |
|---|---|---|
| a parameter typed with a class, a captured variable that is a function's leading parameter | `parameter` / `variable` at its declaration | no `paramClasses` entry: each access takes its own hint and the hint's test, as without proofs |
| the receiver of a method call | `receiver` `.m()` | `recvStable: false`: the method is found by name |
| the receiver of a getter or a setter | `receiver` `.x`, `.x =` | the property is read or stored by name (another class may have a field there, or nothing) |
| the receiver of a private name | one of `.#x`, `.#x =`, `.#x()` | the brand is tested |
| `this` as a receiver | `this` of the method, or of the class for its initializers | the same |

The IR then says `classTypesProved`, and the analyzer takes the classes that it names for what they are. Without the variable every such
place is tested. "proved" counts, and so does "unreached": nothing comes there. "in part",
"open" and a place that the answer does not name are tested. garnet's own library is believed as before.

An answer is about the program that it was made for. It is refused, and the compile stops, when a file's digest is not
that of the file on the disk; when it takes something for granted (`--library`, `--tested-casts`, `--first`); when there
is no answer ("cannot tell"); and in another format. A file that the exporter rewrites before TypeScript reads it
(`using`, a reassigned function) has its places moved: nothing is believed in it.

## Checked

`tests/type_proofs_gate.sh`: 14 programs in which a sibling stands behind a class type, among them those of
`tests/conformance/exhaustive/classes/sibling_*.ts`, print what V8 prints; five answers that are
about something else are refused. `scripts/type_proofs_answers.sh TOUCHSTONE` makes the answers again.

## Left

- What it costs or gives on tsc-ts is not measured. touchstone's answer for it has 200,000 places.
- An own method borrowed with a foreign `this` (`A.prototype.show.call(b)`) in a program of closed receivers still stops
  with garnet's message. The open goal of the method's `this` could open the program's receivers.
- The other types that garnet believes: a `number` parameter that an `any` reaches, a `number` field read before its
  first store, `as number`. touchstone has those goals too (`asks: "number"`), and a boxed slot is the fallback.
- A proved place could go without the test that is made today: a field's receiver that is no parameter.
- The answer is about TypeScript as touchstone reads it. That its reading and the exporter's are the same is
  held by the tests of both against V8, and proved by neither.
