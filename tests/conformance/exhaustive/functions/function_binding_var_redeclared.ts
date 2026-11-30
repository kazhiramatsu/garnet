// @ts-nocheck
// `var f = v` (or a `var` loop head, or a pattern) beside `function f` writes the declaration's binding: `f` is the function
// until the `var` statement runs, its value after (test262 S13_A19_T2); a `var` without an initializer leaves the function.
(function () {
  console.log(typeof __decl);
  var __decl = 1;
  console.log(__decl);
  function __decl() { return 1; }
})();
(function () {
  var seen = [];
  for (var it in { a: 1, b: 2 }) seen.push(it);
  function it() {}
  console.log(seen.join(), it);
  var [d1] = [5];
  function d1() {}
  console.log(d1);
  var untouched;
  function untouched() { return "fn"; }
  console.log(typeof untouched, untouched());
})();
