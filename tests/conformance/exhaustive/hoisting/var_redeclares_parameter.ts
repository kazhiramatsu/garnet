// A `var` of a parameter's name, or of a function the scope declares, is that binding: its value stays where the
// hoisting set every var to undefined (Session 371, test262 language/function-code/S10.2.1_A5.2_T1; a silent
// undefined in typed and untyped programs).
function f1(x: number) { var x: number; return typeof x; }
function f2(x: any) { var x; return x; }
function f3(x: number) { var x = x + 1; return x; }
function f4(x: number) { if (false) { var x: number; } return x; }
function f5(x: number) { const g = () => x; var x: number; return g(); }
function f6() { function h() { return 1; } var h: any; return typeof h; }
function f7(x: number, y = x) { var x: number; return [x, y]; }
console.log(f1(1), f2(1), f3(1), f4(5), f5(7), f6(), f7(3));
