// Event, CustomEvent, EventTarget, AbortSignal and AbortController: the DOM's events as Node has them
// (docs/web_fetch_api_design.md). A target has no parent, so an event has no phases; a listener's throw is an uncaught
// exception of a job of its own, and the listeners after it run.
import { codedError, codedTypeError, invalidArgType, outOfRange } from "../errors";
import { inspectValue } from "../internal/inspect";
import { performance } from "../perf_hooks";
import { queueMicrotask, setTimeout } from "../timers";
import { DOMException } from "./dom_exception";

interface InspectOptions { depth: number | null }
const inspected: unique symbol = Symbol.for("nodejs.util.inspect.custom") as never;
function shown(self: object, what: object, depth: number, options: InspectOptions): string {
  return `${self.constructor.name} ${inspectValue(what, { ...options, depth: options.depth === null ? null : options.depth - 1 })}`;
}
const missing = (names: string): TypeError => codedTypeError("ERR_MISSING_ARGS", `The ${names} must be specified`);
const wrongThis = (type: string): TypeError => codedTypeError("ERR_INVALID_THIS", `Value of "this" must be of type ${type}`);

interface EventState { target: EventTarget | null; dispatched: boolean; stopped: boolean; passive: boolean; trusted: boolean }
let stateOf: (e: Event) => EventState;
export interface EventInit { bubbles?: boolean; cancelable?: boolean; composed?: boolean }

export class Event {
  static readonly NONE = 0;
  static readonly CAPTURING_PHASE = 1;
  static readonly AT_TARGET = 2;
  static readonly BUBBLING_PHASE = 3;
  #type: string;
  #bubbles: boolean;
  #cancelable: boolean;
  readonly #composed: boolean;
  #defaultPrevented = false;
  #propagationStopped = false;
  readonly #timeStamp: number = performance.now();
  readonly #state: EventState = { target: null, dispatched: false, stopped: false, passive: false, trusted: false };
  static { stateOf = (e) => e.#state; }
  constructor(type: string, options: EventInit | null = null) {
    if (arguments.length === 0) throw missing("\"type\" argument");
    if (options !== null && (typeof options !== "object" || Array.isArray(options))) throw invalidArgType("options", "of type object", options);
    this.#bubbles = !!options?.bubbles;
    this.#cancelable = !!options?.cancelable;
    this.#composed = !!options?.composed;
    this.#type = `${type}`;
  }
  initEvent(type: string, bubbles: boolean = false, cancelable: boolean = false): void {
    if (arguments.length === 0) throw missing("\"type\" argument");
    if (this.#state.dispatched) return;
    this.#type = `${type}`;
    this.#bubbles = !!bubbles;
    this.#cancelable = !!cancelable;
  }
  stopImmediatePropagation(): void { this.stopPropagation(); this.#state.stopped = true; }
  stopPropagation(): void { this.#propagationStopped = true; }
  preventDefault(): void { if (this.#cancelable && !this.#state.passive) this.#defaultPrevented = true; }
  get target(): EventTarget | null { return this.#state.target; }
  get currentTarget(): EventTarget | null { return this.#state.dispatched ? this.#state.target : null; }
  get srcElement(): EventTarget | null { return this.#state.target; }
  get type(): string { return this.#type; }
  get cancelable(): boolean { return this.#cancelable; }
  get defaultPrevented(): boolean { return this.#cancelable && this.#defaultPrevented; }
  get timeStamp(): number { return this.#timeStamp; }
  composedPath(): EventTarget[] { const s = this.#state; return s.dispatched && s.target !== null ? [s.target] : []; }
  get returnValue(): boolean { return !this.#cancelable || !this.#defaultPrevented; }
  set returnValue(value: boolean) { if (!value) this.preventDefault(); }
  get bubbles(): boolean { return this.#bubbles; }
  get composed(): boolean { return this.#composed; }
  get eventPhase(): number { return this.#state.dispatched ? 2 : 0; }
  get cancelBubble(): boolean { return this.#propagationStopped; }
  set cancelBubble(value: boolean) { if (value) this.#propagationStopped = true; }
  get isTrusted(): boolean { return this.#state.trusted; }
  get [Symbol.toStringTag](): string { return "Event"; }
  [inspected](depth: number, options: InspectOptions): unknown {
    if (depth < 0) return this.constructor.name;
    return shown(this, { type: this.#type, defaultPrevented: this.#defaultPrevented, cancelable: this.#cancelable, timeStamp: this.#timeStamp }, depth, options);
  }
}

export class CustomEvent<T = unknown> extends Event {
  readonly #detail: T | null;
  constructor(type: string, options: (EventInit & { detail?: T }) | null = null) {
    if (arguments.length === 0) throw missing("\"type\" argument");
    super(type, options);
    this.#detail = options?.detail ?? null;
  }
  get detail(): T | null { return this.#detail; }
  override get [Symbol.toStringTag](): string { return "CustomEvent"; }
}

type Callback = (this: unknown, event: Event) => unknown;
export type EventListenerOrObject = Callback | { handleEvent?: Callback } | null | undefined;
export interface AddEventListenerOptions { once?: boolean; capture?: boolean; passive?: boolean; signal?: AbortSignal }

/** One listener of a type. They are a list, so that what is put in or taken out while an event goes through is seen as Node
 *  sees it: a listener added behind the last one is not called, one added behind another is. */
class Listener {
  next: Listener | undefined = undefined;
  previous: Listener | undefined;
  removed = false;
  readonly listener: EventListenerOrObject;
  readonly once: boolean;
  readonly capture: boolean;
  readonly passive: boolean;
  constructor(previous: Listener | undefined, listener: EventListenerOrObject, once: boolean, capture: boolean, passive: boolean) {
    if (previous !== undefined) previous.next = this;
    this.previous = previous;
    this.listener = listener;
    this.once = once;
    this.capture = capture;
    this.passive = passive;
  }
  remove(): void {
    if (this.previous !== undefined) this.previous.next = this.next;
    if (this.next !== undefined) this.next.previous = this.previous;
    this.removed = true;
  }
}
const uncaught = (error: unknown): void => queueMicrotask(() => { throw error; });

export class EventTarget {
  // (each type's list begins with one that stands for no listener)
  readonly #listeners = new Map<string, Listener>();
  addEventListener(type: string, listener: EventListenerOrObject, options?: AddEventListenerOptions | boolean | null): void {
    if (!(#listeners in this)) throw wrongThis("EventTarget");
    if (arguments.length < 2) throw missing("\"type\" and \"listener\" arguments");
    let once = false, capture = false, passive = false;
    if (typeof options === "boolean") capture = options;
    else if (options !== undefined && options !== null) {
      if (typeof options !== "object" && typeof options !== "function") throw invalidArgType("options", "of type object", options);
      once = Boolean(options.once); capture = Boolean(options.capture); passive = Boolean(options.passive);
      const signal = options.signal;
      if (signal !== undefined) {
        if (signal === null || typeof signal !== "object" || !("aborted" in signal)) throw invalidArgType("options.signal", "an instance of AbortSignal", signal);
        if (signal.aborted) return;
        signal.addEventListener("abort", () => { this.removeEventListener(type, listener, { capture }); }, { once: true });
      }
    }
    if (listener === undefined || listener === null) return;
    if (typeof listener !== "function" && typeof listener !== "object") throw invalidArgType("listener", "an instance of EventListener", listener);
    const name = `${type}`;
    let last = this.#listeners.get(name);
    if (last === undefined) this.#listeners.set(name, last = new Listener(undefined, undefined, false, false, false));
    while (last.next !== undefined) {
      last = last.next;
      if (last.listener === listener && last.capture === capture) return;
    }
    new Listener(last, listener, once, capture, passive);
  }
  removeEventListener(type: string, listener: EventListenerOrObject, options?: { capture?: boolean } | boolean | null): void {
    if (!(#listeners in this)) throw wrongThis("EventTarget");
    if (arguments.length < 2) throw missing("\"type\" and \"listener\" arguments");
    const capture = typeof options === "boolean" ? options : Boolean(options?.capture);
    for (let l = this.#listeners.get(`${type}`)?.next; l !== undefined; l = l.next)
      if (l.listener === listener && l.capture === capture) { l.remove(); return; }
  }
  dispatchEvent(event: Event): boolean {
    if (!(#listeners in this)) throw wrongThis("EventTarget");
    if (arguments.length < 1) throw missing("\"event\" argument");
    if (!(event instanceof Event)) throw invalidArgType("event", "an instance of Event", event);
    const state = stateOf(event);
    if (state.dispatched) throw codedError("ERR_EVENT_RECURSION", `The event "${event.type}" is already being dispatched`);
    state.target = this;
    state.dispatched = true;
    let l = this.#listeners.get(event.type)?.next;
    while (l !== undefined && (l.passive || !state.stopped)) {
      // (read before the call, which can take it out of the list or put another behind it)
      const next: Listener | undefined = l.next;
      if (!l.removed && !state.stopped) {
        if (l.once) l.remove();
        state.passive = l.passive;
        const of = l.listener;
        try {
          const result = (typeof of === "function" ? of.call(this, event) : of?.handleEvent?.call(of, event)) as { then?: unknown } | null | undefined;
          // (Node says so after the first listener)
          state.dispatched = false;
          const then = result?.then;
          if (typeof then === "function") then.call(result, undefined, uncaught);
        } catch (error) { uncaught(error); }
        state.passive = false;
      }
      l = next;
    }
    state.dispatched = false;
    return !event.defaultPrevented;
  }
  get [Symbol.toStringTag](): string { return "EventTarget"; }
  [inspected](depth: number, options: InspectOptions): unknown {
    return depth < 0 ? this.constructor.name : shown(this, {}, depth, options);
  }
}

const KEY = {};
const abortError = (): DOMException => new DOMException("This operation was aborted", "AbortError");
let abortSignal: (signal: AbortSignal, reason: unknown) => void;

export class AbortSignal extends EventTarget {
  #aborted = false;
  #reason: unknown = undefined;
  #onabort: unknown = null;
  #heard = false;
  /** the signals made of this one by `any`, and what such a one is made of */
  readonly #dependents = new Set<AbortSignal>();
  #sources: Set<AbortSignal> | undefined;
  constructor(key?: unknown) {
    if (key !== KEY) throw codedTypeError("ERR_ILLEGAL_CONSTRUCTOR", "Illegal constructor");
    super();
  }
  static {
    abortSignal = (signal, reason) => {
      if (signal.#aborted) return;
      signal.#aborted = true;
      signal.#reason = reason;
      const follow: AbortSignal[] = [];
      for (const s of signal.#dependents) if (!s.#aborted) { s.#aborted = true; s.#reason = reason; follow.push(s); }
      signal.#dependents.clear();
      for (const s of [signal, ...follow]) {
        const event = new Event("abort");
        stateOf(event).trusted = true;
        s.dispatchEvent(event);
      }
    };
  }
  get aborted(): boolean { if (!(#aborted in this)) throw wrongThis("AbortSignal"); return this.#aborted; }
  get reason(): unknown { if (!(#aborted in this)) throw wrongThis("AbortSignal"); return this.#reason; }
  throwIfAborted(): void { if (!(#aborted in this)) throw wrongThis("AbortSignal"); if (this.#aborted) throw this.#reason; }
  get onabort(): unknown { return this.#onabort ?? null; }
  set onabort(value: unknown) {
    // (its place among the listeners is where it was first set)
    this.#onabort = value;
    if (this.#heard) return;
    this.#heard = true;
    this.addEventListener("abort", (e) => { const f = this.#onabort; return typeof f === "function" ? f.call(this, e) : undefined; });
  }
  static abort(reason: unknown = abortError()): AbortSignal { const s = new AbortSignal(KEY); s.#aborted = true; s.#reason = reason; return s; }
  static timeout(delay: number): AbortSignal {
    if (typeof delay !== "number") throw invalidArgType("delay", "of type number", delay);
    if (!Number.isInteger(delay)) throw outOfRange("delay", "an integer", delay);
    if (delay < 0 || delay > 4294967295) throw outOfRange("delay", ">= 0 && <= 4294967295", delay);
    const signal = new AbortSignal(KEY);
    setTimeout(() => abortSignal(signal, new DOMException("The operation was aborted due to timeout", "TimeoutError")), delay).unref();
    return signal;
  }
  static any(signals: Iterable<AbortSignal>): AbortSignal {
    if (signals === null || typeof signals !== "object" || typeof signals[Symbol.iterator] !== "function")
      throw codedTypeError("ERR_INVALID_ARG_TYPE", "signals can not be converted to sequence.");
    const all = Array.from(signals);
    all.forEach((s, i) => { if (!(s instanceof AbortSignal)) throw invalidArgType(`signals[${i}]`, "an instance of AbortSignal", s); });
    const made = new AbortSignal(KEY), sources = made.#sources = new Set<AbortSignal>();
    for (const s of all) {
      if (s.#aborted) { made.#aborted = true; made.#reason = s.#reason; return made; }
      for (const from of s.#sources ?? [s]) { sources.add(from); from.#dependents.add(made); }
    }
    return made;
  }
  override get [Symbol.toStringTag](): string { return "AbortSignal"; }
  override [inspected](depth: number, options: InspectOptions): unknown {
    return depth < 0 ? `[${this.constructor.name}]` : shown(this, { aborted: this.#aborted }, depth, options);
  }
}

export class AbortController {
  #signal: AbortSignal | undefined;
  get signal(): AbortSignal { return this.#signal ??= new AbortSignal(KEY); }
  abort(reason: unknown = abortError()): void { abortSignal(this.#signal ??= new AbortSignal(KEY), reason); }
  get [Symbol.toStringTag](): string { return "AbortController"; }
  [inspected](depth: number, options: InspectOptions): unknown {
    return depth < 0 ? `[${this.constructor.name}]` : shown(this, { signal: this.signal }, depth, options);
  }
}
