declare function c(): boolean;
declare function q(): boolean;
declare function r(): boolean;
export function f() {
  let x: string | number = 0;
  for (;;) {
    if (c()) {
      x = ({ a: 1 }).a;
      if (q()) {}
      x;
      x;
    }
    x;
    if (r()) break;
  }
}
