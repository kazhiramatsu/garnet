// `export default x` keeps x's value where the statement stands (Session 371): a later assignment changes x, not the
// default; a function declaration's default (`export default function`) is the binding itself.
export let counter = 10;
export default counter;
counter = 11;
export function bump(): void { counter++; }
let label = "first";
export { label as named };
export function relabel(): void { label = "second"; }
