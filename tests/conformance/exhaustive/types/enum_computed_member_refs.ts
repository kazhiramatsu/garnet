// An enum's computed member that names another member (`V = U * 3`) reads it off the enum object, as TypeScript's
// output does, and a computed numeric member has its reverse mapping (`R[R["V"] = ...] = "V"`). The member read as no
// binding (0) and the mapping was missing (on main before Session 374 as well). Session 374's review.
enum R { P = 10, U = "u".length, V = U * 3, W = P + U, X = V << 1 }
console.log(Object.keys(R).join(","));
console.log(R[1], R[3], R[11], R[6], R.U, R.V, R.W, R.X);
function inner(): string {
  enum Local { A = "ab".length, B = A * A, C = B + 1 }
  return [Local.A, Local.B, Local.C, Local[4], Object.keys(Local).length].join(" ");
}
console.log(inner());
