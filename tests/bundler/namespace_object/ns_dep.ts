export let live = 1;
export const fixed = "f";
let inner = [1];
export { inner as renamed };
export function bump() { live++; }
