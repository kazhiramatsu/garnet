// The Error constructors called without new: as functions, through call, Reflect.apply and as a callback.
function main(): void {
  const E: any = TypeError; const e = E("x"); console.log(e instanceof TypeError, e instanceof Error, e.name, e.message, Object.prototype.toString.call(e));
  for (const C of [Error, RangeError, SyntaxError, EvalError, URIError, ReferenceError] as any[]) { const a = C("m", { cause: 3 }); console.log(C.name, a instanceof C, String(a), a.cause, a.constructor === C, Object.keys(a).length, "message" in a, a.hasOwnProperty("message")); }
  const Ag: any = AggregateError; const g = Ag([1, 2], "ms"); console.log(g instanceof AggregateError, g.errors, g.message);
  console.log((Error as any).call(null, "q").message, (Reflect.apply(Error as any, undefined, ["w"]) as any).message, ([1, 2].map(Error as any) as any[]).map(String));
}
main();
export {};
