#!/usr/bin/env python3
# A differential fuzzer for what is concluded of a local from its assignments: parameters written on some paths only,
# loops that move their counter or their bound before they use it, values a `catch` binds, remainders by constants of
# sums that stay below twice the divisor or do not. The expressions are gen_numbers.py's.
import random, sys
from gen_numbers import BIN, CMP, CONSTS, expr
INTS = ["0", "1", "2", "3", "5", "7", "9", "10", "12", "31", "100", "1000"]
MODS = ["2", "3", "5", "7", "10", "12", "100", "1000", "1009", "65536", "1000007"]
class Body:
    def __init__(self, r, names):
        self.r, self.names, self.n, self.fuel = r, list(names), 0, r.randint(5, 12)
    def new(self):
        self.n += 1
        return f"v{self.n}"
    def value(self, scope):
        r = self.r
        k = r.random()
        if k < 0.30: return r.choice(INTS + ["-1", "-0", "0.5", "2.75"])
        if k < 0.60: return f"({self.small(scope)} {r.choice(['+', '-', '*'])} {self.small(scope)}) % {r.choice(MODS)}"
        if k < 0.75: return f"{self.small(scope)} {r.choice(['+', '-', '*', '/', '%', '|', '&', '>>', '<<'])} {self.small(scope)}"
        return expr(r, scope, 2, [])
    def small(self, scope):
        r = self.r
        if r.random() < 0.25: return r.choice(INTS)
        x = r.choice(scope)
        return x if r.random() < 0.6 else f"({x} % {r.choice(MODS)})"
    def cond(self, scope):
        r = self.r
        return f"({r.choice(scope)} as number) {r.choice(CMP)} {r.choice(INTS + scope)}"
    def block(self, scope, writable, depth):
        r, out, scope = self.r, [], list(scope)
        for _ in range(r.randint(1, 4)):
            if self.fuel <= 0: break
            self.fuel -= 1
            k = r.random()
            if k < 0.22:
                v = self.new(); mutable = r.random() < 0.6
                out.append(f"{'let' if mutable else 'const'} {v}: number = {self.value(scope)};")
                scope.append(v)
                if mutable: writable = writable + [v]
            elif k < 0.46 and writable:
                out.append(f"{r.choice(writable)} = {self.value(scope)};")
            elif k < 0.70 and writable:
                out.append(f"if ({self.cond(scope)}) {r.choice(writable)} = {self.value(scope)};" if r.random() < 0.6 or depth == 0
                           else f"if ({self.cond(scope)}) {{ {self.block(scope, writable, depth - 1)} }} else {{ {self.block(scope, writable, depth - 1)} }}")
            elif k < 0.90 and depth > 0:
                out.append(self.loop(scope, writable, depth - 1))
            elif depth > 0:
                e = self.new()
                body = f"if ({self.cond(scope + [e])}) {e} = {r.choice(INTS)}; {self.block(scope + [e], writable, depth - 1)}"
                out.append(f"try {{ if ({self.cond(scope)}) throw {self.value(scope)}; }} catch ({e}: any) {{ {body} note({e}); }}")
            out.append(f"note({r.choice(scope)});" if r.random() < 0.4 else "")
        return " ".join(x for x in out if x)
    def loop(self, scope, writable, depth):
        r, i, n = self.r, self.new(), self.new()
        bound = r.choice(["xs.length", r.choice(["5", "11", "40"]), f"Math.min(60, Math.abs({r.choice(scope)}) | 0)"])
        inner = scope + [i, n]
        step = f"{i} = {i} + {r.choice(['1', '1', '2', '7', '33'])};"
        use = f"acc = acc + ({n} - {i}) % {r.choice(MODS)};"
        move = f"{n} = {n} - {r.choice(['1', '3', '9'])};"
        parts = [use, self.block(inner, writable + ["acc"], depth), step]
        if r.random() < 0.4: parts.insert(r.randint(0, 3), move)
        if r.random() < 0.5: parts.append(use)
        if r.random() < 0.3: r.shuffle(parts)
        cond = f"{i} {r.choice(['<', '<', '<='])} {n}" + (f" || {i} < 3" if r.random() < 0.15 else "")
        # a step inside a `continue`d path is not made: the guard ends what would not end
        return f"let {i} = 0, {n} = {bound}; while ({cond}) {{ if (--fuel < 0) break; {' '.join(parts)} }}"
def program(seed):
    r = random.Random(seed)
    out = ["let fuel = 4000; let trace = \"\"; let acc0 = 0;",
           "function note(x: number): void { if (trace.length < 400) trace += (Object.is(x, -0) ? \"-0\" : String(x)) + \" \"; }"]
    calls = []
    for f in range(r.randint(2, 5)):
        ps = [f"p{j}" for j in range(r.randint(1, 3))]
        b = Body(r, ps)
        text = b.block(ps + ["acc"], ps + ["acc"], 3)
        sig = ", ".join(p + ": number" for p in ps)
        shape = r.random()
        if shape < 0.7:
            out.append(f"function f{f}({sig}, xs: number[]): number {{ let acc = 0; {text} note(acc); return {r.choice(ps)} + acc; }}")
        elif shape < 0.85:
            out.append(f"const f{f} = ({sig}, xs: number[]): number => {{ let acc = 0.5; {text} note(acc); return acc - {r.choice(ps)}; }};")
        else:
            out.append(f"class C{f} {{ m({sig}, xs: number[]): number {{ let acc = 0; {text} note(acc); return {r.choice(ps)} * 2 + acc; }} }} const o{f} = new C{f}(); const f{f} = ({sig}, xs: number[]): number => o{f}.m({', '.join(ps)}, xs);")
        whole = r.random() < 0.4      # every call with integers: the integer entry; else a fraction among them
        for _ in range(r.randint(1, 3)):
            args = [r.choice(INTS if whole else INTS + ["0.75", "-0.5", "2.25", "-3", "-0"]) for _ in ps]
            calls.append(f"fuel = 4000; trace = \"\"; console.log(\"f{f}\", f{f}({', '.join(args)}, new Array({r.choice(['0', '3', '17', '50'])}).fill(1)), trace);")
    return "\n".join(out + calls) + "\n"
if __name__ == "__main__":
    print(program(int(sys.argv[1])), end="")
