const t = new EventTarget(), o: unknown[] = [];
const f = (): void => { o.push("f"); };
t.addEventListener("x", f); t.addEventListener("x", f);
t.addEventListener("x", { handleEvent(e: Event) { o.push("h" + e.type, this !== undefined); } });
t.addEventListener("x", function (this: unknown, e: Event) { o.push(this === t, e.target === t, e.currentTarget === t, e.eventPhase, e.composedPath().length); }, { once: true });
const e = new Event("x", { bubbles: true });
console.log(t.dispatchEvent(e), o.join(), e.target === t, e.currentTarget, e.eventPhase, e.composedPath().length);
t.dispatchEvent(e); console.log(o.join());
t.removeEventListener("x", f); o.length = 0; t.dispatchEvent(new Event("x")); console.log(o.join());
const c = new Event("x", { cancelable: true }), t2 = new EventTarget();
t2.addEventListener("x", (e) => { e.preventDefault(); e.stopImmediatePropagation(); }); t2.addEventListener("x", () => console.log("no"));
console.log(t2.dispatchEvent(c), c.defaultPrevented, c.returnValue, c.cancelBubble, c.timeStamp > 0, c.bubbles, c.composed, c.isTrusted, c.srcElement === t2);
const p = new Event("x", { cancelable: true }), t3 = new EventTarget();
t3.addEventListener("x", (e) => { e.preventDefault(); }, { passive: true }); console.log(t3.dispatchEvent(p), p.defaultPrevented);
const s = new AbortController(), t4 = new EventTarget();
t4.addEventListener("x", () => console.log("sig"), { signal: s.signal }); t4.dispatchEvent(new Event("x")); s.abort(); t4.dispatchEvent(new Event("x"));
console.log(AbortSignal.any([]).aborted, s.signal.reason.code, s.signal.reason.constructor.name, EventTarget.length, Event.length, AbortController.length, AbortSignal.any.length, AbortSignal.timeout.length, EventTarget.prototype.dispatchEvent.length);
let n = 0; const t5 = new EventTarget();
t5.addEventListener("x", () => { n++; t5.addEventListener("x", () => { n += 10; }); }); t5.addEventListener("x", () => { n += 100; }); t5.dispatchEvent(new Event("x")); console.log(n);
const ev = new CustomEvent("c", { detail: 5 }); console.log(ev.detail, String(ev), ev instanceof Event, new CustomEvent("d").detail);
const ac = new AbortController(); ac.signal.onabort = () => {}; console.log(ac.signal, [ac], { a: { b: { c: ac.signal } } }, new EventTarget());
for (const g of [() => new (Event as any)(), () => new (AbortSignal as any)(), () => new EventTarget().dispatchEvent({} as any), () => new EventTarget().addEventListener("a", 5 as any), () => (new EventTarget() as any).addEventListener("a"), () => AbortSignal.timeout(-1), () => AbortSignal.timeout("5" as any), () => AbortSignal.any([1 as any]), () => AbortSignal.any(5 as any), () => new EventTarget().addEventListener("a", () => {}, { signal: 5 as any }), () => new AbortController().signal.onabort, () => new Event("q", 5 as any), () => new Request("http://a/", { signal: {} as any })])
  try { console.log("ok", g()); } catch (x) { console.log((x as Error).name, (x as { code?: string }).code, (x as Error).message); }
class Bus extends EventTarget { count = 0; emit(k: string): boolean { this.count++; return this.dispatchEvent(new Event(k)); } }
const b = new Bus(); b.addEventListener("k", (e) => console.log("bus", e.type, (e.target as Bus).count, b instanceof EventTarget)); console.log(b.emit("k"));
const a1 = new AbortController(), a2 = new AbortController(), log: string[] = [];
const any1 = AbortSignal.any([a1.signal, a2.signal]), any2 = AbortSignal.any([any1]);
any1.addEventListener("abort", () => log.push("any1")); any2.addEventListener("abort", () => log.push("any2")); a2.signal.addEventListener("abort", () => log.push("a2 " + any2.aborted)); a2.abort(7); console.log(log.join(), any2.reason, AbortSignal.any([any2]).reason);
ac.abort(); console.log(ac.signal.reason.message, `${ac.signal.reason}`);
new EventTarget().dispatchEvent(new Event("z"));
// a custom inspect function: what is left of the depth, and the depth that was asked for
class Deep { [Symbol.for("nodejs.util.inspect.custom")](depth: number, options: { depth: number }): string { return `Deep(${depth}, ${options.depth})`; } }
console.log(new Deep(), [new Deep()], { a: { b: new Deep() } });
export {};
