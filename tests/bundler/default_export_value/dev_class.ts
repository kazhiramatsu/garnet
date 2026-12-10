// @ts-nocheck
// a class the module reassigns: the default is the class as it was
class Shape { name() { return "shape"; } }
export default Shape;
export function replace() { Shape = class { name() { return "replaced"; } }; }
