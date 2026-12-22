// garnet:shared — published graphs (docs/published_graphs_design.md).
//
// `publish(graph)` makes every object reachable from `graph` immutable and
// returns it: plain objects, arrays and class instances as `Object.freeze`
// does (writes throw in strict code), functions with the variables they
// capture, and Maps and Sets, whose `set`, `add`, `delete` and `clear` throw.
// A graph holding an ArrayBuffer, a typed array, a WeakMap, a WeakSet, a
// Promise or a Proxy is rejected with a TypeError before anything is frozen.
// Sharing is the implementation's: where the receiver of a `postMessage`
// shares memory with the sender (garnet's workers), a published graph is
// passed by reference; elsewhere it is copied.
//
// This file is the garnet binding (the runtime's `__garnet`); under Node the
// same module name resolves to shared_node.ts, a polyfill with the same
// semantics (scripts/garnet_scheme_loader.mjs).

declare global {
  var __garnet: {
    publish(graph: unknown): unknown;
    isPublished(value: unknown): boolean;
    endSharedPhase?(youngMb?: number): void;
    youngBudget?(youngMb: number): void;
    sharesGraphs: boolean;
    sharesPostMessage?: boolean;
  };
}

/**
 * Detaches a shared worker from its published blocks for private work.
 * On an already private isolate this only requests the optional nursery
 * budget in MiB. Explicit GC environment settings have priority.
 */
export function endSharedPhase(youngMb?: number): void {
  if (__garnet.endSharedPhase !== undefined) __garnet.endSharedPhase(youngMb);
}

/**
 * Asks for a young generation of `youngMb` MiB on the calling isolate. A program whose objects mostly live
 * until it exits (a compiler that checks once) gains nothing from collecting them in between. Only raises the
 * budget, and changes nothing about what is shared; the environment's GC settings have priority.
 */
export function youngBudget(youngMb: number): void {
  if (__garnet.youngBudget !== undefined) __garnet.youngBudget(youngMb);
}

/** Makes the graph reachable from `graph` immutable and returns `graph`. */
export function publish<T>(graph: T): T {
  __garnet.publish(graph);
  return graph;
}

/** Whether `value` is a primitive or an object a `publish` has reached. */
export function isPublished(value: unknown): boolean {
  return __garnet.isPublished(value);
}

/** Whether posting a published graph to a worker shares it (garnet) or copies it (Node). */
export const sharesGraphs: boolean = __garnet.sharesGraphs;

/** Whether posting a published graph to an already-running worker shares it by reference (OS threads). */
export const sharesPostMessage: boolean = __garnet.sharesPostMessage === true;
