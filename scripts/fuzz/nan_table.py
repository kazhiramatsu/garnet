#!/usr/bin/env python3
# The table of numbers that are none: every way a value typed number comes to be undefined (or a string, null, a boolean out of an
# `any`), times every way it is carried, times every way it is looked at. Garnet has to answer as Node does, where a raw double
# would be NaN. A program is one source and one way of carrying, with every way of looking: what the compiler learns from one
# program (an `any` stored by a computed key makes every number field unsure) hides nothing in another.
#   python3 scripts/fuzz/nan_table.py --write DIRECTORY SHARD SHARDS   the programs of a shard, and list.tsv
#   python3 scripts/fuzz/nan_table.py --single DIRECTORY N SEED        N cases drawn at random, each a program of its own
#   python3 scripts/fuzz/nan_table.py SOURCE CARRIER [USE]             one program
#   python3 scripts/fuzz/nan_table.py --compare DIRECTORY              what Node and garnet answered (`*.v8`, `*.aot`)
# scripts/fuzz/nan_table.sh runs them.
import os, re, sys

# name: (what stands in the function before it, the expression); `§` is the case's number
SOURCES = {
    # a key, an element or an entry that is not there
    "record_key": ("const r§: Record<string, number> = { a: 1 };", "r§.zz"),
    "record_string": ("const r§: Record<string, number> = { a: 1 };", "r§[\"zz\"]"),
    "record_computed": ("const r§: Record<string, number> = { a: 1 };", "r§[key(\"zz\")]"),
    "record_number": ("const r§: { [k: number]: number } = { 1: 1 };", "r§[7]"),
    "element_past": ("const a§: number[] = [1, 2];", "a§[9]"),
    "element_before": ("const a§: number[] = [1, 2];", "a§[num(-1)]"),
    "element_computed": ("const a§: number[] = [1, 2];", "a§[num(5)]"),
    "element_fraction": ("const a§: number[] = [1, 2];", "a§[num(0.5)]"),
    "element_string": ("const a§: number[] = [1, 2];", "(a§ as any)[key(\"9\")] as number"),
    "element_hole": ("const a§: number[] = [1, , 3] as number[];", "a§[1]"),
    "element_unfilled": ("const a§ = new Array<number>(3);", "a§[1]"),
    "element_longer": ("const a§: number[] = [1]; a§.length = 4;", "a§[2]"),
    "element_shorter": ("const a§: number[] = [1, 2, 3]; a§.length = 1;", "a§[2]"),
    "element_deleted": ("const a§: number[] = [1, 2, 3]; delete a§[1];", "a§[1]"),
    "element_nested": ("const a§: number[][] = [[1], []];", "a§[1][0]"),
    "element_of_objects": ("const a§: { n: number }[] = [{ n: 1 }, {} as any];", "a§[1].n"),
    "tuple_short": ("const a§ = JSON.parse(\"[1]\") as [number, number];", "a§[1]"),
    "typed_array_past": ("const a§ = new Float64Array(2);", "a§[num(5)]"),
    "typed_array_const": ("const a§ = new Int32Array(2);", "a§[5]"),
    "typed_array_at": ("const a§ = new Uint8Array(2);", "a§.at(7)!"),
    "pop_empty": ("const a§: number[] = [];", "a§.pop()!"),
    "shift_empty": ("const a§: number[] = [];", "a§.shift()!"),
    "at_past": ("const a§: number[] = [1];", "a§.at(7)!"),
    "find_none": ("const a§: number[] = [1];", "a§.find((x) => x > 5)!"),
    "find_last_none": ("const a§: number[] = [1];", "a§.findLast((x) => x > 5)!"),
    "map_get": ("const m§ = new Map<string, number>([[\"a\", 1]]);", "m§.get(\"b\")!"),
    "weak_map_get": ("const m§ = new WeakMap<object, number>();", "m§.get({})!"),
    "set_next": ("const s§ = new Set<number>();", "s§.values().next().value!"),
    "map_values": ("const m§ = new Map<string, number>([[\"a\", 1]]);", "[...m§.values()][3]"),
    "object_values": ("const o§ = { a: 1 };", "Object.values(o§)[3]"),
    "from_entries": ("const o§: Record<string, number> = Object.fromEntries([[\"a\", 1]]);", "o§.b"),
    "code_point": ("", "\"abc\".codePointAt(9)!"),
    "match_index": ("const m§ = /b/.exec(\"xyz\");", "m§?.index!"),
    "enum_name": ("enum E§ { A = 1, B = 2 }", "E§[key(\"C\") as \"A\"]"),
    # a property without a value
    "field_unset": ("class C§ { n!: number; m = 1; } const c§ = new C§();", "c§.n"),
    "field_early": ("class B§ { seen: unknown = 0; constructor() { this.seen = this.look(); } look(): number { return 0; } } class C§ extends B§ { n = 5; look(): number { return this.n; } } const c§ = new C§();", "c§.seen as number"),
    "field_early_used": ("class B§ { r: number; constructor() { this.r = this.look(); } look(): number { return 0; } } class C§ extends B§ { n = 5; look(): number { return this.n; } } const c§ = new C§();", "c§.r"),
    "static_unset": ("class C§ { static n: number; static m = 1; }", "C§.n"),
    "private_unset": ("class C§ { #n!: number; get(): number { return this.#n; } } const c§ = new C§();", "c§.get()"),
    "property_optional": ("const o§: { n?: number } = flag() ? {} : { n: 1 };", "o§.n!"),
    "property_cast": ("const o§ = {} as { n: number };", "o§.n"),
    "property_json": ("const o§ = JSON.parse(\"{}\") as { n: number };", "o§.n"),
    "property_null": ("const o§ = JSON.parse(\"{\\\"n\\\":null}\") as { n: number };", "o§.n"),
    "property_text": ("const o§ = JSON.parse(\"{\\\"n\\\":\\\"7\\\"}\") as { n: number };", "o§.n"),
    "property_nested": ("const o§ = JSON.parse(\"{\\\"p\\\":{}}\") as { p: { n: number } };", "o§.p.n"),
    "property_chain": ("const o§ = {} as { p?: { n: number } };", "o§.p?.n!"),
    "property_given": ("const o§ = { n: undefined as any as number };", "o§.n"),
    "property_assigned": ("const o§ = { n: 1 }; (o§ as any).n = undefined;", "o§.n"),
    "property_by_key": ("const o§ = { n: 1 }; (o§ as any)[key(\"n\")] = undefined;", "o§.n"),
    "property_merged": ("const o§ = { n: 1 }; Object.assign(o§, { n: undefined });", "o§.n"),
    "property_spread": ("const o§ = { ...{ n: 1 }, ...({ n: undefined } as any) } as { n: number };", "o§.n"),
    "property_defined": ("const o§ = { n: 1 }; Object.defineProperty(o§, \"n\", { value: undefined });", "o§.n"),
    "property_reflect": ("const o§ = { n: 1 }; Reflect.set(o§, \"n\", undefined);", "o§.n"),
    "property_symbol": ("const k§ = Symbol(); const o§ = {} as { [k§]: number };", "o§[k§]"),
    "property_cloned": ("const o§ = structuredClone({ m: 1 } as any) as { n: number };", "o§.n"),
    "instance_assigned": ("class C§ { n = 1; } const c§ = new C§(); (c§ as any).n = undefined;", "c§.n"),
    "instance_by_key": ("class C§ { n = 1; } const c§ = new C§(); (c§ as any)[key(\"n\")] = undefined;", "c§.n"),
    "instance_merged": ("class C§ { n = 1; } const c§ = new C§(); Object.assign(c§, { n: undefined });", "c§.n"),
    "static_assigned": ("class C§ { static n = 1; } (C§ as any).n = undefined;", "C§.n"),
    "getter": ("class C§ { get n(): number { return undefined as any; } } const c§ = new C§();", "c§.n"),
    "getter_literal": ("const o§ = { get n(): number { return undefined as any; } };", "o§.n"),
    "proxy": ("const o§ = new Proxy({ n: 1 }, { get: () => undefined });", "o§.n"),
    "class_literal": ("class C§ { n = 1; } const c§ = {} as C§;", "c§.n"),
    # taken away
    "deleted": ("const o§: { n?: number } = { n: 1 }; delete o§.n;", "o§.n!"),
    "deleted_cast": ("const o§ = { n: 1 }; delete (o§ as any).n;", "o§.n"),
    "deleted_by_key": ("const o§ = { n: 1 }; delete (o§ as any)[key(\"n\")];", "o§.n"),
    "deleted_reflect": ("const o§ = { n: 1 }; Reflect.deleteProperty(o§, \"n\");", "o§.n"),
    "deleted_record": ("const r§: Record<string, number> = { a: 1 }; delete r§.a;", "r§.a"),
    "deleted_instance": ("class C§ { n = 1; } const c§ = new C§(); delete (c§ as any).n;", "c§.n"),
    "deleted_instance_key": ("class C§ { n = 1; } const c§ = new C§(); delete (c§ as any)[key(\"n\")];", "c§.n"),
    "deleted_static": ("class C§ { static n = 1; } delete (C§ as any).n;", "C§.n"),
    "deleted_elsewhere": ("const o§ = { n: 1 }; strip(o§, \"n\");", "o§.n"),
    "deleted_all": ("class C§ { n = 1; } const c§ = new C§(); for (const k of Object.keys(c§)) strip(c§, k);", "c§.n"),
    "deleted_getter": ("class C§ { get n(): number { return 1; } } const c§ = new C§(); delete (C§.prototype as any).n;", "c§.n"),
    "map_deleted": ("const m§ = new Map<string, number>([[\"a\", 1]]); m§.delete(\"a\");", "m§.get(\"a\")!"),
    # an argument that is not given, a result that is none
    "argument_any": ("const f§ = (n: number): number => n;", "(f§ as any)() as number"),
    "argument_any_used": ("let s§: unknown = 0; const f§ = (n: number): void => { s§ = n; }; (f§ as any)();", "s§ as number"),
    "argument_call": ("function f§(n: number): number { return n; }", "(f§.call as any)(null) as number"),
    "argument_apply": ("function f§(n: number): number { return n; }", "f§.apply(null, [] as any) as number"),
    "argument_spread": ("function f§(n: number): number { return n; }", "f§(...([] as any as [number]))"),
    "argument_bind": ("function f§(n: number): number { return n; }", "(f§.bind(null) as any)() as number"),
    "argument_second": ("function f§(m: number, n: number): number { return n; }", "[4].map(f§ as any)[1] as number"),
    "argument_callback": ("function f§(v: number, i: number, a: number[], n: number): number { return n; }", "[4].map(f§ as any)[0] as number"),
    "argument_optional": ("function f§(n?: number): number { return n!; }", "f§()"),
    "argument_method": ("class C§ { f(n: number): number { return n; } } const c§ = new C§();", "(c§ as any).f() as number"),
    "argument_by_name": ("class C§ { f(n: number): number { return n; } } const c§ = new C§();", "(c§ as any)[key(\"f\")]() as number"),
    "argument_construct": ("class C§ { n: number; constructor(n: number) { this.n = n; } } const c§ = new (C§ as any)() as C§;", "c§.n"),
    "argument_reflect": ("class C§ { n: number; constructor(n: number) { this.n = n; } } const c§ = Reflect.construct(C§, []) as C§;", "c§.n"),
    "argument_setter": ("class C§ { k: unknown = 0; set n(v: number) { this.k = v; } } const c§ = new C§(); (c§ as any).n = undefined;", "c§.k as number"),
    "arguments_object": ("function f§(..._: number[]): number { return arguments[3] as number; }", "f§(1)"),
    "rest_short": ("function f§(...a: number[]): number { return a[1]; }", "f§(1)"),
    "parameter_pattern": ("const f§ = ({ n }: { n: number }): number => n;", "f§({} as any)"),
    "parameter_array": ("const f§ = ([a, b]: number[]): number => b;", "f§([1])"),
    "result_void": ("const f§ = (() => {}) as unknown as () => number;", "f§()"),
    "result_method": ("class C§ { f(): number { if (flag()) return undefined as any; return 1; } } const c§ = new C§();", "c§.f()"),
    "result_override": ("class B§ { f(): number { return 1; } } class C§ extends B§ { f(): any {} } const c§: B§ = new C§();", "c§.f()"),
    "result_interface": ("interface I§ { f(): number } const c§: I§ = { f: (() => {}) as any };", "c§.f()"),
    "result_callback": ("", "[1].map((() => {}) as any as (x: number) => number)[0]"),
    "result_reduce": ("", "[1, 2].reduce((() => {}) as any as (a: number, b: number) => number)"),
    # a variable without a value
    "variable_unset": ("let v§!: number;", "v§"),
    "variable_captured": ("let v§: number; const g§ = (): number => v§; const early§ = g§(); v§ = 1;", "early§"),
    "variable_hoisted": ("const g§ = (): number => v§; const early§ = g§(); var v§ = 1;", "early§"),
    "variable_switch": ("let v§!: number; switch (num(2)) { case 1: v§ = 1; break; case 2: break; }", "v§"),
    "variable_loop": ("let v§!: number; for (let k§ = 0; k§ < num(0); k§++) v§ = k§;", "v§"),
    "variable_caught": ("let v§!: number; try { v§ = fail(); } catch { /* none */ }", "v§"),
    "pattern_array": ("const [x§, y§] = [1] as number[];", "y§"),
    "pattern_object": ("const { n: y§ } = {} as { n: number };", "y§"),
    "pattern_nested": ("const { p: [y§] } = { p: [] } as { p: number[] };", "y§"),
    "pattern_assigned": ("let y§ = 0; [y§] = [] as number[];", "y§"),
    "pattern_map": ("let y§ = 0; for (const [, v§] of new Map<string, number>([[\"a\", undefined as any]])) y§ = v§;", "y§"),
    "for_of_hole": ("let y§ = 0; for (const v§ of new Array<number>(1)) y§ = v§;", "y§"),
    "for_each_value": ("let y§ = 0; [undefined as any as number].forEach((v) => { y§ = v; });", "y§"),
    "thrown": ("let y§ = 0; try { throw undefined; } catch (e) { y§ = e as number; }", "y§"),
    # coroutines
    "generator_done": ("function* g§(): Generator<number> {}", "g§().next().value as number"),
    "generator_return": ("function* g§(): Generator<number> { yield 1; }", "(g§() as any).return().value as number"),
    "generator_sent": ("let y§: unknown = 0; function* g§(): Generator<number, void, number> { const n: number = yield 1; y§ = n; } const i§ = g§(); i§.next(); (i§ as any).next();", "y§ as number"),
    "generator_yield": ("function* g§(): Generator<number> { yield undefined as any; }", "[...g§()][0]"),
    # something that is no number out of an `any`
    "any_text": ("const w§: any = { n: \"7\" };", "w§.n"),
    "any_null": ("const w§: any = { n: null };", "w§.n"),
    "any_true": ("const w§: any = { n: true };", "w§.n"),
    "any_object": ("const w§: any = { n: {} };", "w§.n"),
    "any_undefined": ("const w§: any = {};", "w§.n"),
    "any_element": ("const w§: any[] = [\"7\"];", "w§[0]"),
    "any_result": ("", "lie(\"7\")"),
    "any_array": ("const a§: number[] = [1]; (a§ as any[]).push(\"7\");", "a§[1]"),
    "any_map": ("const m§ = new Map<string, number>(); (m§ as Map<string, any>).set(\"a\", \"7\");", "m§.get(\"a\")!"),
    "any_instance": ("class C§ { n = 1; } const c§ = new C§(); (c§ as any).n = \"7\";", "c§.n"),
    "any_argument": ("function f§(n: number): number { return n; }", "(f§ as any)(\"7\") as number"),
    "any_json_array": ("const a§ = JSON.parse(\"[\\\"7\\\"]\") as number[];", "a§[0]"),
    "number_nan": ("", "num(NaN)"),     # (the other way round: a NaN stays one)
}

# name: what puts E into a number `v` and then looks at it (USE)
CARRIERS = {
    "const": "const v: number = E; USE",
    "let": "let v: number = 0; v = E; USE",
    "let_loop": "let v: number = 1; for (let i = 0; i < num(2); i++) v = E; USE",
    "let_branch": "let v: number = 1; if (flag()) v = E; USE",
    "let_back": "let v: number = 0, next§: number = E; for (let i = 0; i < num(1); i++) { v = next§; next§ = i; } USE",
    "ternary": "const v: number = flag() ? E : 1; USE",
    "logical_and": "const v: number = flag() && E as any; USE",
    "nullish_assigned": "let v: number = undefined as any; v ??= E; USE",
    "comma": "const v: number = (num(1), E); USE",
    "try": "let v: number = 1; try { v = E; } finally { num(1); } USE",
    "try_return": "const q§ = (): number => { try { return E; } finally { num(1); } }; const v = q§(); USE",
    "switch": "let v: number; switch (num(1)) { case 1: v = E; break; default: v = 2; } USE",
    "parameter": "const p§ = (v: number): unknown => { USE }; return p§(E);",
    "function_parameter": "function p§(v: number): unknown { USE } return p§(E);",
    "parameter_twice": "function p§(v: number): unknown { USE } function q§(v: number): unknown { return p§(v); } num(Number(p§(1) === 3)); return q§(E);",
    "parameter_default": "function p§(v: number = 5): unknown { USE } return p§(E);",
    "parameter_rest": "function p§(...a: number[]): unknown { const v = a[0]; USE } return p§(E);",
    "parameter_pattern": "function p§({ v }: { v: number }): unknown { USE } return p§({ v: E });",
    "parameter_recursion": "function p§(k: number, v: number): unknown { if (k > 0) return p§(k - 1, v); USE } return p§(num(3), E);",
    "parameter_method": "class P§ { go(v: number): unknown { USE } } return new P§().go(E);",
    "parameter_static": "class P§ { static go(v: number): unknown { USE } } return P§.go(E);",
    "parameter_interface": "interface P§ { go(v: number): unknown } class A§ implements P§ { go(v: number): unknown { USE } } class B§ implements P§ { go(v: number): unknown { return v + 1; } } const ps§: P§[] = [new A§(), new B§()]; return ps§[num(0)].go(E);",
    "parameter_value": "const p§: (v: number) => unknown = [(v: number): unknown => { USE }][num(0)]; return p§(E);",
    "parameter_bound": "function p§(v: number): unknown { USE } return p§.bind(null, E)();",
    "parameter_call": "function p§(v: number): unknown { USE } return p§.call(null, E);",
    "parameter_callback": "return [E].map((v): unknown => { USE })[0];",
    "parameter_for_each": "let r§: unknown = 0; [E].forEach((v) => { r§ = ((): unknown => { USE })(); }); return r§;",
    "parameter_reduce": "return [E].reduce((a: unknown, v: number): unknown => { USE }, 0 as unknown);",
    "result": "function q§(): number { return E; } const v = q§(); USE",
    "result_branch": "function q§(): number { if (!flag()) return 1; return E; } const v = q§(); USE",
    "result_identity": "function q§(x: number): number { return x; } const v = q§(E); USE",
    "result_generic": "const v: number = same<number>(E); USE",
    "result_method": "class P§ { go(x: number): number { return x; } } const v = new P§().go(E); USE",
    "result_interface": "interface P§ { go(x: number): number } class A§ implements P§ { go(x: number): number { return x; } } class B§ implements P§ { go(x: number): number { return x + 1; } } const ps§: P§[] = [new A§(), new B§()]; const v = ps§[num(0)].go(E); USE",
    "result_value": "const q§: (x: number) => number = [(x: number): number => x][num(0)]; const v = q§(E); USE",
    "result_picked": "function q§(a: number, b: number): number { return a > 0 ? a : b; } const v = q§(0, E); USE",
    "captured": "const c§: number = E; const g§ = (): unknown => { const v = c§; USE }; return g§();",
    "captured_result": "const c§: number = E; const g§ = (): number => c§; const v = g§(); USE",
    "captured_written": "let v: number = 0; const g§ = (): void => { v = E; }; g§(); USE",
    "captured_loop": "const gs§: (() => unknown)[] = []; for (let i = 0; i < 1; i++) { const v: number = E; gs§.push((): unknown => { USE }); } return gs§[0]();",
    "global": "global§ = E; const v = global§; USE",
    "global_elsewhere": "global§ = E; return look§();",
    "property": "const o§ = { n: E }; const v: number = o§.n; USE",
    "property_kept": "const o§: { n: number } = keep({ n: E }); const v = o§.n; USE",
    "property_stored": "const o§ = keep({ n: 1 }); o§.n = E; const v = o§.n; USE",
    "property_by_key": "const o§ = keep({ n: 1 }); (o§ as any)[key(\"n\")] = E; const v = o§.n; USE",
    "property_spread": "const o§ = { ...{ n: E } }; const v: number = o§.n; USE",
    "property_merged": "const o§ = keep({ n: 1 }); Object.assign(o§, { n: E }); const v = o§.n; USE",
    "property_pattern": "const { n: v }: { n: number } = { n: E }; USE",
    "property_shorthand": "const n§: number = E; const o§ = keep({ n§ }); const v = o§.n§; USE",
    "field": "class P§ { n: number; constructor(n: number) { this.n = n; } } const v = new P§(E).n; USE",
    "field_kept": "class P§ { n: number; constructor(n: number) { this.n = n; } } const o§ = keep(new P§(E)); const v = o§.n; USE",
    "field_parameter": "class P§ { constructor(public n: number) {} } const o§ = keep(new P§(E)); const v = o§.n; USE",
    "field_initializer": "class P§ { n: number = E; } const o§ = keep(new P§()); const v = o§.n; USE",
    "field_stored": "class P§ { n = 1; } const o§ = keep(new P§()); o§.n = E; const v = o§.n; USE",
    "field_by_key": "class P§ { n = 1; } const o§ = keep(new P§()); (o§ as any)[key(\"n\")] = E; const v = o§.n; USE",
    "field_method": "class P§ { n: number; constructor(n: number) { this.n = n; } look(): unknown { const v = this.n; USE } } return keep(new P§(E)).look();",
    "field_inherited": "class Q§ { n: number; constructor(n: number) { this.n = n; } } class P§ extends Q§ { m = 1; constructor(n: number) { super(n); } } const o§ = keep(new P§(E)); const v = o§.n; USE",
    "field_private": "class P§ { #n: number; constructor(n: number) { this.#n = n; } look(): unknown { const v = this.#n; USE } } return keep(new P§(E)).look();",
    "field_accessor": "class P§ { k = 0; get n(): number { return this.k; } set n(x: number) { this.k = x; } } const o§ = keep(new P§()); o§.n = E; const v = o§.n; USE",
    "field_static": "class P§ { static n = 1; } P§.n = E; const v = P§.n; USE",
    "element": "const a§: number[] = [E]; const v = a§[0]; USE",
    "element_kept": "const a§: number[] = keep([1, E]); const v = a§[num(1)]; USE",
    "element_stored": "const a§: number[] = keep([1, 2]); a§[num(1)] = E; const v = a§[1]; USE",
    "element_pushed": "const a§: number[] = keep([] as number[]); a§.push(E); const v = a§[0]; USE",
    "element_popped": "const a§: number[] = keep([1, E]); const v = a§.pop()!; USE",
    "element_filled": "const a§ = new Array<number>(2).fill(E); const v = a§[1]; USE",
    "element_mapped": "const a§ = [1].map((): number => E); const v = a§[0]; USE",
    "element_sliced": "const a§: number[] = keep([1, E]).slice(1); const v = a§[0]; USE",
    "element_spread": "const a§: number[] = [...keep([E])]; const v = a§[0]; USE",
    "element_pattern": "const [v]: number[] = [E]; USE",
    "element_pattern_kept": "const [, v]: number[] = keep([1, E]); USE",
    "element_for_of": "let r§: unknown = 0; for (const v of keep([E])) r§ = ((): unknown => { USE })(); return r§;",
    "element_for_of_last": "let v: number = 1; for (const x of keep([3, E])) v = x; USE",
    "element_reduced": "const v: number = [1, 2].reduce((): number => E); USE",
    "tuple": "function q§(): [number, number] { return [1, E]; } const [, v] = q§(); USE",
    "pair": "function q§(): { a: number; b: number } { return { a: 1, b: E }; } const v = q§().b; USE",
    "map": "const m§ = new Map<string, number>(); m§.set(\"k\", E); const v = m§.get(\"k\")!; USE",
    "map_for_of": "let r§: unknown = 0; for (const [, v] of new Map<string, number>([[\"k\", E]])) r§ = ((): unknown => { USE })(); return r§;",
    "set": "let r§: unknown = 0; for (const v of new Set<number>([E])) r§ = ((): unknown => { USE })(); return r§;",
    "record": "const q§: Record<string, number> = {}; q§[key(\"k\")] = E; const v = q§.k; USE",
    "yielded": "function* q§(): Generator<number> { yield E; } let r§: unknown = 0; for (const v of q§()) r§ = ((): unknown => { USE })(); return r§;",
    "generator_local": "function* q§(): Generator<unknown> { const v: number = E; yield 0; yield ((): unknown => { USE })(); } return [...q§()][1];",
    "thrown": "try { throw E; } catch (e) { const v = e as number; USE }",
    "sum_of_none": "const v: number = 0 + (E as number) * 1; USE",
    "updated": "let v: number = E; v++; USE",
    "compound": "let v: number = E; v -= 1; USE",
}

# name: what looks at `v`; the function's answer
USES = {
    "typeof": "return typeof v;",
    "strict": "return v === (undefined as unknown);",
    "loose": "return (v as unknown) == null;",
    "shown": "return show(v);",
    "value": "return v;",
    "template": "return `${v}`;",
    "joined": "return \"\" + v;",
    "string": "return String(v);",
    "plus": "return v + 1;",
    "plus_self": "return v + v;",
    "minus": "return v - 1;",
    "negated": "return -v;",
    "bits": "return v | 0;",
    "truth": "return v ? 1 : 2;",
    "not": "return !v;",
    "nullish": "return v ?? 7;",
    "or": "return v || 7;",
    "and": "return v && 7;",
    "below": "return v < 5;",
    "at_most": "return v >= 0;",
    "not_itself": "return v !== v;",
    "is_nan": "return [Number.isNaN(v), Object.is(v, NaN), isNaN(v)].join();",
    "is_finite": "return [Number.isFinite(v), Number.isInteger(v)].join();",
    "json": "return JSON.stringify({ v });",
    "array": "return [v].join();",
    "listed": "return [[v].includes(undefined as any), [v].indexOf(NaN), [v].includes(NaN)].join();",
    "map_key": "return new Map<unknown, number>([[v, 1]]).has(undefined);",
    "map_value": "return show(new Map<number, number>([[1, v]]).get(1));",
    "set_member": "return new Set<unknown>([v, undefined, NaN]).size;",
    "key": "return Object.keys({ [v]: 1 })[0];",
    "method": "return v.toFixed(1);",
    "to_string": "return v.toString();",
    "switch": "switch (v as unknown) { case undefined: return \"none\"; case 7: return \"seven\"; default: return \"other\"; }",
    "default": "const [w = 9] = [v]; return w;",
    "default_property": "const { w = 9 } = { w: v }; return w;",
    "default_parameter": "return ((w: number = 9): number => w)(v);",
    "given": "return given(v);",
    "max": "return Math.max(v, 1);",
    "floor": "return Math.floor(v);",
    "number": "return Number(v);",
    "element": "return show([1, 2][v]);",
    "typed_array": "return new Float64Array([v])[0];",
    "logged": "console.log(\"CASE:\", [v, { v }]); return 0;",
    "both": "if (v === (undefined as unknown)) return \"none\"; return v * 2;",
    "same": "return v === v;",
    "other": "const w: number = (undefined as any); return v === w;",
}
PRELUDE = {
    "key": "function key<T extends string>(k: T): T { return k; }",
    "num": "function num(n: number): number { return n; }",
    "flag": "function flag(): boolean { return Date.now() > 0; }",
    "lie": "function lie(x: any): any { return x; }",
    "fail": "function fail(): never { throw new Error(\"none\"); }",
    "same": "function same<T>(x: T): T { return x; }",
    "keep": "const kept: unknown[] = []; function keep<T>(x: T): T { kept[0] = x; return x; }",
    "strip": "function strip(o: any, k: string): void { delete o[k]; }",
    "given": "function given(n?: number): string { return n === undefined ? \"none\" : \"a number\"; }",
    "show": "function show(x: unknown): string { return `${typeof x} ${String(x)}`; }",
    "run": "function run(name: string, f: () => unknown): void { let r: unknown; try { r = f(); } catch (e) { r = (e as Error).name + \": \" + (e as Error).message; } console.log(name, typeof r, Object.is(r, -0) ? \"-0\" : String(r)); }",
}
def case(source, carrier, use, n):
    before, expression = SOURCES[source]
    own = lambda text: re.sub(r"(\w+)§", r"z\1§", text)      # (the carrier's names are not the source's)
    body = re.sub(r"\bE\b", lambda _: f"({expression})", own(CARRIERS[carrier])).replace("USE", USES[use])
    first = own({"global": "let global§: number = 0; ", "global_elsewhere": f"let global§: number = 0; function look§(): unknown {{ const v = global§; {USES[use]} }} "}.get(carrier, ""))
    text = f"{first}function case§(): unknown {{ {before} {body} }} run(\"{source} {carrier} {use}\", case§);"
    return text.replace("§", str(n)).replace("CASE:", f"{source} {carrier} {use}:")
def program(source, carrier, uses=None):
    body = "\n".join(case(source, carrier, u, n + 1) for n, u in enumerate(uses or USES))
    helpers = [text for name, text in PRELUDE.items() if re.search(rf"\b{name}[(<]", body)]
    return "\n".join(helpers) + "\n" + body + "\nexport {};\n"
def write(directory, programs):
    with open(os.path.join(directory, "list.tsv"), "w") as of:
        for name, text in programs:
            path = os.path.join(os.path.abspath(directory), name + ".ts")
            with open(path, "w") as f:
                f.write(text)
            of.write(f"{name}\t{path}\n")
LOUD = re.compile(r"TypeError: (A value of type (string|object|boolean) was cast to number|'\w+' is typed number and holds a value of type (string|object|boolean))")
def compare(directory, loud_allowed):
    """The cases that differ, by source, carrier and use. `loud_allowed`: in a program whose numbers are tested at places
    (TSAOT_CHECKED_NUMBERS=1) a TypeError that says so is an answer."""
    import collections, glob
    cases, loud, wrong = 0, 0, []
    for path in sorted(glob.glob(os.path.join(directory, "*.v8"))):
        read = lambda p: [line for line in open(p, errors="replace").read().split("\n") if line and not line.startswith("garnet: number check")]
        node, garnet = read(path), collections.defaultdict(list)
        key = lambda line: tuple(line.split(" ", 3)[:3])
        for line in read(path[:-3] + ".aot") if os.path.exists(path[:-3] + ".aot") else []:
            garnet[key(line)].append(line)
        cases += len(node)
        for line in node:
            name = key(line)
            of = garnet[name].pop(0) if garnet[name] else None
            # (V8 writes the call as the source has it, `v.toFixed is not a function`; garnet names the method)
            if of == re.sub(r"TypeError: v\.(\w+ is not a function)", r"TypeError: \1", line):
                continue
            # (a string or null out of a file, or behind `as number`, where a number is asked for: docs/cast_to_number_design.md)
            if of is not None and (LOUD.search(of) or (loud_allowed and "TypeError: " in of)):
                loud += 1
                continue
            # (what a refused program would have logged before)
            if of is None and name[2] == "logged:" and any("TypeError: " in x for x in garnet[(*name[:2], "logged")]):
                continue
            wrong.append((name, line.split(" ", 3)[3:], of.split(" ", 3)[3:] if of else ["no answer"]))
    for kind, at in (("source", 0), ("carrier", 1), ("use", 2)):
        count = collections.Counter(name[at] for name, _, _ in wrong)
        print(f"by {kind}: " + ", ".join(f"{k} {n}" for k, n in count.most_common()))
    shown = collections.Counter()
    for name, node, garnet in wrong:
        shown[name[0]] += 1
        if shown[name[0]] <= 12:
            print("DIFF", *name, "| node:", *node, "| garnet:", *garnet)
    print(f"[nan table] cases={cases} diff={len(wrong)}" + (f" loud={loud}" if loud else ""))
    return len(wrong)
if __name__ == "__main__":
    first, rest = sys.argv[1], sys.argv[2:]
    if first == "--write":
        shard, shards = int(rest[1]), int(rest[2])
        every = [(s, c) for s in SOURCES for c in CARRIERS]
        write(rest[0], [(f"{s}.{c}", program(s, c)) for n, (s, c) in enumerate(every) if n % shards == shard])
    elif first == "--single":
        import random
        draw = random.Random(int(rest[2]))
        every = {(draw.choice(list(SOURCES)), draw.choice(list(CARRIERS)), draw.choice(list(USES))) for _ in range(int(rest[1]))}
        write(rest[0], [(f"{s}.{c}.{u}", program(s, c, [u])) for s, c, u in sorted(every)])
    elif first == "--compare":
        sys.exit(1 if compare(rest[0], os.environ.get("TSAOT_CHECKED_NUMBERS") == "1") else 0)
    else:
        print(program(first, rest[0], rest[1:]), end="")
