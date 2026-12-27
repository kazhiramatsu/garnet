// @oracle esnext
// What a method stored in a field without a value while super() ran is gone once the field is defined (it stayed, silently).
class Base { constructor() { this.init(); } init(): void { } }
class Der extends Base { list: number[] = [1]; late?: string; override init(): void { this.late = "set"; this.list = [9]; } }
const d = new Der(); console.log(d.late, d.list);
class Ctor extends Base { late?: string; other?: string; constructor() { super(); this.other = "o" + this.late; } override init(): void { this.late = "set"; } } console.log(new Ctor());
class Stored extends Base { late: string; constructor() { super(); this.late = "ctor"; } override init(): void { this.late = "init"; } } console.log(new Stored().late);
class Kept extends Base { declare late: string; override init(): void { this.late = "kept"; } } console.log(new Kept().late);
class Low extends Der { more?: string; override init(): void { super.init(); this.more = "m"; } } console.log(new Low().more, new Low().late);
const all: Reg[] = []; class Reg { constructor() { all.push(this); this.fill(); } fill(): void { } } class RegBelow extends Reg { v?: { n: number }; [k: string]: any; override fill(): void { ({ n: this.v } = { n: { n: 1 } }); } } console.log(new RegBelow().v, all.length);
class Init { made = this.make(); make(): string { return "base"; } } class InitBelow extends Init { from?: string; override make(): string { this.from = "make"; return "below"; } } const ib = new InitBelow(); console.log(ib.made, ib.from);
class Quiet { base = 1; constructor(readonly id: number) { this.base = id * 2; } } class QuietBelow extends Quiet { opt?: string; set(o: string): this { this.opt = o; return this; } } console.log(new QuietBelow(2), new QuietBelow(3).set("x"));
export {};
