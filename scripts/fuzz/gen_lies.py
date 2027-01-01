#!/usr/bin/env python3
# A differential fuzzer for values behind the type number that are none: a string, null or a boolean that comes out of an
# `any`, or is stored through one. The programs are those of gen_absent.py, with such sources and stores among the others.
# (A store by a key and into a class that are both unknown, and an explicit `as number`, are TypeErrors by design: none here.)
import sys
from gen_absent import Gen, INTS, KEYS, program
LIES = ["wild.s", "wild.z", "wild.t", "wild.w", "wild[\"s\"]", "wild[key(0)]", "lie(\"7\")", "lie(null)", "lie(4)", "words[0]", "words[1]", "words[2]", "wild.n"]
class Lies(Gen):
    # (no `+` of two values that were added up before: strings would double)
    OPERATORS, ASSIGNMENTS = ["-", "*", "/", "%", "|", "&"], ["=", "=", "=", "-=", "??=", "||="]
    def source(self):
        return self.r.choice(LIES) if self.r.random() < 0.4 else super().source()
    def value(self, scope, depth=2):
        r = self.r
        if scope and r.random() < 0.12: return r.choice([f"({r.choice(scope)} + {r.choice(INTS)})", f"({r.choice(INTS)} + {r.choice(scope)})"])
        return super().value(scope, depth)
    def through(self, name, count):
        r = self.r
        if count == 1 and r.random() < 0.5: return f"words.map({name})[{r.randint(0, 3)}]"
        return f"({name} as any)({', '.join(r.choice(LIES) for _ in range(count))})"
    def extra(self, scope):
        r = self.r
        if r.random() > 0.25: return ""
        v = r.choice(LIES + scope)
        return r.choice([f"(holder as any).{r.choice(['p', 'q', 'late'])} = {v};", f"(holder as any)[\"q\"] = {v};", f"(rec as any)[\"{r.choice(KEYS[:3])}\"] = {v};", f"(xs as any)[{r.randint(0, 2)}] = {v};",
                         f"(map as any).set(\"{r.choice(KEYS[:3])}\", {v});", f"(pairs[{r.randint(0, 2)}] as any).a = {v};", f"Object.assign(holder, {{ q: {v} }});", f"rec.b = {v};", f"shared = {v};"])
FIRST = ["function lie(x: any): any { return x; } const wild: any = { s: \"5\", z: null, t: true, w: \"x\", n: 6, a: \"2\" }; const words: any[] = [\"3\", null, 1, \"y\"];"]
if __name__ == "__main__":
    print(program(int(sys.argv[1]), Lies, FIRST), end="")
