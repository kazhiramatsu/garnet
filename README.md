# garnet

[![ci](https://github.com/kazhiramatsu/garnet/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/kazhiramatsu/garnet/actions/workflows/ci.yml)

## What is garnet?

**garnet compiles TypeScript ahead of time into one native executable.** The executable runs without Node.js or any other
JavaScript engine.

```bash
garnet hello.ts && ./hello
```

It type-checks the program with the official TypeScript compiler, analyses the whole program with its types, writes C, and
lets the C compiler make the executable.

garnet is experimental. It is developed on macOS on Apple Silicon and tested there and on Linux (Ubuntu 24.04, arm64 and
x86-64).

## Why garnet?

A JavaScript engine gets TypeScript with its types taken off, and spends the run finding out what they said. garnet uses
them before the program runs. Four principles decide how:

- **The language as it is written.** No subset to port your code to: classes, closures, generics, async functions,
  generators, `Proxy`, dynamic property access and ES modules compile.
- **Fast where it is proved, right everywhere.** Where the compiler can prove what a value is, it takes the direct path.
  Where it cannot, the code tests, or keeps JavaScript's full behaviour.
- **Loud, not wrong.** A type error, or a construct garnet does not have yet, stops the build with its file and line.
- **Node.js is the judge.** What a program prints under garnet is compared with what it prints under Node.js. A difference is
  a bug, unless it is on the list of [known differences](#known-differences-from-nodejs).

## Quick Start

**You need** Node.js with npm, Rust with Cargo, Bash, and a C compiler as `cc` and `gcc` (on macOS the Xcode Command Line Tools;
on Linux Clang is best: profiles and `--units` need it, with lld. On Ubuntu `bash scripts/ci_linux_setup.sh` installs what the
tests use).

```bash
git clone https://github.com/kazhiramatsu/garnet.git
cd garnet
bash scripts/setup.sh        # builds the front end, the analyzer and the runtime
export PATH="$PWD:$PATH"     # the `garnet` command; do not copy it elsewhere, it finds its tools beside itself
```

**The first program:**

```ts
// fib.ts
function fib(n: number): number {
  return n < 2 ? n : fib(n - 1) + fib(n - 2);
}

console.log(`fib(32) = ${fib(32)}`);
```

```bash
garnet fib.ts     # writes fib.c and the executable ./fib
./fib             # fib(32) = 2178309
```

**Your project:** give the entry file, and your tsconfig for its compiler options. Every module that the entry reaches goes into
the one executable, packages that ship TypeScript sources included. `"strict": true` turns on the strongest optimizations.

```bash
garnet -p tsconfig.json -o build/app.c src/main.ts    # writes build/app.c and build/app
```

| Command | What it does |
|---|---|
| `garnet main.ts` | writes `main.c` and the executable `main` |
| `garnet -p tsconfig.json main.ts` | uses your project's compiler options |
| `garnet --pgo-train '"$TSAOT_PGO_BIN" input.txt' main.ts` | runs the program once for a profile (`default.pgo`) and builds with it; later builds use the file by themselves |
| `garnet --units main.ts` | compiles a large program's C in parallel, with a cache |
| `garnet --untyped main.ts` | ignores the types: slower, and takes programs with type errors |
| `garnet --help` | every option and environment variable |

## Examples

### A command-line tool

`node:fs`, `process.argv`, regular expressions, `Map`, exit codes: a script becomes a program that needs nothing installed.

```ts
// topwords.ts
import { readFileSync } from "node:fs";

const [file, limit = "5"] = process.argv.slice(2);
if (file === undefined) {
  console.error("usage: topwords FILE [COUNT]");
  process.exit(2);
}

const counts = new Map<string, number>();
for (const [word] of readFileSync(file, "utf8").toLowerCase().matchAll(/[a-z']+/g)) {
  counts.set(word, (counts.get(word) ?? 0) + 1);
}
const top = [...counts].sort((a, b) => b[1] - a[1]).slice(0, Number(limit));
for (const [word, n] of top) console.log(`${String(n).padStart(6)}  ${word}`);
```

```bash
garnet topwords.ts && ./topwords README.md 3
```

### JSON that is what its type says

`parse<T>` from `garnet:json` makes a check out of the type at compile time. Text that does not fit is an error that names
the place, and no wrong value goes further.

```ts
// orders.ts
import { parse } from "garnet:json";

interface Order { id: number; customer: { name: string }; items: { sku: string; count: number }[]; }

const order = parse<Order>(`{ "id": 7, "customer": { "name": "Ada" }, "items": [{ "sku": "A1", "count": 2 }] }`);
console.log(order.customer.name, order.items[0].count + 1);   // Ada 3

try {
  parse<Order>(`{ "id": 8, "customer": { "name": "Bob" }, "items": [{ "sku": "A1", "count": "2" }] }`);
} catch (e) {
  console.log((e as Error).message);   // $.items[0].count must be number, received string
}
```

### Several cores

`worker_threads` as in Node.js. The worker's module is compiled into the same executable.

```ts
// primes.ts
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";

function countPrimes(from: number, to: number): number {
  let count = 0;
  for (let n = Math.max(from, 2); n < to; n++) {
    let prime = true;
    for (let d = 2; d * d <= n; d++) if (n % d === 0) { prime = false; break; }
    if (prime) count++;
  }
  return count;
}

if (isMainThread) {
  const workers = 4, size = 1_000_000;
  let total = 0;
  for (let i = 0; i < workers; i++) {
    const w = new Worker(new URL("./primes.ts", import.meta.url), { workerData: [i * size, (i + 1) * size] });
    w.on("message", (n: number) => { total += n; });
  }
  process.on("exit", () => console.log(`${total} primes below ${workers * size}`));   // 283146 primes below 4000000
} else {
  const [from, to] = workerData as [number, number];
  parentPort!.postMessage(countPrimes(from, to));
}
```

### A large program

[tsc-ts](https://github.com/vercel-labs/tsc-ts), a TypeScript compiler written in TypeScript (about 12 MB of it, in 271 files),
compiles into one executable and type-checks real projects with it. [Performance](#performance) has the times,
[`docs/typecheck_benchmark.md`](docs/typecheck_benchmark.md) the commands.

## What sets garnet apart

- **Types and dynamic code in one program.** A compiler can ask for a typed subset of the language, or turn
  everything into calls of a runtime. garnet decides for each access: read a field at its offset where the class is known, through a cache
  where the layout has been seen before, by name where neither holds. A `Proxy` in one corner costs nothing elsewhere.
- **The whole program at once.** Every call that can reach a function is known before it runs. So numbers stay unboxed across calls,
  a method call goes straight to its target, generic code is compiled for the types it is used with, and an object that
  does not leave its function is never allocated.
- **Its own runtime, made for compiled code.** The garbage collector, the promise and event loop, and the regular expression engine
  (with named groups and the `u` and `v` modes) are garnet's own. The regular expressions a program writes down are
  compiled to native code with it. `Math.sin`, `exp`, `pow` and the others are V8's algorithms and agree with Node.js to
  the last bit.
- **Node.js modules in TypeScript.** `fs`, `path`, `crypto`, streams, `fetch` and the rest are TypeScript in this repository, compiled
  and optimized together with your program.
- **Modules of its own.** `garnet:json` (above); `garnet:ndarray`, n-dimensional numeric arrays; `garnet:metal`, compute kernels on
  Apple GPUs; `garnet:llama`, llama-architecture language models from GGUF files.
- **Types that can be proved.** TypeScript's types are not sound. [touchstone](https://github.com/kazhiramatsu/touchstone) says of each
  class type in a program whether something else can stand there, checked by a kernel proved in Lean, and garnet can take that
  answer: it believes what is proved and tests the rest ([`docs/type_proofs_design.md`](docs/type_proofs_design.md)).
- **Quality that is measured.** Every push is judged on GitHub's runners by instructions, memory, sizes and the number of silent wrong
  values ([`docs/kpi.md`](docs/kpi.md)), beside the tests.

## Performance

### A real program

tsc-ts type-checks five real projects. The same TypeScript, compiled by garnet and run on Node.js 25.2.1; the median wall time in
milliseconds, on an Apple M5:

| Project | one thread: garnet | Node.js | | as it starts¹: garnet | Node.js | |
|---|---:|---:|---:|---:|---:|---:|
| TypeScript compiler | **427** | 2,146 | 5.0× | **180** | 2,147 | 11.9× |
| Vue | **710** | 2,997 | 4.2× | **328** | 3,012 | 9.2× |
| Hono | **150** | 949 | 6.3× | **63** | 948 | 15.0× |
| Zod | **1,040** | 4,176 | 4.0× | **496** | 4,175 | 8.4× |
| Playwright | **685** | 2,978 | 4.3× | **192** | 3,002 | 15.6× |

¹ With no options tsc-ts checks on ten threads where its runtime shares the program between threads (garnet), and on one on Node.js.

Against compilers that are native themselves, on one thread. Here garnet compiles [a fork of tsc-ts](https://github.com/kazhiramatsu/tsc-ts)
with 44 changes that make it faster; [scriptc](https://scriptc.dev) compiles the original, tsgo is Microsoft's TypeScript 7 in
Go and tsrs a port of it to Rust:

| Project | garnet | scriptc | tsgo | tsrs |
|---|---:|---:|---:|---:|
| TypeScript compiler | 351 | 448 | 501 | **308** |
| Vue | 531 | 724 | 830 | **484** |
| Hono | 126 | 144 | 151 | **104** |
| Zod | 787 | 1,036 | 1,162 | **763** |
| Playwright | 565 | 695 | 766 | **478** |

On the same original source garnet and scriptc are level on one thread (scriptc at 0.96 to 1.05 of garnet's time). garnet's builds use
more memory than the other native ones (1.7 to 2.4 times tsrs's peak) and less than Node.js. Measured on December 19, 2026, with
profile-guided builds. [`docs/typecheck_benchmark.md`](docs/typecheck_benchmark.md) has the runs with several threads, the memory, the
conditions and the commands.

### Small programs

The time of a kernel over Node's, without either process's start, on GitHub's arm64 Linux runner (below 1 garnet is faster):

| Kernel | of Node's time | |
|---|---:|---|
| `fibonacci38_kernel` | 0.21 | recursive calls |
| `typed_field_kernel` | 0.36 | fields of a class |
| `interface_property_kernel` | 0.37 | reads, writes, calls and `delete` through an interface |
| `generic_kernel` | 0.38 | a generic class |
| `int_kernel` | 0.45 | integer arithmetic |
| `obj_kernel` | 0.57 | an object made in every round |
| `property_dictionary_kernel` | 0.65 | computed keys on an untyped object |
| `float_kernel` | 0.87 | floating point |
| `mandelbrot_kernel` | 0.92 | floating point |
| `property_pic_kernel` | 1.07 | untyped objects of four layouts at one place |

Of the 45 kernels compared `property_pic_kernel` is the only one where Node.js is faster. The string kernels are not in the table: the
compiler folds most of their loops, which says little about strings in general.

### Start and size

A program that prints `hello` starts and ends in 2.7 ms, where Node.js takes 38 ms (macOS). On Linux it is a file of 1.4 MB
and takes 3.3 MB of memory.

## Compatibility & Limitations

### What works

| | |
|---|---|
| **Language** | Nearly all of modern TypeScript and JavaScript: classes with accessors, statics and `#private` names, generics, enums, namespaces, destructuring, async functions, generators, BigInt, `using`, `Proxy`, `Reflect`, symbols, JSX, ES modules with import cycles, top-level `await`, JSON modules and `import()` of the program's own modules |
| **Standard library** | String, Array, Map, Set, the weak collections, Math, Number, Object, JSON, RegExp, Date, Promise, typed arrays, SharedArrayBuffer, Atomics, TextEncoder and TextDecoder, `structuredClone` |
| **Node.js modules** | `assert`, `async_hooks` (`AsyncLocalStorage`), `buffer`, `child_process`, `crypto` (hashes, HMAC, PBKDF2, random values), `events`, `fs`, `os`, `path`, `perf_hooks`, `process`, `querystring`, `readline`, `stream`, `string_decoder`, `timers`, `tty`, `url`, `util`, `worker_threads` |
| **Web APIs** | `fetch` (through libcurl), `Request`, `Response`, `Headers`, `FormData`, `URL`, `AbortController`, `Blob`, streams, `CompressionStream` (gzip, deflate), `crypto.subtle`'s digests and HMAC |

More than a thousand programs, and workloads over the sources of Hono, Vue, Zod, RxJS and yaml, are compared with Node.js on every push.

### What does not work yet

- **Stopped at compile time, with the file and line:** decorators, `accessor` fields, CommonJS (`import x = require(...)`,
  `export =`), packages that are published only as JavaScript, and Node.js modules that are not in the table (`http`, `net`, `zlib`, ...).
- **Stopped when the program gets there:** `eval` and `new Function` (an `EvalError`: there is no interpreter), and what TypeScript's
  library declares but garnet does not have, as `Intl` and the browser's `document` (a `ReferenceError`).
- **Slower than Node.js in places:** an object used as a table under many integer keys is the worst one known. Use an array or a `Map`.

### Known differences from Node.js

garnet goes by the types it is given and tests them where an `any` or a wrong cast can make them untrue. A value that is not what its type
says is read as Node.js reads it, except in these places, where the program stops with a `TypeError` that names the place and the value:

- a string, null or another `any` that is no number, given to a `number` in a large program (more than 2,000 functions);
- a string that `JSON.parse` gave or a cast claimed to be a `number`, where it goes into a variable, an argument or a result;
- an object of a sibling class whose field, getter or method gives another kind of value than that of the class that the type names;
- something else behind the type of an array, a string, a Map or another of the library's objects, when its `length`, `size` or `byteLength`
  is read;
- a value stored by a computed key (`o[key] = v`, `Object.assign`) that does not fit the field: a fraction where the class stores integers
  alone, something else than an array where it stores arrays alone.

`--untyped` takes all of these away and costs speed. Besides, a FinalizationRegistry never calls back, `Function.prototype.toString` gives
`[native code]`, and an error's message does not quote the program's source. The whole list, with the rare cases, is in
[CLAUDE.md](CLAUDE.md#known-remaining-items-low-priority-intentionally-deferred).

### What the messages mean

| Message | |
|---|---|
| `Refusing to compile ill-typed input` | TypeScript's errors stand above it: mend them, or build with `--untyped` |
| `UNSUPPORTED construct(s)` | garnet does not have these constructs yet |
| `import from a non-bundled module` | the package is published as JavaScript, or is CommonJS |
| `ReferenceError: ... is not defined`, as the program runs | TypeScript declares this global, garnet does not have it |
| linking fails where the program uses `fetch` | install libcurl's development package |

## How it works

```text
your .ts files ─▶ exporter/   TypeScript's own checker; the program as a typed intermediate language
               ─▶ analyzer/   the analysis of the whole program, the optimizations, the C code (Rust)
               ─▶ cc          the C, compiled and linked with runtime/ ─▶ one executable
```

1. **Lowering.** The exporter asks TypeScript's checker for the type of every expression and the target of every name, and links the
   modules. No name is looked up by its text at run time unless the program does so itself.
2. **Analysis.** The analyzer finds which functions a call can reach, which values stay in their function, which locals and
   parameters are integers and in which range, which fields hold only numbers or arrays. A fact is used where it is proved, or
   where a test in the code holds it.
3. **Code.** For each access the emitter takes the cheapest form that is right there. A number is a machine number; an object that
   does not escape is a few C variables; a property of an unknown object goes through a cache of the layouts met at that place.
4. **Runtime.** Values are 64-bit words. Objects have layouts that are shared, as V8's hidden classes. The collector is generational and
   does not move cells, so C code holds plain pointers.

[`docs/`](docs) has a design document for each part: [the collector](docs/gc_v2_design.md),
[property caches](docs/property_pic_design.md), [facts about parameters](docs/param_facts_design.md),
[regular expressions](docs/regexp_vm_design.md), [modules](docs/async_modules_design.md), [Node.js modules](docs/node_compat_design.md).

## Development & License

```bash
bash scripts/gate.sh local          # before a push: builds, a smoke test, the benchmark budgets (about a minute)
scripts/gate.sh hosted wait         # after it: the result of the whole run on GitHub
```

Every push runs 30 jobs on GitHub's macOS and Linux runners: unit tests, conformance against Node.js in several build profiles, the
bundler and syntax suites, the real projects, the threads, the collector under stress, a table of every way a number can be
missing, and the KPIs.
[`docs/agent_workflow.md`](docs/agent_workflow.md) is the contributor's handbook, [`docs/TODO.md`](docs/TODO.md) the log of
progress. garnet was called tsaot once, which is why the environment variables (`TSAOT_*`) and some internal names still are.

[MIT](LICENSE)
