// A function declaration whose binding the program assigns (`function f() { f = g; }`, a lazily redefined function, a
// destructuring target), in unchecked code: a source rewrite before the program is built. The declaration becomes
// `var f = function (...) { ... };` at the top of its scope (`let` in a block, as a strict block's function is), so the
// binding is a variable the exporter stores to, initialized before any statement of the scope runs (the hoisting of a
// declaration) with the function, whose name is inferred from the binding. TypeScript refuses the assignment in checked
// code (2630), and that verdict stays: only an untyped program, a `// @ts-nocheck` file or a JavaScript file is
// rewritten. A default export (`export default function f() { f = 2; }`) becomes the variable and `export { f as
// default }` where it stood: the module's default is the binding, which the assignment changes. A declaration with
// overloads keeps the exporter's compile-time reject.
import * as ts from "typescript";

type Edit = { pos: number; end: number; text: string };

/** The file's nodes with their parents, which the program's host leaves to the checker. */
export function withParents(sf: ts.SourceFile): ts.SourceFile {
  const visit = (n: ts.Node): void => ts.forEachChild(n, (c) => { (c as { parent: ts.Node }).parent = n; visit(c); });
  visit(sf);
  return sf;
}

/** The names a binding name declares (an identifier, or every identifier of a pattern). */
function bindingNames(name: ts.BindingName, out: string[]): string[] {
  if (ts.isIdentifier(name)) out.push(name.text);
  else for (const e of name.elements) if (!ts.isOmittedExpression(e)) bindingNames(e.name, out);
  return out;
}
const isFunctionScope = (n: ts.Node): boolean => ts.isSourceFile(n) || ts.isFunctionLike(n) || ts.isClassStaticBlockDeclaration(n);

/** Each scope's declarations by name: a function declaration where one declares it, else the scope itself. */
function collectScopes(sf: ts.SourceFile): Map<ts.Node, Map<string, ts.Node>> {
  const scopes = new Map<ts.Node, Map<string, ts.Node>>();
  const declare = (scope: ts.Node, name: string, decl: ts.Node): void => {
    let m = scopes.get(scope);
    if (!m) scopes.set(scope, (m = new Map()));
    if (!m.has(name) || ts.isFunctionDeclaration(decl)) m.set(name, decl);
  };
  /** The scope a `var` of `n` belongs to: the nearest function or the file. */
  const varScope = (n: ts.Node): ts.Node => {
    let p = n.parent;
    while (p && !isFunctionScope(p)) p = p.parent;
    return p ?? sf;
  };
  /** The scope of a lexical declaration that is a statement of `list`'s owner. */
  const lexicalScope = (stmt: ts.Node): ts.Node => {
    const owner = stmt.parent;
    // a function's body is the function's scope
    if (ts.isBlock(owner) && owner.parent && ts.isFunctionLike(owner.parent)) return owner.parent;
    if (ts.isCaseClause(owner) || ts.isDefaultClause(owner)) return owner.parent;   // the case block
    return owner;
  };
  const visit = (n: ts.Node): void => {
    if (ts.isFunctionDeclaration(n) && n.name) declare(lexicalScope(n), n.name.text, n);
    else if (ts.isClassDeclaration(n) && n.name) declare(lexicalScope(n), n.name.text, n);
    else if (ts.isVariableDeclarationList(n)) {
      const blockScoped = (n.flags & ts.NodeFlags.BlockScoped) !== 0;
      for (const d of n.declarations) {
        const names = bindingNames(d.name, []);
        // `for (let x ...)`: the loop's scope; a statement's: its block's; a `var`: the function's
        const scope = !blockScoped ? varScope(n)
          : ts.isForStatement(n.parent) || ts.isForInStatement(n.parent) || ts.isForOfStatement(n.parent) ? n.parent
          : lexicalScope(n.parent);
        for (const nm of names) declare(scope, nm, d);
      }
    } else if (ts.isParameter(n) && n.parent && ts.isFunctionLike(n.parent)) {
      for (const nm of bindingNames(n.name, [])) declare(n.parent, nm, n);
    } else if (ts.isCatchClause(n) && n.variableDeclaration) {
      for (const nm of bindingNames(n.variableDeclaration.name, [])) declare(n, nm, n);
    } else if (ts.isImportClause(n)) {
      if (n.name) declare(sf, n.name.text, n);
      const nb = n.namedBindings;
      if (nb && ts.isNamespaceImport(nb)) declare(sf, nb.name.text, n);
      else if (nb && ts.isNamedImports(nb)) for (const e of nb.elements) declare(sf, e.name.text, n);
    } else if (ts.isImportEqualsDeclaration(n)) declare(sf, n.name.text, n);
    if (ts.isFunctionLike(n) && !ts.isArrowFunction(n)) declare(n, "arguments", n);
    // a function expression's and a class's own name, inside them (behind the function's own declarations)
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return scopes;
}

/** The declaration an identifier resolves to, by its scopes; undefined for a global. */
function resolve(id: ts.Identifier, scopes: Map<ts.Node, Map<string, ts.Node>>): ts.Node | undefined {
  for (let n: ts.Node | undefined = id.parent; n; n = n.parent) {
    const d = scopes.get(n)?.get(id.text);
    if (d) return d;
    if ((ts.isFunctionExpression(n) || ts.isClassExpression(n) || ts.isClassDeclaration(n)) && n.name?.text === id.text) return n;
  }
  return undefined;
}

/** The identifiers an assignment writes: a plain or compound target, an update's operand, the targets of a destructuring
 *  assignment, an expression head of `for..in` / `for..of`. */
function assignedIdentifiers(sf: ts.SourceFile): ts.Identifier[] {
  const out: ts.Identifier[] = [];
  const pattern = (e: ts.Expression): void => {
    if (ts.isParenthesizedExpression(e)) return pattern(e.expression);
    if (ts.isIdentifier(e)) { out.push(e); return; }
    if (ts.isBinaryExpression(e) && e.operatorToken.kind === ts.SyntaxKind.EqualsToken) return pattern(e.left);   // a default
    if (ts.isSpreadElement(e)) return pattern(e.expression);
    if (ts.isArrayLiteralExpression(e)) { for (const el of e.elements) if (!ts.isOmittedExpression(el)) pattern(el); return; }
    if (ts.isObjectLiteralExpression(e)) {
      for (const p of e.properties) {
        if (ts.isPropertyAssignment(p)) pattern(p.initializer);
        else if (ts.isShorthandPropertyAssignment(p)) out.push(p.name);
        else if (ts.isSpreadAssignment(p)) pattern(p.expression);
      }
    }
  };
  /** the identifiers of a `var`'s binding name (an identifier or a pattern) */
  const names = (b: ts.BindingName): void => {
    if (ts.isIdentifier(b)) out.push(b);
    else for (const e of b.elements) if (!ts.isOmittedExpression(e)) names(e.name);
  };
  const visit = (n: ts.Node): void => {
    if (ts.isBinaryExpression(n) && n.operatorToken.kind >= ts.SyntaxKind.FirstAssignment && n.operatorToken.kind <= ts.SyntaxKind.LastAssignment) {
      if (n.operatorToken.kind === ts.SyntaxKind.EqualsToken) pattern(n.left);
      else if (ts.isIdentifier(n.left)) out.push(n.left);
    } else if ((ts.isPrefixUnaryExpression(n) || ts.isPostfixUnaryExpression(n)) &&
               (n.operator === ts.SyntaxKind.PlusPlusToken || n.operator === ts.SyntaxKind.MinusMinusToken) && ts.isIdentifier(n.operand)) {
      out.push(n.operand);
    } else if ((ts.isForInStatement(n) || ts.isForOfStatement(n)) && !ts.isVariableDeclarationList(n.initializer)) {
      pattern(n.initializer);
    } else if (ts.isVariableDeclarationList(n) && (n.flags & ts.NodeFlags.BlockScoped) === 0) {
      // `var f = v` beside `function f` writes the declaration's binding, as does `for (var f of xs)` each iteration
      const loopHead = (ts.isForInStatement(n.parent) || ts.isForOfStatement(n.parent)) && n.parent.initializer === n;
      for (const d of n.declarations) if (d.initializer !== undefined || loopHead) names(d.name);
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}

export function rewriteReboundFunctions(source: ts.SourceFile, untyped: boolean): string | undefined {
  const fileName = source.fileName;
  const unchecked = untyped || /\.(c|m)?jsx?$/.test(fileName) || /^\s*(\/\/[^\n]*\n\s*)*\/\/\s*@ts-nocheck\b/.test(source.text);
  if (!unchecked || !/\b(function|class)\b/.test(source.text)) return undefined;
  const sf = withParents(source);
  const scopes = collectScopes(sf);
  const rebound = new Set<ts.FunctionDeclaration>();
  const reboundClasses = new Set<ts.ClassDeclaration>();
  for (const id of assignedIdentifiers(sf)) {
    const d = resolve(id, scopes);
    if (d && ts.isFunctionDeclaration(d)) rebound.add(d);
    else if (d && ts.isClassDeclaration(d)) reboundClasses.add(d);
  }
  if (rebound.size === 0 && reboundClasses.size === 0) return undefined;
  const edits: Edit[] = [];
  // A class declaration the program assigns (`class C {}; C = null`, or `C = 1` in its own body): `let C = class C
  // {};` where it stands. The declaration's binding is a variable, as a `let` is (its dead zone included), and the
  // class's own name inside it is the expression's immutable inner binding, which an assignment does not change (a
  // TypeError) and an outside one does not reach (ClassDefinitionEvaluation's classScope). A decorated, abstract or
  // ambient class is left as it is.
  for (const decl of reboundClasses) {
    const name = decl.name!;
    const mods = ts.getModifiers(decl) ?? [];
    if (ts.getDecorators(decl)?.length || mods.some((m) => m.kind === ts.SyntaxKind.DeclareKeyword || m.kind === ts.SyntaxKind.AbstractKeyword)) continue;
    const isDefault = mods.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword);
    const exported = mods.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
    const classKw = decl.getChildren(sf).find((c) => c.kind === ts.SyntaxKind.ClassKeyword);
    if (!classKw) continue;
    edits.push({ pos: decl.getStart(sf), end: classKw.getStart(sf), text: `${exported && !isDefault ? "export " : ""}let ${name.text} = ` });
    edits.push({ pos: decl.end, end: decl.end, text: isDefault ? `; export { ${name.text} as default };` : ";" });
  }
  for (const decl of rebound) {
    const name = decl.name!;
    const mods = ts.getModifiers(decl) ?? [];
    const list = decl.parent;
    const statements = ts.isSourceFile(list) || ts.isBlock(list) || ts.isModuleBlock(list) ? list.statements : undefined;
    if (!decl.body || !statements || mods.some((m) => m.kind === ts.SyntaxKind.DeclareKeyword)) continue;
    const isDefault = mods.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword);
    // overloads, or a second declaration of the name in the list: left as they are (the exporter refuses them)
    if (statements.some((s) => s !== decl && ts.isFunctionDeclaration(s) && s.name?.text === name.text)) continue;
    const exported = mods.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
    const asyncMod = mods.find((m) => m.kind === ts.SyntaxKind.AsyncKeyword);
    const fnKw = decl.getChildren(sf).find((c) => c.kind === ts.SyntaxKind.FunctionKeyword);
    if (!fnKw) continue;
    const start = (asyncMod ?? fnKw).getStart(sf);
    const expr = sf.text.slice(start, name.getStart(sf)) + sf.text.slice(name.end, decl.end);
    const kw = ts.isSourceFile(list) || (ts.isBlock(list) && list.parent && ts.isFunctionLike(list.parent)) ? "var" : "let";
    // after the list's directive prologue ("use strict" in a function), before its first statement
    let at = statements.findIndex((s) => !(ts.isExpressionStatement(s) && ts.isStringLiteral(s.expression)));
    if (at < 0) at = statements.length;
    const pos = at < statements.length ? statements[at].getStart(sf) : (ts.isBlock(list) ? list.statements.end : sf.end);
    edits.push({ pos, end: pos, text: `${exported && !isDefault ? "export " : ""}${kw} ${name.text} = ${expr};\n` });
    edits.push({ pos: decl.getStart(sf), end: decl.end, text: isDefault ? `export { ${name.text} as default };` : "" });
  }
  if (edits.length === 0) return undefined;
  // from the end, an insertion before a removal at one position applied after it (the removal's range is the original's)
  const ordered = edits.map((e, i) => ({ ...e, i })).sort((a, b) => b.pos - a.pos || b.i - a.i);
  let text = sf.text;
  for (const e of ordered) text = text.slice(0, e.pos) + e.text + text.slice(e.end);
  return text;
}

/** `export default x;` (ExportDeclaration : export default AssignmentExpression) reads x where it stands and keeps the value in
 *  the module's *default* binding: a later `x = 2` does not change what an importer sees, and an x nothing declares is a
 *  ReferenceError there. TypeScript resolves the export to x itself, an alias the exporter takes for x's binding (live, and
 *  never read). A source rewrite reads the value into a `const` where the statement stands and exports that, when the two
 *  can differ: x a `var` / `let` / function / class the module assigns, a `let` / `const` / class declared after the
 *  statement (its dead zone), or, in unchecked code, a name the module does not declare (a global, or nothing). An import,
 *  an enum, a namespace and a binding nothing assigns stay aliases. */
export function rewriteDefaultExportedBindings(source: ts.SourceFile, untyped: boolean): string | undefined {
  if (!/\bexport\s+default\s+[A-Za-z_$\\]/.test(source.text)) return undefined;
  const fileName = source.fileName;
  const unchecked = untyped || /\.(c|m)?jsx?$/.test(fileName) || /^\s*(\/\/[^\n]*\n\s*)*\/\/\s*@ts-nocheck\b/.test(source.text);
  const exports = source.statements.filter((s): s is ts.ExportAssignment => ts.isExportAssignment(s) && !s.isExportEquals && ts.isIdentifier(s.expression));
  if (exports.length === 0) return undefined;
  const sf = withParents(source);
  const scopes = collectScopes(sf);
  let assigned: Set<ts.Node> | undefined;
  const isAssigned = (d: ts.Node): boolean => {
    if (!assigned) {
      assigned = new Set();
      for (const id of assignedIdentifiers(sf)) {
        const target = resolve(id, scopes);
        // a `var` / `let` declaration's own initializer is no assignment of it
        if (target && !(ts.isVariableDeclaration(target) && target.name === id)) assigned.add(target);
      }
    }
    return assigned.has(d);
  };
  const edits: Edit[] = [];
  for (const st of exports) {
    const id = st.expression as ts.Identifier;
    const d = resolve(id, scopes);
    let rewrite: boolean;
    if (d === undefined) rewrite = unchecked;
    else if (ts.isVariableDeclaration(d)) {
      const list = d.parent as ts.VariableDeclarationList;
      const isConst = (list.flags & ts.NodeFlags.Const) !== 0 && (list.flags & ts.NodeFlags.Using) === 0;
      const lexical = (list.flags & ts.NodeFlags.BlockScoped) !== 0;
      rewrite = (!isConst && isAssigned(d)) || (lexical && d.getStart(sf) > st.getStart(sf));
    } else if (ts.isFunctionDeclaration(d)) rewrite = d.body !== undefined && isAssigned(d);
    else if (ts.isClassDeclaration(d)) rewrite = isAssigned(d) || d.getStart(sf) > st.getStart(sf);
    else rewrite = false;
    if (!rewrite) continue;
    const local = "__garnet_default_export";
    edits.push({ pos: st.getStart(sf), end: st.end, text: `const ${local} = ${id.text}; export default ${local};` });
  }
  if (edits.length === 0) return undefined;
  let text = sf.text;
  for (const e of edits.sort((a, b) => b.pos - a.pos)) text = text.slice(0, e.pos) + e.text + text.slice(e.end);
  return text;
}
