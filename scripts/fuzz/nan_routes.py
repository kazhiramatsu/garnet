#!/usr/bin/env python3
# The ways by which something else than a number comes to where the types say number, each in a program of its own: what the
# compiler knows of such a place it knows of the whole program, so a second way beside it hides one that was forgotten (the
# table of nan_table.py has several in every program, and passed while 46 of 81 ways gave NaN). Every program reads the place
# in every way of READERS; docs/absent_numbers_design.md, "Checking it".
#   python3 scripts/fuzz/nan_routes.py --write DIRECTORY SHARD SHARDS
#   python3 scripts/fuzz/nan_routes.py --compare DIRECTORY        what Node and garnet answered (`*.v8`, `*.aot`)
#   python3 scripts/fuzz/nan_routes.py --blind DIRECTORY          the same where the ways were not looked for (TSAOT_LOOSE_CONTENTS=0): most
#                                                                 have to be wrong then, or the table would not see a way that is forgotten
#   python3 scripts/fuzz/nan_routes.py PLACE WAY                  prints one program
# scripts/fuzz/nan_table.sh routes runs them.
import glob, os, re, sys

# what is read, by `§`; it is a number 8 (or 9) before the way, and "5" (or what the way makes) after it
READERS = {
    "tested": "const v = §; if (v === undefined) return \"none\"; return `${v + 1}`;",
    "direct": "return `${§! + 1}`;",
    "variable": "let v = §!; v += 1; return `${v}`;",
    "increment": "let v = §!; v++; return `${v}`;",
    "type": "return typeof §;",
    "equal": "const v = §; return v === 5 ? \"number\" : v === 6 ? \"six\" : \"other\";",
    "argument": "return `${half(§!, -1)}`;",
    "result": "return `${given() + 1}`;",
    "array": "return [1].concat([§!]).join(\"+\");",
    "literal": "const o = { v: §! }; return `${o.v + 1}`;",
    "text": "return JSON.stringify({ v: § });",
    "switch": "switch (§) { case 5: return \"number\"; case undefined: return \"none\"; default: return \"other\"; }",
    "negative": "return `${-§!}`;",
    "method": "return §!.toFixed(1);",
    "condition": "const v = §; return v ? `${v + 1}` : \"nothing\";",
    "maximum": "return `${Math.max(§!, 2)}`;",
    "nullish": "const v = § ?? 0; return `${v + 1}`;",
    "sum": "let s = 0; for (const v of [§!, §!]) s += v; return `${s}`;",
}
# a place: what declares it, how it is read, the ways to it
RECORD_WAYS = {
    "set": "(m as any).a = \"5\";", "key": "const k: string = [\"a\"].join(\"\"); (m as any)[k] = \"5\";",
    "assign": "Object.assign(m, { a: \"5\" });", "assign_any": "Object.assign(m as any, { a: \"5\" });",
    "assign_text": "Object.assign(m, JSON.parse(\"{\\\"a\\\": \\\"5\\\"}\"));",
    "reflect": "Reflect.set(m, \"a\", \"5\");", "define": "Object.defineProperty(m, \"a\", { value: \"5\" });",
    "reflect_define": "Reflect.defineProperty(m, \"a\", { value: \"5\" });",
    "define_all": "Object.defineProperties(m, { a: { value: \"5\" } });",
    "getter": "Object.defineProperty(m, \"a\", { get() { return \"5\"; } });",
    "pattern": "({ x: (m as any).a } = { x: \"5\" });", "pattern_value": "({ x: m.a } = { x: \"5\" } as any);", "pattern_array": "[m.a] = [\"5\"] as any;",
    "plus": "(m as any).a += \"5\";", "or": "(m as any).a = 0; (m as any).a ||= \"5\";", "nullish": "(m as any).a = null; (m as any).a ??= \"5\";",
    "loop": "for ((m as any).a of [\"5\"]);", "loop_keys": "for ((m as any).a in { z: 1 });", "loop_value": "for (m.a of [\"5\"] as any[]);",
    "wide": "const q: { a: number | string } = m; q.a = \"5\";",
    "record": "const q = m as unknown as Record<string, unknown>; q[\"a\"] = \"5\";",
    "record_text": "const q = m as unknown as Record<string, string>; for (const k of [\"a\"]) q[k] = \"5\";",
    "function": "function put(q: any): void { q.a = \"5\"; } put(m);", "object": "function put(q: object): void { (q as any).a = \"5\"; } put(m);",
    "generic": "function put<T, K extends keyof T>(o: T, k: K, v: T[K]): void { o[k] = v; } put(m as any, \"a\", \"5\");",
    "entries": "for (const [k, v] of Object.entries({ a: \"5\" })) (m as any)[k] = v;",
    "inside": "const box: any = { m }; box.m.a = \"5\";", "element": "const box: any[] = [m]; box[0].a = \"5\";",
    "pushed": "const box: any[] = []; box.push(m); box[0].a = \"5\";", "map_value": "const box = new Map<string, any>(); box.set(\"k\", m); box.get(\"k\").a = \"5\";",
    "callback": "[m].forEach((q: any) => { q.a = \"5\"; });", "sorted": "[m, m].sort((q: any) => { q.a = \"5\"; return 0; });", "apply_any": "function put(q: any): void { q.a = \"5\"; } Reflect.apply(put, undefined, [m]);",
    "call_any": "function put(q: any): void { q.a = \"5\"; } put.call(undefined, m);", "values": "for (const q of Object.values({ m }) as any[]) q.a = \"5\";", "promise": "await Promise.resolve(m).then((q: any) => { q.a = \"5\"; });",
    "field": "class Box { q: any; } const box = new Box(); box.q = m; box.q.a = \"5\";", "closure": "const get = (): any => m; get().a = \"5\";", "default": "function put(q: any = m): void { q.a = \"5\"; } put();",
    "method_any": "const box = { put(q: any): void { q.a = \"5\"; } }; box.put(m);", "constructor": "class Box { constructor(q: any) { q.a = \"5\"; } } new Box(m);", "spread": "function put(...q: any[]): void { q[0].a = \"5\"; } put(...[m]);",
    "this": "(function (this: any) { this.a = \"5\"; }).call(m);", "this_apply": "function f(this: any, v: any): void { this.a = v; } f.apply(m, [\"5\"]);",
    "this_bind": "const f = (function (this: any, v: any) { this.a = v; }).bind(m); f(\"5\");",
}
MAP_WAYS = {
    "set": "(m as any).set(\"a\", \"5\");", "set_key": "(m as any)[\"set\"](\"a\", \"5\");", "call": "Map.prototype.set.call(m, \"a\", \"5\" as any);",
    "apply": "Reflect.apply(Map.prototype.set, m, [\"a\", \"5\"]);", "variable": "const q: any = m; q.set(\"a\", \"5\");",
    "function": "function put(q: any): void { q.set(\"a\", \"5\"); } put(m);", "wide": "const q: Map<string, number | string> = m as any; q.set(\"a\", \"5\");",
    "text": "const q = m as unknown as Map<string, string>; q.set(\"a\", \"5\");", "unknown": "function put(q: Map<string, unknown>): void { q.set(\"a\", \"5\"); } put(m);",
    "bind": "const f = m.set.bind(m) as any; f(\"a\", \"5\");", "method": "const f: any = Map.prototype.set; f.call(m, \"a\", \"5\");",
    "chain": "(m as any).set(\"b\", 1).set(\"a\", \"5\");", "optional": "(m as any)?.set?.(\"a\", \"5\");",
    "values": "const o: any = { a: \"5\" }; for (const k of Object.keys(o)) m.set(k, o[k]);", "computed": "const k = [\"s\", \"et\"].join(\"\"); (m as any)[k](\"a\", \"5\");",
    "generic": "function put<V>(q: Map<string, V>, v: V): void { q.set(\"a\", v); } put<any>(m, \"5\");",
    "inside": "const box: { q: any } = { q: m }; box.q.set(\"a\", \"5\");", "element": "const box: any[] = [m]; box[0].set(\"a\", \"5\");",
    "object": "const q: object = m; (q as Map<string, string>).set(\"a\", \"5\");", "subclass": "class N extends Map<string, any> {} const q: N = m as any; q.set(\"a\", \"5\");",
}
ARRAY_WAYS = {
    "unshift": "(m as any).unshift(\"5\");", "index": "(m as any)[0] = \"5\";", "call": "Array.prototype.unshift.call(m, \"5\");",
    "apply": "Array.prototype.unshift.apply(m, [\"5\"]);", "reflect": "Reflect.set(m, 0, \"5\");", "reflect_apply": "Reflect.apply(Array.prototype.unshift, m, [\"5\"]);",
    "assign": "Object.assign(m, [\"5\"]);", "assign_any": "Object.assign(m as any, { 0: \"5\" });",
    "define": "Object.defineProperty(m, 0, { value: \"5\", writable: true, enumerable: true, configurable: true });",
    "copy_within": "(m as any).push(\"5\"); (m as any).copyWithin(0, m.length - 1);", "splice": "(m as any).splice(0, 1, \"5\");", "fill": "(m as any).fill(\"5\");",
    "plus": "(m as any)[0] += \"5\";", "pattern": "[(m as any)[0]] = [\"5\"];", "pattern_object": "({ a: (m as any)[0] } = { a: \"5\" });",
    "pattern_value": "({ a: m[0] } = { a: \"5\" } as any);", "pattern_array": "[m[0]] = [\"5\"] as any;", "loop": "for ((m as any)[0] of [\"5\"]);", "loop_keys": "for ((m as any)[0] in { z: 1 });",
    "nullish": "(m as any)[0] = undefined; (m as any)[0] ??= \"5\"; (m as any)[0] &&= \"5\";", "or": "(m as any)[0] = 0; (m as any)[0] ||= \"5\";",
    "push": "(m as any).length = 0; (m as any).push(\"5\");", "wide": "const q: (number | string)[] = m; q[0] = \"5\";", "unknown": "const q: unknown[] = m; q[0] = \"5\";",
    "wide_pattern": "const q: (number | string)[] = m; [q[0]] = [\"5\"];", "wide_unshift": "const q: (number | string)[] = m; q.unshift(\"5\");",
    "rest": "function f(...q: any[]): void { q[0][0] = \"5\"; } f(m);", "wide_loop": "const q: (number | string)[] = m; for (q[0] of [\"5\"]);",
    "wide_call": "const q: (number | string)[] = m; Array.prototype.unshift.call(q, \"5\");", "method": "const f = Array.prototype.unshift as any; f.call(m, \"5\");",
    "inside": "const q: any = { q: m }; q.q[0] = \"5\";",
}
DICTIONARY_WAYS = {"wide": "const q: Record<string, number | string> = m; q.a = \"5\";", "wide_key": "const q: { [k: string]: number | string } = m; for (const k of [\"a\"]) q[k] = \"5\";"}
VARIABLE_WAYS = {
    "cast": "m = \"5\" as any;", "any": "const o: any = \"5\"; m = o;", "pattern": "[m] = [\"5\"] as any;", "pattern_object": "({ m } = { m: \"5\" } as any);",
    "loop": "for (m of [\"5\"] as any);", "loop_elements": "for (m of [\"5\"] as any[]);", "loop_values": "for (m of new Map<string, any>([[\"a\", \"5\"]]).values());", "loop_set": "for (m of new Set<any>([\"5\"]));",
    "loop_keys": "for (m as any in { z: 1 });", "plus": "m += \"5\" as any;", "function": "const f = (): any => \"5\"; m = f();", "unknown": "const u: unknown = \"5\"; m = u as number;",
    "or": "m = 0; m ||= \"5\" as any;", "text": "m = JSON.parse(\"\\\"5\\\"\");", "catch": "try { throw \"5\"; } catch (e: any) { m = e; }",
    "await": "m = (await Promise.resolve(\"5\" as any));", "generator": "for (const v of (function* (): Generator<any> { yield \"5\"; })()) m = v;",
}
PLACES = {
    "literal": ("const m: { a: number; b: string } = { a: 8, b: \"b\" };", "m.a", {**RECORD_WAYS, "prototype": "delete (m as any).a; Object.setPrototypeOf(m, { a: \"5\" });"}),
    "interface": ("interface P { a: number; b?: string } const m: P = { a: 8 };", "m.a", {**RECORD_WAYS, "prototype": "delete (m as any).a; Object.setPrototypeOf(m, { a: \"5\" });"}),
    "class": ("class C { a = 8; b = \"b\"; } const m = new C();", "m.a", RECORD_WAYS),
    "constructor": ("class C { a: number; constructor(a: number) { this.a = a; } } const m = new C(8);", "m.a", RECORD_WAYS),
    "generic": ("class G<T> { a: T; constructor(a: T) { this.a = a; } } const m = new G<number>(8);", "m.a", RECORD_WAYS),
    "static": ("class C { static a = 8; } const m = C;", "C.a", RECORD_WAYS),
    "dictionary": ("const m: Record<string, number> = { a: 8 };", "m.a", {**RECORD_WAYS, **DICTIONARY_WAYS, "prototype": "delete (m as any).a; Object.setPrototypeOf(m, { a: \"5\" });"}),
    "dictionary_key": ("const m: Record<string, number> = { a: 8 }; const at = [\"a\"].join(\"\");", "m[at]", {**RECORD_WAYS, **DICTIONARY_WAYS}),
    "map": ("const m = new Map<string, number>([[\"a\", 8]]);", "m.get(\"a\")", MAP_WAYS),
    "map_values": ("const m = new Map<string, number>([[\"a\", 8]]);", "[...m.values()][0]", MAP_WAYS),
    "map_keys": ("const m = new Map<number, string>([[8, \"x\"]]);", "[...m.keys()][1]", {"set": "(m as any).set(\"5\", \"y\");", "call": "Map.prototype.set.call(m, \"5\" as any, \"y\");"}),
    "weak_map": ("const m = new WeakMap<object, number>(); const at = {}; m.set(at, 8);", "m.get(at)", {"set": "(m as any).set(at, \"5\");", "call": "WeakMap.prototype.set.call(m, at, \"5\");"}),
    "set": ("const m = new Set<number>([8]);", "[...m][1]", {"add": "(m as any).add(\"5\");", "call": "Set.prototype.add.call(m, \"5\");", "wide": "const q: Set<number | string> = m as any; q.add(\"5\");", "function": "function f(q: Set<any>): void { q.add(\"5\"); } f(m);"}),
    "array": ("const m: number[] = [8, 9];", "m[0]", ARRAY_WAYS),
    "array_at": ("const m: number[] = [8, 9];", "m.at(0)", ARRAY_WAYS),
    "array_loop": ("const m: number[] = [8, 9]; const first = (): number | undefined => { for (const v of m) return v; return undefined; };", "first()", ARRAY_WAYS),
    "array_callback": ("const m: number[] = [8, 9];", "m.map((v) => v)[0]", ARRAY_WAYS),
    "tuple": ("const m: [number, string] = [8, \"b\"];", "m[0]", {"index": "(m as any)[0] = \"5\";", "fill": "(m as any).fill(\"5\");", "assign": "Object.assign(m, [\"5\"]);", "reflect": "Reflect.set(m, 0, \"5\");", "pattern": "[m[0]] = [\"5\"] as any;",
                                                                   "wide": "const q = m as unknown as string[]; q[0] = \"5\";", "unshift": "m.unshift(\"5\");", "reverse": "m.reverse();", "sort": "m[1] = \"5\"; m.sort();"}),
    "nested": ("const m: { q: { a: number }[] } = { q: [{ a: 8 }] };", "m.q[0].a", {"set": "(m.q[0] as any).a = \"5\";", "unshift": "m.q.unshift({ a: \"5\" } as any);", "any": "(m as any).q[0].a = \"5\";", "object": "(m as any).q = [{ a: \"5\" }];", "map": "m.q = [\"5\"].map((a) => ({ a })) as any;",
                                                                                     "variable": "const o = { a: \"5\" }; (m as any).q[0] = o;", "wide": "const q: { a: number | string }[] = m.q; q.unshift({ a: \"5\" });"}),
    "nested_array": ("const m: number[][] = [[8]];", "m[0][0]", {"set": "(m[0] as any)[0] = \"5\";", "any": "(m as any)[0][0] = \"5\";", "array": "(m as any)[0] = [\"5\"];", "wide": "const q: (number | string)[][] = m; q[0][0] = \"5\";", "map": "m[0] = [\"5\"].map((a) => a) as any;"}),
    "array_property": ("const m: { q: number[] } = { q: [8] };", "m.q[0]", {"array": "(m as any).q = [\"5\"];", "assign": "Object.assign(m, { q: [\"5\"] });", "set": "(m.q as any)[0] = \"5\";", "wide": "const q: { q: (number | string)[] } = m; q.q[0] = \"5\";", "text": "Object.assign(m, JSON.parse(\"{\\\"q\\\": [\\\"5\\\"]}\"));"}),
    "map_of_arrays": ("const m = new Map<string, number[]>([[\"a\", [8]]]);", "m.get(\"a\")![0]", {"set": "(m.get(\"a\") as any)[0] = \"5\";", "any": "(m as any).get(\"a\")[0] = \"5\";", "array": "(m as any).set(\"a\", [\"5\"]);"}),
    "variable": ("let m = 8;", "m", VARIABLE_WAYS),
}
# what is so from the start: how it is made, how it is read
MADE = {
    "array_text": ("const m: number[] = JSON.parse(\"[\\\"5\\\"]\");", "m[0]"), "object_text": ("const m: { a: number } = JSON.parse(\"{\\\"a\\\": \\\"5\\\"}\");", "m.a"),
    "cast_text": ("const m = JSON.parse(\"{\\\"a\\\": [\\\"5\\\"]}\") as { a: number[] };", "m.a[0]"), "dictionary_text": ("const m: Record<string, number> = JSON.parse(\"{\\\"a\\\": \\\"5\\\"}\");", "m.a"),
    "dictionary_key_text": ("const m: Record<string, number> = JSON.parse(\"{\\\"a\\\": \\\"5\\\"}\"); const at = [\"a\"].join(\"\");", "m[at]"),
    "nested_text": ("const m: { q: { a: number }[] } = JSON.parse(\"{\\\"q\\\": [{\\\"a\\\": \\\"5\\\"}]}\");", "m.q[0].a"),
    "function_text": ("function load(): { a: number[] } { return JSON.parse(\"{\\\"a\\\": [\\\"5\\\"]}\"); } const m = load();", "m.a[0]"),
    "class_text": ("class C { a: number[]; constructor(o: any) { this.a = o.a; } } const m = new C(JSON.parse(\"{\\\"a\\\": [\\\"5\\\"]}\"));", "m.a[0]"),
    "map_text": ("const m = new Map<string, number>(Object.entries(JSON.parse(\"{\\\"a\\\": \\\"5\\\"}\")));", "m.get(\"a\")"),
    "map_entries": ("const from: [string, any][] = [[\"a\", \"5\"]]; const m = new Map<string, number>(from);", "m.get(\"a\")"), "map_any": ("const from: any = [[\"a\", \"5\"]]; const m = new Map<string, number>(from);", "m.get(\"a\")"),
    "set_any": ("const m = new Set<number>([\"5\"] as any);", "[...m][0]"), "array_cast": ("const m = [\"5\"] as unknown as number[];", "m[0]"), "object_cast": ("const m = { a: \"5\" } as unknown as { a: number };", "m.a"),
    "map_cast": ("const m = new Map([[\"a\", \"5\"]]) as unknown as Map<string, number>;", "m.get(\"a\")"), "dictionary_cast": ("const m = { a: \"5\" } as unknown as Record<string, number>;", "m.a"),
    "concat": ("const m: number[] = [1].concat([\"5\"] as any).slice(1);", "m[0]"), "concat_one": ("const m = ([] as number[]).concat(\"5\" as any);", "m[0]"), "from": ("const m: number[] = Array.from([\"5\"] as any);", "m[0]"), "of": ("const m: number[] = Array.of<number>(\"5\" as any);", "m[0]"),
    "map": ("const m: number[] = [\"5\"].map((x) => x as any);", "m[0]"), "flat_map": ("const m: number[] = [\"5\"].flatMap((x) => [x as any]);", "m[0]"), "flat": ("const m: number[] = ([[\"5\"]] as any).flat();", "m[0]"), "spread": ("const from: any = [\"5\"]; const m: number[] = [...from];", "m[0]"),
    "sort": ("const m = ([\"5\", \"4\"] as any as number[]).sort((a, b) => b - a);", "m[0]"), "clone": ("const m = structuredClone([\"5\"] as any) as number[];", "m[0]"), "union": ("const m: Set<number> = new Set([8]).union(new Set([\"5\"]) as any);", "[...m][1]"),
    "create": ("const m: Record<string, number> = Object.create({ a: \"5\" });", "m.a"), "from_entries": ("const m: Record<string, number> = Object.fromEntries([[\"a\", \"5\"]]) as any;", "m.a"), "merged": ("const o: any = { a: \"5\" }; const m: { a: number; c: number } = { c: 1, ...o };", "m.a"),
    "promise": ("const m = await (Promise.resolve(\"5\") as Promise<any> as Promise<number>);", "m"), "promise_function": ("async function f(): Promise<number> { return \"5\" as any; } const m = await f();", "m"), "promise_all": ("const [m] = await Promise.all([Promise.resolve(\"5\" as any) as Promise<number>]);", "m"),
    "reduce": ("const m = [\"5\"].reduce<number>((a, b) => b as any, 0);", "m"), "class_any": ("class C { a: number; constructor(a: number) { this.a = a; } } const K: any = C; const m: C = new K(\"5\");", "m.a"),
    "function_any": ("function f(a: number): { a: number } { return { a }; } const m = (f as any)(\"5\") as { a: number };", "m.a"), "rest": ("function f(...a: number[]): number[] { return a; } const m = (f as any)(\"5\") as number[];", "m[0]"),
    "spread_call": ("function f(a: number): number { return a; } const m = f(...([\"5\"] as any as [number]));", "m"), "group": ("const m = Object.groupBy([\"5\"] as any as number[], () => \"k\") as Record<string, number[]>;", "m.k[0]"),
    "any_inside": ("const o: { a: any } = { a: \"5\" }; const m: { a: number } = o;", "m.a"), "any_array_inside": ("const o: { q: any } = { q: [\"5\"] }; const m: { q: number[] } = o;", "m.q[0]"),
    "function_result": ("const f: () => number[] = (): any => [\"5\"]; const m = f();", "m[0]"), "function_parameter": ("let m: number[] = [8]; const f: (q: any) => void = (q: number[]) => { m = q; }; f([\"5\"]);", "m[0]"),
    "library_callback": ("let m: number[] = [8]; ([[\"5\"]] as any[]).forEach((q: number[]) => { m = q; });", "m[0]"), "view_function": ("const f: (q: any) => number = (q: Map<string, number>) => q.get(\"a\")!; const m = f(new Map([[\"a\", \"5\"]]));", "m"),
}
def program(place, way):
    declared, read, write = (*MADE[way], "") if place == "made" else (PLACES[place][0], PLACES[place][1], PLACES[place][2][way])
    # (the readers are called by their names and give a text: what comes out of a function that is handed on, or is typed `unknown`,
    # is taken for anything in the whole program, and a way that was forgotten goes unseen behind it)
    lines = ["function half(a: number, b: number): number { return a > 0 ? a : b; }", "let said = \"\";", declared, f"const given = (): number => {read}!;"]
    lines += [f"const read_{name} = (): string => {{ {text.replace('§', read)} }};" for name, text in READERS.items()]
    look = lambda when: [f"try {{ said = read_{name}(); }} catch (e) {{ said = `${{(e as Error).name}}: ${{(e as Error).message}}`; }} console.log(\"{place} {way} {when}{name}\", said);" for name in READERS]
    lines += look("before-") if write else []
    lines.append(f"try {{ {write} console.log(\"{place} {way} write done\"); }} catch (e) {{ console.log(\"{place} {way} write\", String(e)); }}" if write else "")
    lines += look("")
    return "\n".join(line for line in lines if line) + "\nexport {};\n"
def every():
    return [(p, w) for p, (_, _, ways) in PLACES.items() for w in ways] + [("made", w) for w in MADE]
# what garnet says where it does not go on as V8 does (docs/absent_numbers_design.md, docs/cast_to_number_design.md)
LOUD = re.compile(r"TypeError: (A value of type \w+ was cast to number|'\w+' is typed number and holds a value of type \w+|an element typed number is a \w+|the integer-typed field '\w+' receives"
                  r"|'\w+' of another class than the type's gives a value that is no number"
                  r"|(the field '\w+'|an element|a result|an argument of '[^']*'|parameter \d+ of '[^']*') is typed number, and )")
def compare(directory, blind=False):
    cases, loud, wrong, programs, refused = 0, 0, [], [], set()
    for path in sorted(glob.glob(os.path.join(directory, "*.v8"))):
        read = lambda p: [line for line in open(p, errors="replace").read().split("\n") if line] if os.path.exists(p) else []
        node, garnet, name = read(path), read(path[:-3] + ".aot"), os.path.basename(path)[:-3]
        said = open(path[:-3] + ".check", errors="replace").read() if os.path.exists(path[:-3] + ".check") else ""
        stopped = any(LOUD.search(line) for line in said.split("\n") if "Uncaught exception: " in line or "Unhandled promise rejection: " in line)
        cases += len(node)
        programs.append(name)
        if len(node) < len(READERS):
            wrong.append((name, "node has no answer", (node or [""])[0]))
            continue
        for i, line in enumerate(node):
            of = garnet[i] if i < len(garnet) else "no answer"
            if of == re.sub(r"TypeError: \S+\.(toFixed is not a function)", r"TypeError: \1", line) or of == line:
                continue
            if i >= len(garnet) and stopped:   # (the program ended where it gave the value away)
                loud += 1
                refused.add(name)
                break
            if LOUD.search(of):
                loud += 1
                refused.add(name)
                if " write " in of:   # (what was refused is not there to be read)
                    break
                continue
            wrong.append((name, line, of))
    if blind:
        # Right all the same is what the analyzer finds by itself: a store by the property's name through an `any` (`q.a = "5"`), a
        # variable that a function shares. More than half of the ways are found by nothing else.
        silent = {name for name, _, _ in wrong}
        unseen = [p for p in programs if p not in silent and p not in refused]
        print("NOT SEEN", *unseen)
        print(f"[nan routes] blind: programs={len(programs)} wrong={len(silent)} refused={len(refused - silent)} not_seen={len(unseen)}")
        return 2 * len(silent) < len(programs)
    for name, node, garnet in wrong[:150]:
        print("DIFF", name, "| node:", node, "| garnet:", garnet)
    print(f"[nan routes] cases={cases} diff={len(wrong)}" + (f" loud={loud}" if loud else ""))
    return len(wrong)
if __name__ == "__main__":
    first, rest = sys.argv[1], sys.argv[2:]
    if first == "--write":
        with open(os.path.join(rest[0], "list.tsv"), "w") as of:
            for n, (p, w) in enumerate(every()):
                if n % int(rest[2]) == int(rest[1]):
                    path = os.path.join(os.path.abspath(rest[0]), f"{p}.{w}.ts")
                    with open(path, "w") as f:
                        f.write(program(p, w))
                    of.write(f"{p}.{w}\t{path}\n")
    elif first == "--compare":
        sys.exit(1 if compare(rest[0]) else 0)
    elif first == "--blind":
        sys.exit(1 if compare(rest[0], True) else 0)
    else:
        print(program(first, rest[0]), end="")
