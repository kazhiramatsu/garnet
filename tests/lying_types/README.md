# Programs whose types lie

Each program type-checks, and holds a value its type does not have: an element past an array's end, a key a record
does not have, a parameter without its argument, a value out of `any`. V8 reads the value. A compiler that believes the
type can answer another value and say nothing.

`scripts/kpi.sh base` counts how many of them (with `tests/conformance/exhaustive/classes/sibling_*.ts`, where a sibling's object
stands behind a class type, and `tests/open_cases/shadowed_methods`) end in

- V8's output,
- a loud refusal (a compile-time error, a TypeError V8 does not throw),
- **another value, silently**. This number is a KPI (`docs/kpi.md`): it may fall and may not rise.
