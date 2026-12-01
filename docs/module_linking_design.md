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
  is evaluated. A lazy module's early errors (`early_errors.ts`, and TypeScript's syntax errors) fail it the same way, and so
  does a static import of a relative specifier no file answers (a resolution error: `unloadableImports`).
- **A star export through a cycle.** An import TypeScript resolved to nothing takes the binding ResolveExport finds
  (`unwrapImportAlias`).
- **A namespace object** leaves out a name two star exports provide differently (GetModuleNamespace). `export * as "a
  string" from` binds one as an identifier's name does.
- **`export default x`** is ExportDeclaration : export default AssignmentExpression: x is read where the statement stands
  and the *default* binding keeps the value. TypeScript resolves the export to x itself, an alias; where the two can differ
  (x a `var` / `let` / function / class the module assigns, a lexical declaration after the statement, or in unchecked
  code a name the module does not declare, whose read is the ReferenceError) a source rewrite reads x into a `const` the
  export names (`rewriteDefaultExportedBindings`, `fn_rebind_rewrite.ts`).
- **JSON modules.** An import with `with { type: "json" }` of a name other than `default` is a link error, as the JSON
  module's only export is its default. Without the attribute (a bundler's import, TypeScript's `resolveJsonModule`) the
  named exports garnet synthesizes for an object's keys stay.

What TypeScript's forms mean here: a type-only import or export is no entry; an exported type (an interface, a type
alias) is a name its module provides, so a type-only use of an import resolves; a module with `export =` is not linked
(its names resolve to "unknown", no error), nor is a module outside the program (a declaration file, a package garnet
does not bundle).

**The namespace object** (10.4.6) is a plain object with a null prototype, @@toStringTag "Module" and no extensions,
its exports getters over the bindings' cells (sorted by name), marked `TS_HDR_MODULE_NS` (`ts_mark_module_namespace`).
The runtime answers for the mark where the getters would show: an export's descriptor is a data property of the
binding's current value, `{ value, writable: true, enumerable: true, configurable: false }`; `[[DefineOwnProperty]]`
of an export succeeds only as what the export already is (no `configurable: true`, no `enumerable: false`, no accessor,
no `writable: false`, a value that is SameValue to the binding's), of another string key never, of @@toStringTag as an
ordinary property (`module_ns_define`, under every definition path, the literal descriptors' included); `Object.freeze`
of a namespace with an export is a TypeError.

Not covered: the dead zone of an imported binding read before its module evaluated (an import cycle), through a
namespace object too; a namespace's `[[Set]]` and `[[Delete]]` messages (the getter's "has only a getter"); and a syntax
error of a lazy module in the single-file driver, which checks every file's syntax before the module graph is known (a
compile error there, a rejected `import()` in the conformance runner's batch).
