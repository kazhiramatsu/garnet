// A number out of JSON is written as any number is.
function main(): void {
  const a: any[] = [-2.53, 2.53, 2.5e73, 0.1, 0.30000000000000004, 1e21, 123456789.123];
  for (const x of a) console.log(String(x), JSON.stringify(x), JSON.stringify([x]), `${x}`, x);
  console.log(JSON.stringify({ a: -2.53 }), JSON.stringify(JSON.parse("[-2.53]")), JSON.stringify(JSON.parse("-2.53")), JSON.parse("-2.53"), JSON.parse("[-2.53]")[0], JSON.parse("2.53"));
  console.log(JSON.stringify(JSON.parse("{\"a\":[-2.53]}")));
}
main();
export {};
