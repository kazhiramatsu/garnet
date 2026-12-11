// As computed_member_through_own_instantiation.ts, in a class whose computed name reads a static of its own
// instance type: the missing properties of `Registry<string>` are listed, and a lookup by stale positions
// hands the message a property that is not there (an uncaught TypeError in the earlier base's patch 0016).
export {};
class Registry<T> {
  static readonly instance: Registry<unknown> = new Registry<unknown>();
  readonly id = 'registry' as const;
  [Registry.instance.id]: T | undefined = undefined;
  value: T | undefined = undefined;
}
declare const e: {};
const z: Registry<string> = e;
