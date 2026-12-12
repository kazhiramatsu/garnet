declare function mayThrow(): void;
declare function p(): boolean;
declare function q(): boolean;
declare function r(): boolean;
declare function show(v: never): void;
export function f() {
  let y: string | number = "s";
  let x: string | number | boolean = true;
  for (;;) {
    (() => {
      show(x);
    })();
    try {
      mayThrow();
      y = 1;
    } finally {
      if (p()) {
        x = y;
        if (q()) {}
        x;
        x;
      }
      x;
    }
    if (r()) break;
  }
}
