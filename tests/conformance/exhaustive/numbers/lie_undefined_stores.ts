// undefined stored into a field typed number through an `any`: by a computed key, Object.assign, Reflect.set, defineProperty.
class P { x: number = 1; y: number = 2; z: number = 3; w: number = 4; show(): string { return `${this.x} ${typeof this.x} ${this.y} ${typeof this.y} ${this.z} ${typeof this.z} ${this.w} ${this.w === undefined}`; } }
function main() {
  const p = new P(); const ks = ["x", "y", "z"]; (p as any)[ks[0]] = undefined; Object.assign(p, { y: undefined }); Reflect.set(p, ks[2], undefined); Object.defineProperty(p, "w", { value: undefined, writable: true, enumerable: true, configurable: true });
  console.log(p.show()); console.log(p.x, p.y, p.z, p.w); console.log(JSON.stringify(p)); console.log(Object.values(p)); console.log(p.x + 1);
}
main();
