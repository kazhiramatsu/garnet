// Reading a captured binding observes intervening writes. A getter or a coercion
// still runs when its caller discards the result.
function identity(x: any) { return x; }
function exercise() {
    let value = 4;
    function read() { return value; }
    let calls = 0;
    const receiver = { get x() { calls++; return value; } };
    function property(o: any) { return o.x; }
    function addOne(x: any) { return x + 1; }
    const coercible = { valueOf() { calls++; return 8; } };
    console.log(identity(read()));
    value = 11;
    property(receiver);
    addOne(coercible);
    console.log(read(), property(receiver), addOne(coercible), calls);
}
exercise();
