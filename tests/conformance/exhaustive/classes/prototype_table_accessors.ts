// Install the setter first, then the getter, and keep both on the parent prototype.
class Gauge {
  reading = 0;
  set level(n: number) { this.reading = n; }
  describe(delta: number): number { return this.reading + delta; }
  get level(): number { return this.reading; }
  ["温度"](): number { return this.reading * 2; }
}
class ChildGauge extends Gauge {}
class GaugeError extends TypeError {}

const gauge = new ChildGauge();
const proto = Gauge.prototype;
const pair = Object.getOwnPropertyDescriptor(proto, "level")!;
const method = Object.getOwnPropertyDescriptor(proto, "describe")!;
console.log(Object.getOwnPropertyNames(proto).join(","));
console.log(pair.get!.name, pair.set!.name, pair.enumerable, pair.configurable);
console.log(method.value.name, method.value.length, method.writable, method.enumerable);
pair.set!.call(gauge, 9);
console.log(pair.get!.call(gauge), gauge.level, gauge.describe(3), gauge["温度"]());
console.log(Object.getPrototypeOf(ChildGauge.prototype) === proto,
            Object.getPrototypeOf(GaugeError.prototype) === TypeError.prototype);
