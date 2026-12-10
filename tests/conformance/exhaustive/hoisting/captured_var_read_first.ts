// @ts-nocheck
// A captured `var` read before its initializer runs is undefined, where the analysis gives its record field an
// integer representation (every store an integer), whose scalar started at 0 (Session 371, test262
// language/identifier-resolution/S10.2.2_A1_T3: a silent 0 in untyped programs, and in typed ones over `any`). A
// var TypeScript types as a number is that number's slot in a typed program (TypeScript assumes a closure runs
// after the var's initializer: 2454 only reports a direct read).
var x: any = 0;
function a() { function f() { return x; } return f(); var x: any = 1; }
function b() { var r = h(); var y: any = 1; function h() { return y; } return [r, y]; }
function c() { var g = () => y; var r = g(); var y: any = 2; return [r, g()]; }
function d() { var count: any = 0; function inc() { count++; } inc(); inc(); return count; }
function e(k) { for (var i = 0; i < 3; i++) { if (i) k.push(z); var z: any = i * 10; } return k; }
function f() { var t = g(); var w: any = 5; function g() { return typeof w; } return [t, w]; }
function g() { var n: any = 3; var m: any = n + 1; function k() { return n + m; } return k(); }
console.log(a(), b(), c(), d(), e([]), f(), g());
