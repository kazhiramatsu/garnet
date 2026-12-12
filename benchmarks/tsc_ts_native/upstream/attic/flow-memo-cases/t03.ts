declare function mayThrow(): void;
export function f() {
  let y: string | number = "s";
  let x: string | number = 0;
  try {
    mayThrow();
    y = 1;
  } finally {
    x = y;
    const z0 = x;
    const z = x;
    x;
  }
  if (x === "s") {
  }
}
