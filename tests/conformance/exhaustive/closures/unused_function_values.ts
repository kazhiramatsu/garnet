// Dropping unused module function values must preserve calls, the identity
// of observed functions, and side effects of unused initializers.
let events = "";
function direct(a: number, b: number) { return a + b; }
function unused() { return 19; }
function makeUnused() {
    events += "i";
    return () => unused();
}
const discarded = makeUnused();
export function visible(a: number, b: number) { return a * 10 + b; }
function Target() { return { hit: new.target === Target }; }
function directNewTarget() { return new.target === undefined; }
class Counter {
    constructor(public value: number) {}
    add(n: number) { return this.value + n; }
}
function main() {
    const args: [number, number] = [2, 3];
    const callbacks = [visible];
    console.log(events, direct(3, 4), visible(...args), callbacks[0] === visible);
    console.log(callbacks[0].name, callbacks[0].length, new (Target as any)().hit, directNewTarget());
    console.log(new Counter(7).add(5));
}
main();
