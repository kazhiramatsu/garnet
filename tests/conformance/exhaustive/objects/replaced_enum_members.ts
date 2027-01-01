// A member of an enum or of a namespace that the program stores into through a cast: `E.A` answered the value of its
// declaration, `N.f()` ran the declared function (silently). Session 382.
const t = (n: string, f: () => unknown): void => { try { console.log(n, f()); } catch (e) { console.log(n, (e as Error).name, (e as Error).message); } };
enum E { A, B, C = 7, S = "s" }
enum F { A, B }
namespace N { export function f(): string { return "f"; } export function g(): string { return f(); } export function num(): number { return 1; } export const k = 3; export enum I { X = 1 } export namespace M { export function d(): string { return "d"; } } }
t("before", () => [E.A, E.B, E.S, F.A, N.f(), N.num() + 1, N.I.X, N.M.d()].join());
(E as any).A = 5; t("cast", () => [E.A, E["A"], E.A + 1, E.A === (5 as E), E.B, Object.keys(E).join()].join());
const alias: any = E; alias.B = "text"; t("alias", () => [E.B, (E.B as number) + 1, typeof E.B].join());
Object.assign(E, { S: "assigned" }); Object.defineProperty(E, "C", { value: 70 }); t("library", () => [E.S, E.C + 1].join());
t("switch", () => { const pick = (e: number): string => { switch (e) { case E.A: return "a"; case E.C: return "c"; default: return "other"; } }; return [pick(0), pick(5), pick(70), pick(7)].join(); });
(N as any).f = () => "mock"; t("namespace", () => [N.f(), N.g()].join());
(N as any).num = () => "text"; t("number", () => [N.num(), N.num() + 1].join());
function put(o: any, k: string, v: unknown): void { o[k] = v; } put(F, "A", 9); t("by key", () => [F.A, F.B].join());
put(N.M, "d", () => "D"); (N.I as any).X = 4; t("inner", () => [N.M.d(), N.I.X].join());
export {};
