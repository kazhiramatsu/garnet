function summarize(...values: number[]): string {
  return `${values.length}:${values.join(",")}`;
}

function main(): void {
  const small = [2, 3];
  const sixteen = Array.from({ length: 16 }, (_, i) => i);
  console.log(summarize(...[]));
  console.log(summarize(1, ...small, 4, ...[]));
  console.log(summarize(...sixteen));
  console.log(summarize(...sixteen, 16));

  let lengthReads = 0;
  const source = Array.from({ length: 30 }, (_, i) => i + 1);
  const proxy = new Proxy(source, {
    get(target, key, receiver) {
      if (key === "length" && lengthReads++ === 0) return 5;
      return Reflect.get(target, key, receiver);
    },
  });
  const receiver = {
    prefix: "method",
    call(...values: number[]): string {
      return this.prefix + " " + summarize(...values);
    },
  };
  console.log(receiver.call(0, ...proxy, ...small, 33));
  console.log("length reads", lengthReads);
}

main();
