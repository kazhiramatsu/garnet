/**
 * What a checker of types has proved of the program, for the places where garnet takes a type for a fact
 * (docs/type_proofs_design.md).
 *
 * A parameter typed with a class and the receiver of a resolved call are read through the class's layout without
 * a test. TypeScript lets another class's instance stand there (an array written through an alias, a parameter
 * that an override narrows, a cast that is wrong for a value), and the read is a wrong value then. touchstone
 * (https://github.com/kazhiramatsu/touchstone) follows the values themselves: `touchstone check --json ENTRY`
 * says of each such place whether something else can stand there. With its answer in TSAOT_TYPE_PROOFS a type is
 * believed where it is proved, and tested everywhere else.
 *
 * The answer is about the files it was made for: their digests are held against the files that are compiled.
 */
import * as ts from "typescript";
import * as fs from "fs";
import * as path from "path";
import { createHash } from "crypto";
import { isOwnLibrary } from "./class_extract";

const FORMAT = "touchstone check 1";
interface Goal { at: string; kind: string; name: string; verdict: string }
interface Answer {
  format?: string; file: string; status: string; fault?: string; first?: boolean;
  library: boolean; tested: boolean; classes: boolean;
  files: { file: string; bytes: number; sha256: string }[]; goals: Goal[];
}

function refuse(why: string): never {
  console.error(`TSAOT_TYPE_PROOFS: ${why}`);
  process.exit(2);
}

export class TypeProofs {
  /** By the file: what is said of a place there, by its line, its column, its kind and its name. */
  private readonly said = new Map<string, Map<string, boolean>>();
  /** The text that each file had, or undefined where the answer names no such file. */
  private readonly same = new Map<ts.SourceFile, Map<string, boolean> | undefined>();
  /** How many places were asked for, and how many of them are proved. */
  asked = 0;
  proved = 0;

  static fromEnv(): TypeProofs | undefined {
    const file = process.env.TSAOT_TYPE_PROOFS;
    return file ? new TypeProofs(file) : undefined;
  }

  constructor(file: string) {
    let all: Answer[];
    try { all = JSON.parse(fs.readFileSync(file, "utf8")) as Answer[]; } catch (e) { refuse(`${file}: ${(e as Error).message}`); }
    if (!Array.isArray(all) || all.length !== 1) refuse(`${file} has to hold the answer for one program`);
    const [a] = all;
    if (a.format !== FORMAT) refuse(`${file} is in the format ${JSON.stringify(a.format)}, not in ${JSON.stringify(FORMAT)}`);
    // each of these holds of another program than this one, or only as long as something else does
    if (a.library) refuse("made with --library: it holds as long as whoever calls the module keeps to its types");
    if (a.tested) refuse("made with --tested-casts: it holds of the program with those tests in it (--write), and that is the one to ask about");
    if (a.first) refuse("made with --first: it leaves out what comes of the first wrong value");
    if (a.status === "cannot tell") refuse(`no answer for ${a.file}${a.fault ? `: ${a.fault}` : ""}`);
    // (a name that is not absolute is seen from the answer's own folder)
    const entry = path.resolve(path.dirname(file), a.file), folder = path.dirname(entry);
    for (const f of a.files) {
      const name = path.resolve(folder, f.file);
      const now = fs.existsSync(name) ? createHash("sha256").update(fs.readFileSync(name)).digest("hex") : undefined;
      if (now !== f.sha256) refuse(`${name} ${now === undefined ? "is not there" : "has changed since"}`);
      this.said.set(name, new Map());
    }
    for (const g of a.goals) {
      // `file:line:column`, or without the file where the program has one
      const m = /^(?:(.*):)?(\d+):(\d+)$/.exec(g.at);
      if (!m) refuse(`the place ${JSON.stringify(g.at)}`);
      const there = this.said.get(m[1] === undefined ? entry : path.resolve(folder, m[1]));
      if (!there) refuse(`the place ${JSON.stringify(g.at)} is in none of the files`);
      const k = `${m[2]}:${m[3]} ${g.kind} ${g.name}`;
      // (two places of one name are one here: both have to be proved)
      there.set(k, (g.verdict === "proved" || g.verdict === "unreached") && there.get(k) !== false);
    }
  }

  /** Is the value at `node` sure to be of the type it has there? Undefined for garnet's own library, whose types are its own business. */
  private holds(node: ts.Node, kind: string, name: string): boolean {
    const sf = node.getSourceFile();
    if (isOwnLibrary(sf)) return true;
    this.asked++;
    if (!this.same.has(sf)) {
      const there = this.said.get(path.resolve(sf.fileName));
      // (a rewrite moves what stands behind it: in such a file nothing is found by its place)
      this.same.set(sf, there && fs.readFileSync(sf.fileName, "utf8").replace(/^\uFEFF/, "") === sf.text ? there : undefined);
    }
    const { line, character } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
    const yes = this.same.get(sf)?.get(`${line + 1}:${character + 1} ${kind} ${name}`) === true;
    if (yes) this.proved++;
    return yes;
  }

  /** The variable or the parameter that `d` declares. */
  binding(d: ts.Node | undefined): boolean {
    if (!d || !(ts.isParameter(d) || ts.isVariableDeclaration(d)) || !ts.isIdentifier(d.name)) return false;
    return this.holds(d, ts.isParameter(d) ? "parameter" : "variable", d.name.text);
  }

  /** The object that is asked for `member`: `.m()`, `.x`, `.x =`. */
  receiver(e: ts.Expression, member: string): boolean {
    return e.kind === ts.SyntaxKind.ThisKeyword ? this.thisOf(e) : this.holds(e, "receiver", member);
  }

  /** `this`, where the expression stands. */
  private thisOf(e: ts.Node): boolean {
    let n: ts.Node = e.parent;
    while (!ts.isSourceFile(n) && !(ts.isFunctionLike(n) && !ts.isArrowFunction(n)) && !ts.isClassLike(n)) n = n.parent;
    return !ts.isSourceFile(n) && this.self(n);
  }

  /** `this` in a function, or in the initializers of a class's fields. */
  self(n: ts.Node): boolean { return this.holds(n, "this", "this"); }
}
