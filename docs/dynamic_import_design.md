# import() of a bundled module

Session 363. `exporter/exporter.ts`, `runtime/ts_rt.c` (`ts_import_bundled`).

## Why

A dynamic import of a module the program bundles was a compile-time reject, because every module is hoisted into
`__module_init` and runs at startup, where `import()` asks for it later, or never. Code splitting, optional dependencies and a
loader behind a flag all stopped the compile. test262's `language/expressions/dynamic-import` has 900 cases.

## The design

Whole-program compilation keeps the module in the binary. Only when it runs changes.

- A **lazy module** is one only `import()` reaches: `computeModuleOrder` appends, after the static order, each target that is not
  live, with the static imports of its own that are not live either.
- The top-level statements of a lazy module become a function of their own, `__lazy_init_<n>`. What stays in `__module_init`, ahead
  of every module, has no effect to delay: function values and namespace objects (`import * as`).
- A lazy module's top-level bindings stay `__module_init`'s, as every module's are (`declaredIn`). Their cells exist from the start,
  and the lazy function reaches them as any function reaches a module's binding: it captures them (`freeVars`). The bindings of its
  nested blocks are its own. So nothing about ownership, cells, the module record or the analyses changes.
- A **record** in the runtime for each lazy module and each target of an `import()` (`emitImportRecords`, at the start of
  `__module_init`): the namespace object, the lazy function, the modules it waits for. A target's exports are cells
  (getters read them), so the namespace can be built before the module has run.

## At run time

`import("./m")` is `ts_import_bundled(record, options)`: the options are read now (a failure rejects), the promise is returned, and a
microtask evaluates the module, as Node loads a module after the code that asked has run. `import_evaluate` is the specification's
Evaluate over the records (Session 378, `docs/async_modules_design.md`): it runs the imports first, then the function, once; a cycle sees a module that
is running and goes on, and is evaluated when its root is; a module that threw throws the same value at every later import; a module behind a
top-level await, a static one included, is waited for. The import's promise then resolves with the namespace, through the ordinary
resolution, so a module exporting `then` is a thenable.

A specifier the program cannot know (`import(x)`) has its ToString run and rejects, naming the module; a literal that names no module of
the program rejects at run time as before.

**A value as the specifier** (Session 371). The modules a value can name are bundled as a literal's are, lazily: the string literals
its type allows (`const s = "./m"; import(s)`, `import(cond ? "./a" : "./b")`, a union) and the relative specifiers its module spells as
strings (`import(table[lang])` over `{ en: "./en.js" }`, a specifier the module builds from one it spells), and the strings the
argument's concatenations can make (`import(dir + name)`, `import(x += ".js")`, a template; each name read as its declaration's
initializer, at most 32 strings: `concatenatedStrings`), as a bundler takes the files such an import can reach from what the source says. TypeScript does not take them as imports, so the program is built again with
the files as roots (`dynamicImportRoots`, a few rounds while it grows). The call is `ts_import_select(value, options, specifiers,
records)`: the value's ToString (a throw rejects) picks the record of the specifier it equals, and a string that names none rejects as an
unknown one does. The type is not trusted for the choice, a lying one rejects instead of importing the wrong module.
`import.source(x)` (source phase imports) evaluates nothing: the ToString rejects when it throws, a module of the program (or a file a
relative specifier names at run time, looked for beside the importing module's source) has no source object, a SyntaxError as V8
rejects a JavaScript module, and another is not found.

**A lazy module that cannot be linked** (Session 371, `docs/module_linking_design.md`): its early errors, its syntax errors and the link
errors of its imports fail its record (`ts_import_failed`), and every lazy module importing it statically: each `import()` of one rejects
with the SyntaxError, and none of them is compiled or runs. So does a static import of a relative specifier no file answers (the
host's load fails: `unloadableImports`, an `import defer` too), with an Error "Cannot find module".

## Gaps

- The order against other work is not Node's: Node reads the file first, so its evaluation comes after later macrotasks.
- A syntax error in a lazy module is a compile-time error in the single-file driver, which checks every file's syntax before the
  module graph is known (the conformance runner's batch rejects the import).
- A specifier made at run time that names a module the importing module does not spell, nor its argument's concatenations of what it
  spells make (`import("./m" + suffix)` with `suffix` a parameter, a variable assigned elsewhere), rejects: nothing the program can know
  brings the module in.
