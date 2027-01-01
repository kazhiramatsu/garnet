#!/usr/bin/env python3
# A differential fuzzer for numbers that are not there: a key that a record does not have, an element past the end, a
# field without a value, an argument that is not given. Their types say number, the values are undefined, and they go
# through calls of every kind, fields, captured variables, arrays, maps and loops before something looks at them.
import random, sys
from gen_numbers import CMP
KEYS = ["a", "b", "c", "x", "y", "zz"]     # the last three are in no record
INTS = ["0", "1", "2", "3", "7", "-1", "-0", "0.5", "100"]
class Gen:
    OPERATORS, ASSIGNMENTS = ["+", "-", "*", "/", "%", "|", "&"], ["=", "=", "=", "+=", "-=", "??=", "||="]
    def __init__(self, r):
        self.r, self.n, self.fns, self.methods, self.fuel = r, 0, [], [], r.randint(10, 26)
    def new(self, p="v"):
        self.n += 1
        return f"{p}{self.n}"
    def source(self):      # a value that may be undefined
        r = self.r
        key = r.choice(KEYS)
        return r.choice([f"rec.{key}", f"rec[\"{key}\"]", f"rec[key({r.randint(0, 5)})]", f"xs[{r.randint(0, 5)}]", f"map.get(\"{key}\")!",
                         f"xs[xs.length - {r.randint(0, 6)}]", f"pairs[{r.randint(0, 2)}].{r.choice(['a', 'b'])}", f"xs.find((v) => v > {r.randint(0, 9)})!", "rec.a", f"holder.{r.choice(['p', 'q', 'late'])}", "shared"])
    def value(self, scope, depth=2):
        r = self.r
        k = r.random()
        if k < 0.12 or (not scope and k < 0.3): return r.choice(INTS)
        if k < 0.38 or not scope: return self.source()
        if k < 0.58 or depth == 0: return r.choice(scope)
        if k < 0.72: return self.call(scope, depth - 1)
        if k < 0.80: return f"({self.value(scope, depth - 1)} {r.choice(self.OPERATORS)} {self.value(scope, depth - 1)})"
        if k < 0.86: return f"({self.cond(scope, depth - 1)} ? {self.value(scope, depth - 1)} : {self.value(scope, depth - 1)})"
        if k < 0.90: return f"({r.choice(scope)} {r.choice(['??', '||', '&&'])} {self.value(scope, depth - 1)})"
        if k < 0.93: return f"{r.choice(['+', '-', '~'])}{r.choice(scope)}"
        if k < 0.95:      # handed to what hands it on, only counts with it, asks for it or has a value for it
            a, b = self.value(scope, depth - 1), self.value(scope, 0)
            return r.choice([f"same({a})", f"sum2({a}, {b})", f"pass2({a}, {b})", f"half({a}, {b})", f"given({a})", f"given({a}, {b})", f"asked(\"{r.choice(KEYS)}\", {b})", f"kept({a}, {b})"])
        if k < 0.96: return f"new {r.choice(['Early', 'Later'])}({self.value(scope, depth - 1)}).{r.choice(['n', 'k', 'n'])}"
        if k < 0.98: return f"{self.pair(scope, depth - 1)}.{r.choice(['a', 'b', 'sum()', 'swap().a'])}"
        return f"[{self.value(scope, depth - 1)}, {self.value(scope, depth - 1)}][{r.randint(0, 2)}]"
    def pair(self, scope, depth):      # an instance, another class's of the same members, or a literal
        r, a, b = self.r, self.value(scope, max(depth, 0)), self.value(scope, 0)
        return r.choice([f"new Pair({a}, {b})", f"new Pair({a}, {b})", f"new Twin({a}, {b})", f"asPair({{ a: {a}, b: {b}, sum() {{ return this.a + this.b; }}, swap() {{ return new Pair(this.b, this.a); }} }})"])
    def cond(self, scope, depth):      # (compared with `undefined` as it is, x is `never` behind the test, and `1 + x` a string)
        r = self.r
        x = r.choice(scope) if scope else self.source()
        if r.random() < 0.2:      # two fields beside one another
            i, j, a, b, op = r.randint(0, 2), r.randint(0, 2), r.choice("ab"), r.choice("ab"), r.choice(["===", "!=="])
            return r.choice([f"pairs[{i}].{a} {op} pairs[{j}].{b}", f"alike(pairs[{i}], {self.pair(scope, 0)})", f"holder.p {op} pairs[{i}].{a}"])
        return r.choice([f"({x} as number) {r.choice(CMP)} {r.choice(INTS)}", f"{x} === (undefined as unknown)", f"{x} == (null as unknown)", x, f"!{x}", f"{x} !== {self.value(scope, depth)}"])
    def call(self, scope, depth):
        r = self.r
        if not self.fns: return self.source()
        name, count, kind = r.choice(self.fns)
        args = ", ".join(self.value(scope, depth) for _ in range(count))
        if kind == "method": return f"{r.choice(['one', 'pick(' + str(r.randint(0, 1)) + ')'])}.{name}({args})"
        how = r.random()
        if how < 0.15 and self.through(name, count): return self.through(name, count)
        if how < 0.7: return f"{name}({args})"
        if how < 0.8: return f"{name}.call(null, {args})"
        if how < 0.9 and count == 1: return f"xs.map({name})[{r.randint(0, 3)}]"
        return f"apply{count}({name}, {args})"
    def through(self, name, count):      # a call through something else than the function's type
        return ""
    def extra(self, scope):              # a statement of another kind
        return ""
    def block(self, scope, writable, depth):
        r, out, scope, writable = self.r, [], list(scope), list(writable)
        for _ in range(r.randint(1, 4)):
            if self.fuel <= 0: break
            self.fuel -= 1
            k = r.random()
            if k < 0.30:
                v = self.new(); mutable = r.random() < 0.5
                out.append(f"{'let' if mutable else 'const'} {v}: number = {self.value(scope)};")
                scope.append(v)
                if mutable: writable.append(v)
            elif k < 0.48 and writable:
                out.append(f"{r.choice(writable)} {r.choice(self.ASSIGNMENTS)} {self.value(scope)};")
            elif k < 0.58 and writable:
                w = r.choice(writable)
                v = self.new(); out.append(f"const {v}: number = {w}{r.choice(['++', '--'])};"); scope.append(v)
            elif k < 0.68:
                out.append(f"{r.choice(['holder.p', 'holder.q', 'holder.late', 'shared', 'rec.b', 'xs[1]', f"pairs[{r.randint(0, 2)}].{r.choice(['a', 'b'])}"])} = {self.value(scope)};")
            elif k < 0.80 and depth > 0:
                fixed = [x for x in scope if x not in writable]      # (a test for undefined leaves `never` to assign to)
                out.append(f"if ({self.cond(fixed, 1)}) {{ {self.block(scope, writable, depth - 1)} }} else {{ {self.block(scope, writable, depth - 1)} }}")
            elif k < 0.90 and depth > 0:
                i = self.new("i")
                out.append(f"for (let {i} = 0; {i} < {r.randint(1, 5)}; {i}++) {{ {self.block(scope + [i], writable, depth - 1)} }}")
            elif k < 0.95 and depth > 0:
                v = self.new()
                out.append(f"for (const {v} of [{self.value(scope)}, {self.value(scope)}]) {{ note({v}); {self.block(scope + [v], writable, depth - 1)} }}")
            else:
                v = self.new("g")
                w = r.choice(writable) if writable else None
                out.append(f"const {v} = (): number => {'(' + w + ' = ' + self.value(scope, 1) + ')' if w and r.random() < 0.5 else self.value(scope, 1)}; note({v}());")
            more = self.extra(scope)
            if more: out.append(more)
            if r.random() < 0.6: out.append(f"note({self.value(scope, 1)});")
        return " ".join(out)
    def body(self, params):
        self.fuel = self.r.randint(4, 10)
        return f"if (--fuel < 0) return {self.r.choice(params + ['0'])}; {self.block(params, params, 2)} return {self.value(params)};"
def program(seed, kind=Gen, first=()):
    r = random.Random(seed)
    g = kind(r)
    out = ["let fuel = 3000; let trace = \"\";",
           "function note(x: number): void { if (trace.length < 600) trace += (Object.is(x, -0) ? \"-0\" : String(x)) + (typeof x === \"number\" ? \"\" : \"!\") + \" \"; }",
           "function same<T>(x: T): T { return x; }",
           "function sum2(a: number, b: number): number { return a * 2 + (b | 0); } function pass2(a: number, b: number): number { return sum2(b, a) - 1; }",
           "function half(a: number, b: number): number { return a > 0 ? a : b; } function given(a: number, b = 3): number { return half(b, a); }",
           "function kept(a: number, b: number): number { const h = half(a, b), i = half(b, a); return h - 1 > 1 ? i : h; }",
           "function asked(k: string, d: number): number { const v = map.get(k); if (v !== undefined) return half(v, d); let w = map.get(k) ?? d; w = half(d, w); return w; }",
           "function key(i: number): string { return [\"a\", \"b\", \"c\", \"x\", \"y\", \"zz\"][i]; }",
           "function apply1(f: (a: number) => number, a: number): number { return f(a); }",
           "function apply2(f: (a: number, b: number) => number, a: number, b: number): number { return f(a, b); }",
           "class Holder { p: number; q = 2; late!: number; constructor(p: number) { this.p = p; } }",
           "class Pair { a: number; b: number; constructor(a: number, b: number) { this.a = a; this.b = b; } sum(): number { return this.a + this.b; } swap(): Pair { return new Pair(this.b, this.a); } }",
           "class Twin { a: number; b: number; constructor(a: number, b: number) { this.a = a; this.b = b; } sum(): number { return this.a - this.b; } swap(): Pair { return new Twin(this.b, this.a); } }",
           "function asPair(p: Pair): Pair { return p; }",
           "function alike(p: Pair, q: Pair): boolean { const a = p.a, b = q.a; if (a !== b && (a === a || b === b)) return false; return p.b === q.b; }",
           "class Early { n: number; k = 2; constructor(n: number) { this.tell(); this.n = n; this.tell(); } tell(): void { note(this.n); note(this.k); } }",
           "class Later extends Early { m = 5; tell(): void { note(this.m); note(this.n + this.m); } }",
           "const rec: Record<string, number> = { a: 1, b: 2.5, c: -3 }; const xs: number[] = [4, 5, 6]; const map = new Map<string, number>([[\"a\", 8], [\"c\", 9]]);",
           "const holder = new Holder(rec.zz); let shared: number = 3;",
           "const pairs: Pair[] = [new Pair(1, 2), new Twin(0.5, 3), asPair({ a: 4, b: 5, sum() { return this.a * this.b; }, swap() { return new Pair(this.b, this.a); } })];"]
    out += first
    for f in range(r.randint(2, 5)):
        ps = [f"p{j}" for j in range(r.randint(1, 2))]
        sig = ", ".join(p + ": number" for p in ps)
        text = g.body(ps)
        kind = r.random()
        if kind < 0.45: out.append(f"function f{f}({sig}): number {{ {text} }}"); g.fns.append((f"f{f}", len(ps), "function"))
        elif kind < 0.65: out.append(f"const f{f} = ({sig}): number => {{ {text} }};"); g.fns.append((f"f{f}", len(ps), "function"))
        else: g.methods.append((f"m{f}", sig, len(ps), text, g.body(ps)))
        if g.methods and (r.random() < 0.5 or f == 1):
            m, msig, count, one, two = g.methods.pop()
            out.append(f"interface I{m} {{ {m}({msig}): number }} class A{m} implements I{m} {{ {m}({msig}): number {{ {one} }} }} class B{m} implements I{m} {{ {m}({msig}): number {{ {two} }} }}")
            out.append(f"const o{m}: I{m}[] = [new A{m}(), new B{m}()]; function f{m}({msig}): number {{ return o{m}[fuel & 1].{m}({', '.join('p' + str(j) for j in range(count))}); }}")
            g.fns.append((f"f{m}", count, "function"))
    for name, count, _ in g.fns:
        for _ in range(r.randint(1, 3)):
            args = ", ".join(r.choice(INTS + ["rec.zz", "xs[7]", "rec.a"]) for _ in range(count))
            out.append(f"fuel = 3000; trace = \"\"; note({name}({args})); console.log(\"{name}\", trace, holder, shared, rec, xs, pairs.map((p) => [p.a, p.b, p.sum()]));")
    return "\n".join(out) + "\n"
if __name__ == "__main__":
    print(program(int(sys.argv[1])), end="")
