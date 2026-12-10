// Module linking as the specification does it (16.2.1.6.3 ResolveExport, InitializeEnvironment): what an import or an
// indirect export names must resolve to one binding of one module, through star exports. An import that resolves to
// nothing, to two bindings (a star export's ambiguity) or around a cycle of indirect exports is a SyntaxError when the
// module graph is linked, before any of it runs. TypeScript's checker reports these in checked code only (2305,
// 2308), and a name a star export reaches through a cycle it resolves to nothing where the specification skips the
// cycle: garnet links the modules itself (docs/module_linking_design.md).
import * as ts from "typescript";

export const NAMESPACE = "*namespace*";
const DEFAULT_LOCAL = "*default*";

interface ImportEntry {
  node: ts.Node; module: ts.SourceFile | undefined; spec: string; importName: string; localName: string;
  /** `with { type: "json" }`: a JSON module, whose only export is its default (the named exports garnet gives a JSON
   *  module are TypeScript's view of an import without the attribute, as a bundler takes it) */
  json?: boolean;
}
interface ExportEntry {
  node: ts.Node; exportName: string;
  /** a local export: the binding's name in the module, and its declaration when one declares it */
  localName?: string; decl?: ts.Node;
  /** an indirect or star export: the module it names (undefined: not one of the program's) */
  module?: ts.SourceFile; spec?: string; importName?: string;
}
interface ModuleRecord {
  imports: ImportEntry[]; local: ExportEntry[]; indirect: ExportEntry[]; star: ExportEntry[];
  /** `export =`: a CommonJS-shaped module, whose names garnet does not link */
  exportEquals?: boolean;
}

/** The binding an export name resolves to, `null` when none (`cycle`: a cycle of indirect exports was met), "ambiguous"
 *  when two star exports provide different ones, "unknown" when a module on the way is not one garnet links. */
export type Resolution = { module: ts.SourceFile; bindingName: string; decl?: ts.Node } | null | "ambiguous" | "unknown";

export interface LinkError { node: ts.Node; message: string }

const nameText = (n: ts.ModuleExportName): string => n.text;
const hasModifier = (n: ts.Node, kind: ts.SyntaxKind): boolean =>
  ts.canHaveModifiers(n) && (ts.getModifiers(n) ?? []).some((m) => m.kind === kind);

function bindingNames(name: ts.BindingName, decl: ts.Node, out: { name: string; decl: ts.Node }[]): void {
  if (ts.isIdentifier(name)) out.push({ name: name.text, decl });
  else for (const e of name.elements) if (!ts.isOmittedExpression(e)) bindingNames(e.name, e, out);
}

export class ModuleLinker {
  private records = new Map<ts.SourceFile, ModuleRecord>();
  constructor(private readonly resolveSpec: (spec: ts.StringLiteralLike) => ts.SourceFile | undefined) {}

  /** A module's import entries and export entries (ParseModule). TypeScript's type-only forms are no entries; an
   *  exported type is a name the module provides (its importers' type-only uses resolve), as TypeScript links it. */
  private record(sf: ts.SourceFile): ModuleRecord {
    let r = this.records.get(sf);
    if (r) return r;
    r = { imports: [], local: [], indirect: [], star: [] };
    this.records.set(sf, r);
    const topLevel = new Map<string, ts.Node>();
    for (const s of sf.statements) {
      if (ts.isImportDeclaration(s)) {
        const clause = s.importClause;
        if (!clause || clause.isTypeOnly || !ts.isStringLiteralLike(s.moduleSpecifier)) continue;
        const module = this.resolveSpec(s.moduleSpecifier), spec = s.moduleSpecifier.text;
        const json = s.attributes?.elements.some((a) => a.name.text === "type" && ts.isStringLiteralLike(a.value) && a.value.text === "json") ?? false;
        if (clause.name) r.imports.push({ node: clause.name, module, spec, importName: "default", localName: clause.name.text, json });
        const nb = clause.namedBindings;
        if (nb && ts.isNamespaceImport(nb)) r.imports.push({ node: nb.name, module, spec, importName: NAMESPACE, localName: nb.name.text, json });
        else if (nb && ts.isNamedImports(nb)) for (const e of nb.elements) {
          if (e.isTypeOnly) continue;
          r.imports.push({ node: e, module, spec, importName: nameText(e.propertyName ?? e.name), localName: e.name.text, json });
        }
      } else if (ts.isExportDeclaration(s)) {
        if (s.isTypeOnly) continue;
        const ms = s.moduleSpecifier && ts.isStringLiteralLike(s.moduleSpecifier) ? s.moduleSpecifier : undefined;
        const module = ms ? this.resolveSpec(ms) : undefined, spec = ms?.text;
        if (!s.exportClause) { if (ms) r.star.push({ node: s, exportName: "*", module, spec }); continue; }
        if (ts.isNamespaceExport(s.exportClause)) {
          r.indirect.push({ node: s.exportClause.name, exportName: nameText(s.exportClause.name), module, spec, importName: NAMESPACE });
          continue;
        }
        for (const e of s.exportClause.elements) {
          if (e.isTypeOnly) continue;
          const exportName = nameText(e.name), name = nameText(e.propertyName ?? e.name);
          if (ms) r.indirect.push({ node: e, exportName, module, spec, importName: name });
          else r.local.push({ node: e, exportName, localName: name });
        }
      } else if (ts.isExportAssignment(s)) {
        if (!s.isExportEquals) r.local.push({ node: s, exportName: "default", localName: DEFAULT_LOCAL, decl: s });
        else r.exportEquals = true;
      } else {
        // a declaration: the module's own binding (exported or not, for `export { x }`)
        const names: { name: string; decl: ts.Node }[] = [];
        if (ts.isVariableStatement(s)) for (const d of s.declarationList.declarations) bindingNames(d.name, d, names);
        else if ((ts.isFunctionDeclaration(s) || ts.isClassDeclaration(s) || ts.isEnumDeclaration(s) || ts.isInterfaceDeclaration(s) ||
                  ts.isTypeAliasDeclaration(s) || ts.isModuleDeclaration(s)) && s.name && ts.isIdentifier(s.name)) names.push({ name: s.name.text, decl: s });
        for (const n of names) if (!topLevel.has(n.name)) topLevel.set(n.name, n.decl);
        if (!hasModifier(s, ts.SyntaxKind.ExportKeyword)) continue;
        if (hasModifier(s, ts.SyntaxKind.DefaultKeyword)) {
          const own = (s as ts.FunctionDeclaration | ts.ClassDeclaration).name;
          r.local.push({ node: s, exportName: "default", localName: own ? own.text : DEFAULT_LOCAL, decl: s });
        } else for (const n of names) r.local.push({ node: n.decl, exportName: n.name, localName: n.name, decl: n.decl });
      }
    }
    // `export { x }` of a module's own declaration, or of an imported binding: an indirect export of what the
    // import names (a namespace import's re-export stays local: the namespace object is the binding)
    r.local = r.local.filter((e) => {
      if (e.decl === undefined && e.localName !== undefined) e.decl = topLevel.get(e.localName);
      const ie = e.decl === undefined ? r!.imports.find((i) => i.localName === e.localName) : undefined;
      if (!ie || ie.importName === NAMESPACE) return true;
      r!.indirect.push({ node: e.node, exportName: e.exportName, module: ie.module, spec: ie.spec, importName: ie.importName });
      return false;
    });
    return r;
  }

  /** ResolveExport(module, exportName, resolveSet). `cycle` records that a pair was met twice. */
  resolveExport(sf: ts.SourceFile, exportName: string, resolveSet: [ts.SourceFile, string][] = [], cycle?: { met: boolean }): Resolution {
    if (resolveSet.some(([m, n]) => m === sf && n === exportName)) { if (cycle) cycle.met = true; return null; }
    resolveSet.push([sf, exportName]);
    const r = this.record(sf);
    if (r.exportEquals) return "unknown";
    for (const e of r.local) if (e.exportName === exportName) return { module: sf, bindingName: e.localName!, decl: e.decl };
    for (const e of r.indirect) {
      if (e.exportName !== exportName) continue;
      if (!e.module) return "unknown";
      if (e.importName === NAMESPACE) return { module: e.module, bindingName: NAMESPACE };
      return this.resolveExport(e.module, e.importName!, resolveSet, cycle);
    }
    if (exportName === "default") return null;
    let star: Resolution = null;
    let unknown = false;
    for (const e of r.star) {
      if (!e.module) { unknown = true; continue; }
      const res = this.resolveExport(e.module, exportName, resolveSet, cycle);
      if (res === "ambiguous") return "ambiguous";
      if (res === "unknown") { unknown = true; continue; }
      if (res === null) continue;
      if (star === null || star === "unknown") star = res;
      else if (typeof star === "object" && (res.module !== star.module || res.bindingName !== star.bindingName)) return "ambiguous";
    }
    return star === null && unknown ? "unknown" : star;
  }

  /** GetExportedNames: what a namespace object of the module has (a name two star exports provide differently is
   *  left out by the namespace, which resolves each). */
  exportedNames(sf: ts.SourceFile, seen = new Set<ts.SourceFile>()): string[] {
    if (seen.has(sf)) return [];
    seen.add(sf);
    const r = this.record(sf);
    const out = [...r.local.map((e) => e.exportName), ...r.indirect.map((e) => e.exportName)];
    for (const e of r.star) {
      if (!e.module) continue;
      for (const n of this.exportedNames(e.module, seen)) if (n !== "default" && !out.includes(n)) out.push(n);
    }
    return out;
  }

  /** The link errors of a module's own entries (InitializeEnvironment): each indirect export and each import of a
   *  name must resolve to one binding. */
  linkErrors(sf: ts.SourceFile): LinkError[] {
    const r = this.record(sf);
    const out: LinkError[] = [];
    const check = (node: ts.Node, res: Resolution, spec: string | undefined, name: string, cycle: { met: boolean }): void => {
      if (res === "ambiguous") out.push({ node, message: `The requested module '${spec}' contains conflicting star exports for name '${name}'` });
      else if (res === null) out.push({ node, message: cycle.met ? `Detected cycle while resolving name '${name}' in '${spec}'` : `The requested module '${spec}' does not provide an export named '${name}'` });
    };
    for (const e of r.indirect) {
      if (e.importName === NAMESPACE || !e.module) continue;
      const cycle = { met: false };
      check(e.node, this.resolveExport(sf, e.exportName, [], cycle), e.spec, e.importName!, cycle);
    }
    for (const i of r.imports) {
      if (i.json && i.importName !== "default" && i.importName !== NAMESPACE) {
        out.push({ node: i.node, message: `The requested module '${i.spec}' does not provide an export named '${i.importName}'` });
        continue;
      }
      if (i.importName === NAMESPACE || !i.module) continue;
      const cycle = { met: false };
      check(i.node, this.resolveExport(i.module, i.importName, [], cycle), i.spec, i.importName, cycle);
    }
    return out;
  }

  /** The binding an import specifier's name resolves to, for an import TypeScript resolved to nothing. */
  resolveImportSpecifier(spec: ts.ImportSpecifier | ts.ImportClause): Resolution {
    const decl = ts.isImportClause(spec) ? spec.parent : spec.parent.parent.parent;
    if (!ts.isStringLiteralLike(decl.moduleSpecifier)) return "unknown";
    const module = this.resolveSpec(decl.moduleSpecifier);
    if (!module) return "unknown";
    const name = ts.isImportClause(spec) ? "default" : nameText(spec.propertyName ?? spec.name);
    return this.resolveExport(module, name);
  }
}
