# Module linking (Session 371)

garnet bundles a whole program, and TypeScript's checker resolves what each import names (`ts.Symbol` keying, the
aliases followed by `getAliasedSymbol`). That is the whole of linking for checked code, where the checker also reports
an import of a name a module does not export (2305) and a name two star exports provide differently (2308). An unchecked
module (untyped mode, `// @ts-nocheck`, a JavaScript file) is not reported, and one form is resolved differently: a name
a star export reaches through a cycle of indirect exports resolves to nothing in TypeScript, where the specification's
ResolveExport skips the cycle and finds the other star export's binding.

`exporter/module_link.ts` links the program's modules as the specification does (16.2.1.6.3 ResolveExport,
InitializeEnvironment, GetExportedNames), from each module's import and export entries (ParseModule), before anything is
compiled:

- **Link errors.** Each import of a name and each indirect export (`export { x } from`, `export { x }` of an imported
  binding) must resolve to one binding: none (a missing export, a cycle of indirect exports) or two (a star export's
  ambiguity) is a SyntaxError. A module the program runs statically stops the compile with it (a negative test262 case
  of phase `resolution`); a module only `import()` reaches (a lazy module, `docs/dynamic_import_design.md`) is a failed
  module instead, with every lazy module that imports it statically: its record (`ts_import_failed`) answers every
  `import()` of it with the SyntaxError, and none of it is compiled or runs, as no module of a graph that fails to link
  is evaluated. A lazy module's early errors (`early_errors.ts`, and TypeScript's syntax errors) fail it the same way.
- **A star export through a cycle.** An import TypeScript resolved to nothing takes the binding ResolveExport finds
  (`unwrapImportAlias`).
- **A namespace object** leaves out a name two star exports provide differently (GetModuleNamespace).
- **JSON modules.** An import with `with { type: "json" }` of a name other than `default` is a link error, as the JSON
  module's only export is its default. Without the attribute (a bundler's import, TypeScript's `resolveJsonModule`) the
  named exports garnet synthesizes for an object's keys stay.

What TypeScript's forms mean here: a type-only import or export is no entry; an exported type (an interface, a type
alias) is a name its module provides, so a type-only use of an import resolves; a module with `export =` is not linked
(its names resolve to "unknown", no error), nor is a module outside the program (a declaration file, a package garnet
does not bundle).

Not covered: the dead zone of an imported binding read before its module evaluated (an import cycle), the namespace
object's own semantics (`[[DefineOwnProperty]]`, the descriptors of its properties, an uninitialized binding read
through it), and a syntax error of a lazy module in the single-file driver, which checks every file's syntax before the
module graph is known (a compile error there, a rejected `import()` in the conformance runner's batch).
