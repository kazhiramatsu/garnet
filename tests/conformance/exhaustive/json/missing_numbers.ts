// A number that a file does not have, has as a text or as null: what reads it where it is kept, and what it is copied into.
interface Config { port: number; host: string; limits: { depth: number } }
const shown = (x: unknown): string => `${typeof x} ${String(x)}`;
const key = <T extends string>(k: T): T => k;
function read(text: string): Config { return JSON.parse(text) as Config; }
function take(n: number): string { return n === undefined ? "none" : `${n}`; }
function twice(n: number): number { return n * 2; }
class Server { port: number; constructor(port: number) { this.port = port; } }
function given(text: string): void {
  const c = read(text);
  const port = c.port;
  let later: number = c.port;
  if (port > 5) later = c.port;
  const copy = { port: c.port, named: c.host };
  const { port: p2 } = c;
  const all = [c.port, 1];
  const m = new Map<string, number>([["port", c.port]]);
  m.set("again", port);
  const made = new Server(c.port);
  console.log(shown(port), shown(later), shown(copy.port), shown(p2), shown(all[0]), shown(m.get("port")), shown(m.get("again")), shown(made.port));
  console.log(take(c.port), twice(c.port), take(port), c.port ?? 80, (c.port || 81), c.port === undefined, later ?? 82, made.port ?? 83);
  console.log(JSON.stringify(copy), c.port + 1, copy.port + 1, port + 1, later + 1);
  const pick = copy.port > 1 ? c.port : 7;
  console.log(shown(pick));
}
function told(text: string): void {
  const c = read(text);
  const copy = { port: c.port, items: [c.port] };
  const port = c.port;
  console.log(JSON.stringify(copy), copy.port + 1, copy.port === null, shown(copy.port), shown(copy.items[0]), copy.items[0] + 1, shown(port), port + 1);
}
given(key("{}")); given(key("{\"port\":8080}"));
told(key("{\"port\":\"80\"}")); told(key("{\"port\":null}"));
export {};
