// The same keyword slots and lengths as const, class and return. Also
// exercise the UTF-16 offset after a non-ASCII prefix and an escaped name.
const xxx9u = "😀", xxxhy = xxx9u, xxxx2c = xxxhy;
const \u0061lias = xxxx2c;
const 日本語 = alias;
class Holder {
  #xxx9u = 日本語;
  read() { return this.#xxx9u; }
}
const mismatch: number = new Holder().read();
