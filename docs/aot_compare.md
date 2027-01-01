# tsc-ts, compiled by garnet and by others

tsc-ts is TypeScript's own compiler, version 7, written in TypeScript: 253 modules, 245,000 lines, and garnet's benchmark of a real program
(`docs/tsc_ts_native_design.md`). Here the same sources are compiled by the other compilers that make an executable of TypeScript, and
the executables do the same work: check the compiler project of TypeScript 6.0.3 on one thread.

| who | version | how |
|---|---|---|
| garnet | this commit | `scripts/build_tsc_ts_native.sh` without a profile, with the entry of its benchmark (`benchmarks/tsc_ts_native/upstream`): the main thread's young generation fits the run |
| garnet, the program's own entry | this commit | the same with `src/main.ts` as the others get it |
| Bun | `benchmarks/aot_compare/versions.sh` | `bun compile src/main.ts`, its ahead-of-time compiler (since 1.5.0, 2026-12-18; "experimental" in its documentation) |
| Bun (JIT) | the same | `bun build --compile --bytecode`: the sources and JavaScriptCore in one file |
| Perry | the same file | `perry compile src/main.ts` |
| Node | `.node-version` | the JavaScript that `tsc` makes of the sources |

`.github/workflows/aot_compare.yml` runs it, by hand (`gh workflow run aot_compare`): each compiler builds in a job of its own, and then **all
executables run in turns on one machine**, a runner with four Arm cores. A runner has neighbours, so a time of one job says little; times taken in turns
on one machine can be compared with each other, and the instructions (`perf`) do not depend on the neighbours at all. Nothing here is a
KPI and nothing fails: what garnet's own numbers do is judged at every push (`docs/kpi.md`).

What is checked of each: it says nothing of the compiler project, whose types are right; it finds the one wrong line of a file that has one; and the
JavaScript that it writes for the whole project is, byte for byte, that of the same program under Node. A compiler that does not get through
has a row that says where it stopped.

## Results

RESULTS
