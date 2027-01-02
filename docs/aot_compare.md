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

Measured on GitHub `ubuntu-24.04-arm` (4 Arm cores, 11 rounds in turns, median, 2027-01-02):

| | version | build | its memory | program | `--version` | check | its CPU | its memory | instructions | right |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---|
| Node (JIT) | v25.2.1 | 7.0 s | 784 MB | 12.1 MB | 336.7 ms | 7.82 s | 12.61 s | 531 MB | 53.55 G | yes |
| garnet | `fee1465912` | 333.0 s | 5,698 MB | 37.1 MB | 7.7 ms | 1.27 s | 1.26 s | 251 MB | 5.60 G | yes |
| garnet, the program's own entry | `fee1465912` | 319.8 s | 5,699 MB | 37.0 MB | 7.4 ms | 1.47 s | 1.47 s | 271 MB | 6.00 G | yes |
| Bun, `bun compile` | 1.5.0 | 3.3 s | 389 MB | 100.1 MB | 9.0 ms | 2.44 s | 2.59 s | 323 MB | 11.90 G | yes |
| Bun, `bun build --compile --bytecode` (JIT) | 1.5.0 | 1.2 s | 219 MB | 158.1 MB | 18.8 ms | 6.60 s | 11.91 s | 559 MB | 48.75 G | yes |
| Perry | perry 0.5.1665 | 421.3 s | 5,027 MB | - MB | - ms | - s | - s | - MB | - G | does not build: `getFlowTypeInConstructor`: `perry-codegen: enum member __perry_xmod_1_SymbolFlags.Class not found in enums table` |
