declare function mayThrow(): void;
declare function use(n: number): void;
declare function show(v: never): void;
export function f() {
  let y: string | number = "s";
  let x: string | number = 0;
  try {
    mayThrow();
    y = 1;
  } finally {
    x = y;
    const z = x;
    (() => {
      show(x);
    })();
  }
  use(x);
}
