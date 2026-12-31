#!/usr/bin/env python3
# A differential fuzzer for numbers that are not there: a key that a record does not have, an element past the end, a
# field without a value, an argument that is not given. Their types say number, the values are undefined, and they go
# through calls of every kind, fields, captured variables, arrays, maps and loops before something looks at them.
import random, sys
from gen_numbers import CMP
KEYS = ["a", "b", "c", "x", "y", "zz"]     # the last three are in no record
INTS = ["0", "1", "2", "3", "7", "-1", "-0", "0.5", "100"]
class Gen:
    def __init__(self, r):
        self.r, self.n, self.fns, self.methods, self.fuel = r, 0, [], [], r.randint(10, 26)
    def new(self, p="v"):
        self.n += 1
        return f"{p}{self.n}"
    def source(self):      # a value that may be undefined
        r = self.r
        key = r.choice(KEYS)
        return r.choice([f"rec.{key}", f"rec[\"{key}\"]", f"rec[key({r.randint(0, 5)})]", f"xs[{r.randint(0, 5)}]", f"map.get(\"{key}\")!",
                         f"xs.at({r.randint(-5, 5)})!", f"xs.find((v) => v > {r.randint(0, 9)})!", "rec.a", f"holder.{r.choice(['p', 'q', 'late'])}", "shared"])
    def value(self, scope, depth=2):
        r = self.r
        k = r.random()
        if k < 0.12 or (not scope and k < 0.3): return r.choice(INTS)
        if k < 0.38 or not scope: return self.source()
        if k < 0.58 or depth == 0: return r.choice(scope)
        if k < 0.72: return self.call(scope, depth - 1)
        if k < 0.80: return f"({self.value(scope, depth - 1)} {r.choice(['+', '-', '*', '/', '%', '|', '&'])} {self.value(scope, depth - 1)})"
        if k < 0.86: return f"({self.cond(scope, depth - 1)} ? {self.value(scope, depth - 1)} : {self.value(scope, depth - 1)})"
        if k < 0.90: return f"({r.choice(scope)} {r.choice(['??', '||', '&&'])} {self.value(scope, depth - 1)})"
        if k < 0.93: return f"{r.choice(['+', '-', '~'])}{r.choice(scope)}"
        if k < 0.96: return f"same({self.value(scope, depth - 1)})"
        return f"[{self.value(scope, depth - 1)}, {self.value(scope, depth - 1)}][{r.randint(0, 2)}]"
    def cond(self, scope, depth):
        r = self.r
        x = r.choice(scope) if scope else self.source()
        return r.choice([f"({x} as number) {r.choice(CMP)} {r.choice(INTS)}", f"{x} === undefined", f"{x} == null", x, f"!{x}", f"{x} !== {self.value(scope, depth)}"])
    def call(self, scope, depth):
        r = self.r
        if not self.fns: return self.source()
        name, count, kind = r.choice(self.fns)
        args = ", ".join(self.value(scope, depth) for _ in range(count))
        if kind == "method": return f"{r.choice(['one', 'pick(' + str(r.randint(0, 1)) + ')'])}.{name}({args})"
        how = r.random()
        if how < 0.7: return f"{name}({args})"
        if how < 0.8: return f"{name}.call(null, {args})"
        if how < 0.9 and count == 1: return f"xs.map({name})[{r.randint(0, 3)}]"
        return f"apply{count}({name}, {args})"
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
                out.append(f"{r.choice(writable)} {r.choice(['=', '=', '=', '+=', '-=', '??=', '||='])} {self.value(scope)};")
            elif k < 0.58 and writable:
                w = r.choice(writable)
                v = self.new(); out.append(f"const {v}: number = {w}{r.choice(['++', '--'])};"); scope.append(v)
            elif k < 0.68:
                out.append(f"{r.choice(['holder.p', 'holder.q', 'holder.late', 'shared', 'rec.b', 'xs[1]'])} = {self.value(scope)};")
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
            if r.random() < 0.6: out.append(f"note({self.value(scope, 1)});")
        return " ".join(out)
    def body(self, params):
        self.fuel = self.r.randint(4, 10)
        return f"if (--fuel < 0) return {self.r.choice(params + ['0'])}; {self.block(params, params, 2)} return {self.value(params)};"
def program(seed):
    r = random.Random(seed)
    g = Gen(r)
    out = ["let fuel = 3000; let trace = \"\";",
           "function note(x: number): void { if (trace.length < 600) trace += (Object.is(x, -0) ? \"-0\" : String(x)) + (typeof x === \"number\" ? \"\" : \"!\") + \" \"; }",
           "function same<T>(x: T): T { return x; }",
           "function key(i: number): string { return [\"a\", \"b\", \"c\", \"x\", \"y\", \"zz\"][i]; }",
           "function apply1(f: (a: number) => number, a: number): number { return f(a); }",
           "function apply2(f: (a: number, b: number) => number, a: number, b: number): number { return f(a, b); }",
           "class Holder { p: number; q = 2; late!: number; constructor(p: number) { this.p = p; } }",
           "const rec: Record<string, number> = { a: 1, b: 2.5, c: -3 }; const xs: number[] = [4, 5, 6]; const map = new Map<string, number>([[\"a\", 8], [\"c\", 9]]);",
           "const holder = new Holder(rec.zz); let shared: number = 3;"]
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
            out.append(f"fuel = 3000; trace = \"\"; note({name}({args})); console.log(\"{name}\", trace, holder, shared, rec, xs);")
    return "\n".join(out) + "\n"
if __name__ == "__main__":
    print(program(int(sys.argv[1])), end="")
