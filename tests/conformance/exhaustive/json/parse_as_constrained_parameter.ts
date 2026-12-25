// A value out of JSON typed with a type parameter constrained to a class: the class's declarations say nothing about it.
class N { next: N | undefined }
const k = new N(); k.next = k;
function g<T extends N>(s: string): string { const n: T = JSON.parse(s); const x = n.next; return (x ? "yes " : "no ") + String(x); }
console.log(k.next === k, g(`{"next":""}`), g(`{"next":0}`), h(`{"next":""}`), h(`{"next":0}`));
function h<T extends N>(s: string) { const n: T = JSON.parse(s); const x = n.next; if (x) return 1; return 0; }
