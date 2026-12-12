declare function c(): boolean;
declare function q(): boolean;
declare function mayThrow(): void;
declare function fin(): void;
export function f() {
  let x: string | number = 0;
  x = ({ a: 1 }).a;
  if (q()) {}
  x;
  x;
  if (c()) {
  } else {
    try {
      mayThrow();
    } finally {
      fin();
    }
  }
  x;
}
