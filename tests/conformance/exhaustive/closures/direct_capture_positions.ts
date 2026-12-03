// A module context can travel around a recursive direct-call cycle even
// though its final use was an elided alias check. The same functions can
// also be entered through a closure, a method guard or a bound method.
const add = (a: number, b: number) => a + b;
function even(n: number): number {
    return n <= 0 ? add(10, n) : odd(n - 1);
}
function odd(n: number): number {
    return n <= 0 ? add(20, n) : even(n - 1);
}

function make(base: { value: number }) {
    return {
        bias: 1,
        read: function (this: { bias: number }, n: number): number {
            return this.bias + base.value + even(n);
        },
        rest: (...ns: number[]) => ns.length + base.value,
    };
}
function invoke(obj: { bias: number, read(n: number): number }, n: number) {
    return obj.read(n);
}
function main() {
    const a = make({ value: 7 }), b = make({ value: 30 });
    const callbacks = [even, odd];
    console.log(callbacks[0](4), callbacks[1](4), even(3));
    console.log(invoke(a, 2), invoke(b, 3));
    console.log(invoke({ bias: 90, read: a.read.bind(b) }, 1), a.rest(1, 2, 3), b.rest());
}
main();
