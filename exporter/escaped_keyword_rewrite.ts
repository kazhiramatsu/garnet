// A class element named by an escaped contextual keyword (`s\u0065t`, `stati\u{63}`, `g\u0065t`, `\u0061sync`,
// `accessor` spelled with an escape) and ended by a line break: JavaScript reads a field of that name (a keyword written
// with an escape is no keyword, and ASI ends the field at the line break), TypeScript's parser the modifier or the
// accessor keyword, so the element after it changes meaning. A source rewrite before the program is built spells such a
// name as a string (`"set"`), which both read as the field. A name not followed by a line break is left as it is: it is
// the early error TypeScript reports (`g\u0065t a() {}`).
import * as ts from "typescript";

const CONTEXTUAL = new Set(["get", "set", "static", "async", "accessor"]);

export function rewriteEscapedKeywordMembers(source: ts.SourceFile): string | undefined {
  if (!/\\u/.test(source.text) || !/\bclass\b/.test(source.text)) return undefined;
  const text = source.text;
  const sf = ts.createSourceFile(source.fileName, text, source.languageVersion, true);
  const edits: { pos: number; end: number; text: string }[] = [];
  const visitClass = (c: ts.ClassLikeDeclaration): void => {
    // the class body, between its braces
    const start = c.members.pos, length = c.end - 1 - c.members.pos;
    const scanner = ts.createScanner(sf.languageVersion, true, sf.languageVariant, text, undefined, start, length);
    let depth = 0;
    let prev: ts.SyntaxKind = ts.SyntaxKind.OpenBraceToken;
    let prevIsUnescapedStatic = false;
    for (let tok = scanner.scan(); tok !== ts.SyntaxKind.EndOfFileToken; tok = scanner.scan()) {
      const at = scanner.getTokenStart(), raw = scanner.getTokenText(), value = scanner.getTokenValue();
      if (tok === ts.SyntaxKind.OpenBraceToken) depth++;
      else if (tok === ts.SyntaxKind.CloseBraceToken) depth--;
      else if (depth === 0 && raw.includes("\\") && CONTEXTUAL.has(value) &&
               (prev === ts.SyntaxKind.OpenBraceToken || prev === ts.SyntaxKind.SemicolonToken || prev === ts.SyntaxKind.CloseBraceToken || prevIsUnescapedStatic)) {
        // a line break after it (a comment may stand between), or the body's end: the field ends there
        const breakAfter = scanner.lookAhead(() => scanner.scan() === ts.SyntaxKind.EndOfFileToken || scanner.hasPrecedingLineBreak());
        if (breakAfter) edits.push({ pos: at, end: at + raw.length, text: JSON.stringify(value) });
      }
      prevIsUnescapedStatic = depth === 0 && tok === ts.SyntaxKind.StaticKeyword && !raw.includes("\\");
      if (depth === 0) prev = tok;
    }
  };
  const visit = (n: ts.Node): void => {
    if (ts.isClassDeclaration(n) || ts.isClassExpression(n)) visitClass(n);
    ts.forEachChild(n, visit);
  };
  visit(sf);
  if (edits.length === 0) return undefined;
  let out = text;
  for (const e of edits.sort((a, b) => b.pos - a.pos)) out = out.slice(0, e.pos) + e.text + out.slice(e.end);
  return out;
}
