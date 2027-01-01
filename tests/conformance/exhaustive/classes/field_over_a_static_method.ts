// @oracle esnext
// A static field of a subclass over a static method, a static field and a static accessor.
class A { static m(): string { return "A.m"; } static go(): string { return this.m() + A.m(); } } class B extends A { static m = (): string => "B.m"; } console.log(A.go(), B.go(), B.m());
class A2 { static v = "A2"; static go(): string { return this.v; } } class B2 extends A2 { static v = "B2"; } class C2 extends B2 { } console.log(A2.go(), B2.go(), C2.go()); A2.v = "x"; C2.v = "c"; console.log(A2.go(), B2.go(), C2.go());
class A3 { static get v(): string { return "A3"; } static go(): string { return this.v; } } class B3 extends A3 { static v = "B3"; } console.log(A3.go(), B3.go());
const K = class { m(): string { return "K"; } go(): string { return this.m(); } }; class K2 extends K { m = (): string => "K2"; } class K3 extends K { m(): string { return "K3"; } } console.log(new K().go(), new K2().go(), new K3().go());
