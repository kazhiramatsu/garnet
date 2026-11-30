// util.inspect's core: the runtime's formatter (runtime/inspect.c), which quotes a string as
// util.inspect does (console.log prints a string argument as it is).
import { host } from "../host";

export function inspectValue(value: unknown): string {
  return host.inspect(value);
}
