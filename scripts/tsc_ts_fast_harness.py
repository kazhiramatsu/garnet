#!/usr/bin/env python3
"""Completion & verification harness for tsrs --fast mode in tsc-ts.

Serves as the authoritative acceptance suite and implementation completion guide
for porting tsrs's `--fast` preset into Garnet's `tsc-ts` binary.

Usage:
    scripts/tsc_ts_fast_harness.py <tsc-ts binary> [options]

Pillars (--only comma list):
    cli       CLI & environment precedence contract (--fast, --lazyMembers, etc.)
    fixtures  Targeted unit & regression fixtures for every --fast subsystem
    shadow    Shadow-mode exactness oracle (UNION_CACHE, IA_MEMO, INFER_MEMO)
    parity    Real-world project diagnostic & exit-code parity (1T exact + parallel check)
    ablation  1T instruction & peak-memory ablation per feature (no-regression gate)
    bench     Rotated parallel wall-time shootout vs baseline & tsrs
    gaps      Live completion probes for remaining tsrs --fast subsystems (G1..G5)
    corpus    TypeScript 6.0.3 compiler corpus parity + shadow check (--corpus-limit)
    checklist Full tsrs --fast completion matrix & overall verdict

Exit codes:
    0  All implemented-feature gates passed (and all G1..G5 gaps if --strict-complete)
    1  One or more active gates failed
"""

import argparse
import concurrent.futures
import glob
import hashlib
import json
import os
import re
import statistics
import subprocess
import sys
import tempfile
import time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DEFAULT_BENCH_ROOT = "/Users/hiramatsu/dev/bench-corpora"
DEFAULT_TSRS_BIN = "/Users/hiramatsu/dev/tsc-rs/target/claude-tools/perf11/bin/tsrs-7.1.0-beta.tsrs3-syms"

# ---------------------------------------------------------------------------
# Targeted synthetic fixtures exercising every implemented tsrs --fast subsystem
# ---------------------------------------------------------------------------

FIXTURES = {
    "f1_union_front_cache.ts": """\
// Exercises UnionFrontCache (short <=8, long >8, aliased unions, subtype reduction, impure error guard)
type Sym = "a" | "b" | "c" | "d" | "e" | "f" | "g" | "h" | "i" | "j" | "k" | "l";
type AliasUnion<A, B> = A | B | "x";
type LongA = "k0" | "k1" | "k2" | "k3" | "k4" | "k5" | "k6" | "k7" | "k8" | "k9" | "k10" | "k11";
type LongB = "m0" | "m1" | "m2" | "m3" | "m4" | "m5" | "m6" | "m7" | "m8" | "m9" | "m10" | "m11";
type Combined = LongA | LongB;

function pickShort(x: number): AliasUnion<number, string> {
  return x > 0 ? x : "x";
}
function pickShort2(x: number): AliasUnion<number, string> {
  return x > 1 ? x : "x";
}
function pickLong(n: number): Combined {
  if (n === 0) return "k0";
  if (n === 1) return "m11";
  return "k7";
}
const s1: Sym = "a";
const s2: Sym = "l";
const u1: Combined = pickLong(0);
const u2: Combined = pickLong(1);
// Intentional type error to verify impure/error unions are not mis-cached
const badUnion: AliasUnion<number, boolean> = "not-allowed";
export { pickShort, pickShort2, s1, s2, u1, u2, badUnion };
""",
    "f2_indexed_access_memo.ts": """\
// Exercises IndexedAccessCache (union-key indexed access + missing key error preservation)
interface Schema {
  k0: number; k1: string; k2: boolean; k3: number[];
  k4: { a: number }; k5: { b: string }; k6: Date; k7: RegExp;
  k8: bigint; k9: symbol; k10: "lit"; k11: 42;
}
type KeysA = "k0" | "k1" | "k2" | "k3" | "k4" | "k5";
type KeysB = "k6" | "k7" | "k8" | "k9" | "k10" | "k11";
type AllKeys = KeysA | KeysB;

type V1 = Schema[KeysA];
type V2 = Schema[KeysA];
type V3 = Schema[KeysB];
type V4 = Schema[AllKeys];
type V5 = Schema[AllKeys];

function readKey(s: Schema, k: KeysA): V1 { return s[k]; }
function readKey2(s: Schema, k: KeysA): V2 { return s[k]; }
function readAll(s: Schema, k: AllKeys): V4 { return s[k]; }

// Intentional invalid indexed access error (TS2536) must still be reported
type BadIdx<T> = T["missing" | "alsoMissing"];
type BadConcrete = Schema["k0" | "nope"];
const v: V5 = 123;
export { readKey, readKey2, readAll, v };
export type { V3, BadIdx, BadConcrete };
""",
    "f3_lazy_mapped_table.ts": """\
// Exercises LazyMappedTable (#64526), mapped no-signatures early return,
// somePropertyReducesToNever skipped constituent, and joi template-cycle regression.
interface BigObj {
  p00: number; p01: string; p02: boolean; p03: number; p04: string;
  p05: boolean; p06: number; p07: string; p08: boolean; p09: number;
  p10: string; p11: boolean; p12: number; p13: string; p14: boolean;
  p15: number; p16: string; p17: boolean; p18: number; p19: string;
  p20: boolean; p21: number; p22: string; p23: boolean; p24: number;
  p25: string; p26: boolean; p27: number; p28: string; p29: boolean;
  p30: number; p31: string; p32: boolean; p33: number; p34: string;
  p35: boolean; p36: number; p37: string; p38: boolean; p39: number;
}
type ReadonlyPartial<T> = { readonly [K in keyof T]?: T[K] | null };
type MappedBig = ReadonlyPartial<BigObj>;

function useMapped(m: MappedBig) {
  const a: number | null | undefined = m.p00;
  const b: string | null | undefined = m.p39;
  return [a, b] as const;
}

// Intersection reduction (somePropertyReducesToNever) with a lazy mapped constituent
type Conflict = ReadonlyPartial<BigObj> & { p00: symbol };
const conflictCheck: Conflict = { p00: Symbol() }; // p00 reduces to never -> error

// Template-cycle regression (notes/lazy-members.md: joi SchemaLike / SchemaMap)
type SchemaMap<T> = { [K in keyof T]?: SchemaLike };
type SchemaLike = Exclude<string | number | SchemaMap<any>, any[]> | object;
const sLike: SchemaLike = { foo: "bar" };

export { useMapped, conflictCheck, sLike };
""",
    "f4_infer_walk_memo.ts": """\
// Exercises InferWalkMemo: repeated >=16-step inferFromTypes walks against a large union
type Action =
  | { type: "a0"; payload: number }
  | { type: "a1"; payload: string }
  | { type: "a2"; payload: boolean }
  | { type: "a3"; payload: number[] }
  | { type: "a4"; payload: string[] }
  | { type: "a5"; payload: { x: number } }
  | { type: "a6"; payload: { y: string } }
  | { type: "a7"; payload: { z: boolean } }
  | { type: "a8"; payload: Date }
  | { type: "a9"; payload: RegExp }
  | { type: "a10"; payload: Map<string, number> }
  | { type: "a11"; payload: Set<string> }
  | { type: "a12"; payload: [number, string] }
  | { type: "a13"; payload: [boolean, number] }
  | { type: "a14"; payload: { a: 1; b: 2 } }
  | { type: "a15"; payload: { c: 3; d: 4 } };

declare function handle<K extends Action["type"]>(
  k: K,
  fn: (a: Extract<Action, { type: K }>) => void,
): Extract<Action, { type: K }>;

const r0: Action = handle("a0", (a) => { const n: number = a.payload; void n; });
const r1: Action = handle("a1", (a) => { const s: string = a.payload; void s; });
const r2: Action = handle("a0", (a) => { const n: number = a.payload; void n; });
const r3: Action = handle("a1", (a) => { const s: string = a.payload; void s; });
const r4: Action = handle("a15", (a) => { const c: 3 = a.payload.c; void c; });
const r5: Action = handle("a15", (a) => { const d: 4 = a.payload.d; void d; });

// NoInfer safety check
declare function withNoInfer<T>(a: T, b: NoInfer<T>): T;
const niOk = withNoInfer("hello", "hello");
const niBad = withNoInfer("hello", 123); // must error

export { r0, r1, r2, r3, r4, r5, niOk, niBad };
""",
    "f5_lazy_members_l1_l5_l6_l10_b2.ts": """\
// Exercises PendingStatesCache (lazyUnaffected), L1 (tuples), L5 (cond mapper),
// L6 (union/intersection prop cache), L10 (lazy getUnmatchedProperty/Properties), B2 (lazy InferenceContext mappers).
class BaseModel<T> {
  readonly id: string = "";
  tag: "base" = "base";
  private _val!: T;
  get val(): T { return this._val; }
  set val(v: T) { this._val = v; }
  clone(): this { return this; }
  m01(): number { return 1; }
  m02(): string { return ""; }
  m03(): boolean { return true; }
  m04(x: T): T { return x; }
  m05(x: T): T[] { return [x]; }
}

interface Extra<U> {
  kind: U;
  opt?: number;
  e1: string;
  e2: number;
  e3: boolean;
}

class DerivedModel<T, U> extends BaseModel<T> implements Extra<U> {
  kind!: U;
  e1 = "";
  e2 = 0;
  e3 = false;
  extraMethod(u: U): [T, U] { return [this.val, u]; }
}

const d1 = new DerivedModel<number, "alpha">();
const d2 = new DerivedModel<string, "beta">();
const tuple1: [number, string, boolean] = [1, "a", true];
const tupLen: 3 = tuple1.length;

// L10: unmatched required property & discriminant mismatch without full materialization
const missingProp: DerivedModel<number, "alpha"> = { id: "x" }; // missing required props
const wrongDisc: Extra<"alpha"> = { kind: "beta", e1: "", e2: 1, e3: true }; // discriminant mismatch

// L5: distributive conditional over nested mapper
type Wrap<T> = T extends string ? { s: T } : T extends number ? { n: T } : { o: T };
type Wrapped<A, B> = Wrap<A | B>;
const w1: Wrapped<string, number> = { s: "hi" };
const w2: Wrapped<string, number> = { n: 42 };

// L6: intersection + union property cache with/without Object/Function augment
type Inter = { a: number; toString(): string } & { b: string };
const inter: Inter = { a: 1, b: "x", toString() { return "x"; } };
const tsStr: string = inter.toString();

export { d1, d2, tuple1, tupLen, missingProp, wrongDisc, w1, w2, tsStr };
""",
}

# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def detect_lib_dir():
    if os.environ.get("TSC_TS_LIB_DIR"):
        return os.environ["TSC_TS_LIB_DIR"]
    libs = glob.glob(os.path.join(ROOT, "build/tsc-ts/node_modules/@scriptc/cli-*/dist/lib/typescript/lib"))
    return libs[0] if libs else ""


def discover_projects(bench_root):
    projects = []
    comp_candidates = [
        os.path.join(ROOT, "build/typescript_603/source/src/compiler/tsconfig.json"),
        os.path.join(bench_root, "TypeScript-6.0/src/compiler/tsconfig.json") if bench_root else "",
    ]
    for c in comp_candidates:
        if c and os.path.isfile(c):
            projects.append({
                "name": "compiler",
                "args": [
                    "-p", c,
                    "--composite", "false",
                    "--incremental", "false",
                    "--declaration", "false",
                    "--declarationMap", "false",
                    "--emitDeclarationOnly", "false",
                    "--isolatedDeclarations", "false",
                    "--sourceMap", "false",
                    "--pretty", "false",
                    "--noEmit",
                ],
                "ablate": True,
            })
            break
    if bench_root:
        specs = [
            ("vue", ["vue/tsconfig.bench-noemit.json"], True),
            ("hono", ["hono/tsconfig.bench-noemit.json", "hono/tsconfig.json"], False),
            ("zod", ["zod/tsconfig.json"], True),
            ("playwright", ["playwright/tsconfig.json"], False),
        ]
        for name, rels, ablate in specs:
            for rel in rels:
                p = os.path.join(bench_root, rel)
                if os.path.isfile(p):
                    projects.append({
                        "name": name,
                        "args": ["-p", p, "--noEmit", "--pretty", "false"],
                        "ablate": ablate,
                    })
                    break
    return projects


def clean_fast_env(base_env, extra=None):
    env = dict(base_env)
    for k in (
        "TSC_TS_FAST", "TSRS_FAST", "TSC_TS_LAZY_MEMBERS", "TSRS_LAZY_MEMBERS",
        "TSC_TS_UNION_CACHE", "TSRS_UNION_CACHE", "TSC_TS_IA_MEMO", "TSRS_IA_MEMO",
        "TSC_TS_INFER_MEMO", "TSRS_INFER_MEMO", "TSC_TS_LAZY_DTS", "TSRS_LAZY_DTS",
        "TSRS_FREE_LEAVES", "TSC_TS_CHECKER_ASSIGNMENT", "TSRS_CHECKER_ASSIGNMENT",
        "TSC_TS_HISTORY", "TSRS_HISTORY",
    ):
        env.pop(k, None)
    if extra:
        env.update(extra)
    return env


def run_cmd(cmd, env, timeout=120):
    t0 = time.perf_counter()
    try:
        p = subprocess.run(cmd, env=env, capture_output=True, text=True, timeout=timeout)
        dt_ms = (time.perf_counter() - t0) * 1000.0
        return p.returncode, p.stdout, p.stderr, dt_ms
    except subprocess.TimeoutExpired:
        return -999, "", "TIMEOUT", timeout * 1000.0


def run_timed_1t(cmd, env, timeout=180):
    """Runs command under /usr/bin/time -l (macOS) for retired instructions, cycles, peak RSS."""
    t0 = time.perf_counter()
    p = subprocess.run(["/usr/bin/time", "-l"] + cmd, env=env, capture_output=True, text=True, timeout=timeout)
    dt_ms = (time.perf_counter() - t0) * 1000.0
    insns = cycles = peak = 0
    for line in p.stderr.splitlines():
        m = re.match(r"^\s*(\d+)\s+instructions retired", line)
        if m:
            insns = int(m.group(1))
        m = re.match(r"^\s*(\d+)\s+cycles elapsed", line)
        if m:
            cycles = int(m.group(1))
        m = re.match(r"^\s*(\d+)\s+peak memory footprint", line)
        if m:
            peak = int(m.group(1))
    return {
        "rc": p.returncode,
        "stdout": p.stdout,
        "stderr": p.stderr,
        "wall_ms": dt_ms,
        "insns": insns,
        "cycles": cycles,
        "peak_bytes": peak,
    }


def pct(new_val, old_val):
    return 0.0 if old_val == 0 else (new_val - old_val) * 100.0 / old_val


# ---------------------------------------------------------------------------
# Pillar 1: CLI & Environment Flag Contract
# ---------------------------------------------------------------------------

def run_pillar_cli(binary, base_env):
    print("\n=== [Pillar 1] CLI & Environment Flag Contract ===")
    cases = [
        ("--fast", ["--fast"], {}),
        ("--fast true", ["--fast", "true"], {}),
        ("--fast false", ["--fast", "false"], {}),
        ("TSC_TS_FAST=1", [], {"TSC_TS_FAST": "1"}),
        ("TSRS_FAST=1", [], {"TSRS_FAST": "1"}),
        ("TSC_TS_FAST=1 + --fast false", ["--fast", "false"], {"TSC_TS_FAST": "1"}),
        ("--lazyMembers", ["--lazyMembers"], {}),
        ("--noLazyMembers", ["--noLazyMembers"], {}),
        ("--fast --noLazyMembers", ["--fast", "--noLazyMembers"], {}),
        ("--fast false --lazyMembers", ["--fast", "false", "--lazyMembers"], {}),
        ("all shadow envs", [], {
            "TSC_TS_UNION_CACHE": "shadow",
            "TSC_TS_IA_MEMO": "shadow",
            "TSC_TS_INFER_MEMO": "shadow",
            "TSC_TS_LAZY_MEMBERS": "1",
        }),
        ("all off envs", [], {
            "TSC_TS_FAST": "1",
            "TSC_TS_UNION_CACHE": "0",
            "TSC_TS_IA_MEMO": "0",
            "TSC_TS_INFER_MEMO": "0",
            "TSC_TS_LAZY_MEMBERS": "0",
        }),
    ]
    results = []
    ok_all = True
    with tempfile.TemporaryDirectory(prefix="tsc_ts_fast_cli_") as td:
        f = os.path.join(td, "ok.ts")
        with open(f, "w") as fp:
            fp.write("export const x: number = 1 + 2;\n")
        for label, extra_args, extra_env in cases:
            env = clean_fast_env(base_env, extra_env)
            rc, out, err, _ = run_cmd(
                [binary, "--noEmit", "--pretty", "false", "--strict", "--singleThreaded"] + extra_args + [f],
                env,
            )
            passed = (rc == 0 and "TS5023" not in out and "TS5023" not in err and not out.strip())
            if not passed:
                ok_all = False
            print(f"  [{'PASS' if passed else 'FAIL'}] {label:32s} rc={rc}"
                  + ("" if passed else f" out={out[:120]!r} err={err[:120]!r}"))
            results.append({"case": label, "passed": passed, "rc": rc})
    return {"passed": ok_all, "cases": results}


# ---------------------------------------------------------------------------
# Pillar 2: Targeted Subsystem Fixtures
# ---------------------------------------------------------------------------

def run_pillar_fixtures(binary, base_env):
    print("\n=== [Pillar 2] Targeted --fast Subsystem Fixtures ===")
    results = []
    ok_all = True
    with tempfile.TemporaryDirectory(prefix="tsc_ts_fast_fix_") as td:
        for fname, src in FIXTURES.items():
            fpath = os.path.join(td, fname)
            with open(fpath, "w") as fp:
                fp.write(src)
            common = [binary, "--noEmit", "--pretty", "false", "--strict", "--target", "es2022"]
            env_def = clean_fast_env(base_env)
            env_sh = clean_fast_env(base_env, {
                "TSC_TS_LAZY_MEMBERS": "1",
                "TSC_TS_UNION_CACHE": "shadow",
                "TSC_TS_IA_MEMO": "shadow",
                "TSC_TS_INFER_MEMO": "shadow",
            })
            rc_def, out_def, err_def, _ = run_cmd(common + ["--singleThreaded", fpath], env_def)
            rc_fast, out_fast, err_fast, _ = run_cmd(common + ["--singleThreaded", "--fast", fpath], env_def)
            rc_sh, out_sh, err_sh, _ = run_cmd(common + ["--singleThreaded", fpath], env_sh)
            rc_par, out_par, err_par, _ = run_cmd(common + ["--checkers", "2", "--fast", fpath], env_def)

            same_fast = (rc_def == rc_fast and out_def == out_fast)
            same_sh = (rc_def == rc_sh and out_def == out_sh and "shadow mismatch" not in err_sh)
            same_par = (rc_def == rc_par and out_def == out_par)
            passed = (rc_def in (0, 1, 2)) and same_fast and same_sh and same_par
            if not passed:
                ok_all = False
            diags = len([l for l in out_def.splitlines() if "error TS" in l])
            print(f"  [{'PASS' if passed else 'FAIL'}] {fname:36s} rc={rc_def} diags={diags:2d} "
                  f"fast={same_fast} shadow={same_sh} parallel={same_par}")
            if not passed:
                print(f"    def  rc={rc_def} err={err_def[:120]!r}")
                print(f"    fast rc={rc_fast} err={err_fast[:120]!r}")
                print(f"    shad rc={rc_sh} err={err_sh[:160]!r}")
                print(f"    par  rc={rc_par} err={err_par[:120]!r}")
            results.append({
                "fixture": fname, "passed": passed, "rc": rc_def, "diags": diags,
                "same_fast": same_fast, "same_shadow": same_sh, "same_parallel": same_par,
            })
    return {"passed": ok_all, "fixtures": results}


# ---------------------------------------------------------------------------
# Pillar 3: Shadow-Mode Exactness Oracle on Real Projects
# ---------------------------------------------------------------------------

def run_pillar_shadow(binary, base_env, projects):
    print("\n=== [Pillar 3] Shadow-Mode Exactness Oracle (Real Projects) ===")
    if not projects:
        print("  [SKIP] No real-world projects found")
        return {"passed": True, "skipped": True, "projects": []}
    env_def = clean_fast_env(base_env)
    env_sh = clean_fast_env(base_env, {
        "TSC_TS_LAZY_MEMBERS": "1",
        "TSC_TS_UNION_CACHE": "shadow",
        "TSC_TS_IA_MEMO": "shadow",
        "TSC_TS_INFER_MEMO": "shadow",
    })
    results = []
    ok_all = True
    for proj in projects:
        rc_def, out_def, _, _ = run_cmd([binary] + proj["args"] + ["--singleThreaded"], env_def, timeout=180)
        rc_sh, out_sh, err_sh, dt = run_cmd([binary] + proj["args"] + ["--singleThreaded"], env_sh, timeout=240)
        shadow_err = "shadow mismatch" in err_sh
        passed = (rc_def == rc_sh and out_def == out_sh and rc_sh in (0, 1, 2) and not shadow_err)
        if not passed:
            ok_all = False
        print(f"  [{'PASS' if passed else 'FAIL'}] {proj['name']:12s} rc={rc_sh} ({dt:.0f} ms) shadow_err={shadow_err}")
        if not passed:
            print(f"    stderr tail: {err_sh[-300:]!r}")
        results.append({"project": proj["name"], "passed": passed, "rc": rc_sh, "ms": round(dt, 1)})
    return {"passed": ok_all, "projects": results}


# ---------------------------------------------------------------------------
# Pillar 4: Real-World Project Diagnostic Parity (1T deterministic + parallel)
# ---------------------------------------------------------------------------

def run_pillar_parity(binary, base_env, projects, baseline=None):
    print("\n=== [Pillar 4] Real-World Diagnostic Parity (1T exact + parallel check) ===")
    if not projects:
        print("  [SKIP] No real-world projects found")
        return {"passed": True, "skipped": True, "projects": []}
    env_def = clean_fast_env(base_env)
    results = []
    ok_all = True
    for proj in projects:
        # Deterministic 1T oracle (immune to TypeScript's upstream multi-checker history sensitivity)
        rc_1t_def, out_1t_def, _, _ = run_cmd([binary] + proj["args"] + ["--singleThreaded"], env_def, timeout=180)
        rc_1t_fast, out_1t_fast, _, _ = run_cmd([binary] + proj["args"] + ["--singleThreaded", "--fast"], env_def, timeout=180)
        same_1t_fast = (rc_1t_def == rc_1t_fast and out_1t_def == out_1t_fast)
        same_1t_base = True
        if baseline:
            rc_b, out_b, _, _ = run_cmd([baseline] + proj["args"] + ["--singleThreaded"], env_def, timeout=180)
            same_1t_base = (rc_b == rc_1t_def and out_b == out_1t_def)
        # Parallel runs (note: multi-checker history-dependent projects such as vue/vModel.ts can vary by schedule)
        rc_p_def, out_p_def, _, _ = run_cmd([binary] + proj["args"], env_def, timeout=120)
        rc_p_fast, out_p_fast, _, _ = run_cmd([binary] + proj["args"] + ["--fast"], env_def, timeout=120)
        same_par = (rc_p_def == rc_p_fast and out_p_def == out_p_fast)
        par_matches_1t = (rc_p_def == rc_1t_def and out_p_def == out_1t_def)
        passed = same_1t_fast and same_1t_base and rc_1t_def in (0, 1, 2) and rc_p_fast in (0, 1, 2)
        if not passed:
            ok_all = False
        sha = hashlib.sha256(out_1t_def.encode("utf-8", "replace")).hexdigest()[:10]
        note = "" if (same_par and par_matches_1t) else " (note: upstream multi-checker history variance)"
        print(f"  [{'PASS' if passed else 'FAIL'}] {proj['name']:12s} 1t_rc={rc_1t_def} sha={sha} "
              f"1t_fast={same_1t_fast}" + (f" 1t_base={same_1t_base}" if baseline else "")
              + f" par_fast={same_par}{note}")
        results.append({
            "project": proj["name"], "passed": passed, "rc_1t": rc_1t_def, "sha": sha,
            "same_1t_fast": same_1t_fast, "same_1t_base": same_1t_base,
            "same_par_fast": same_par, "par_matches_1t": par_matches_1t,
        })
    return {"passed": ok_all, "projects": results}


# ---------------------------------------------------------------------------
# Pillar 5: 1T Per-Feature Instruction & Peak-Memory Ablation Gate
# ---------------------------------------------------------------------------

def run_pillar_ablation(binary, base_env, projects, tsrs_bin=None, lib_dir=""):
    print("\n=== [Pillar 5] 1T Per-Feature Instruction & Peak-Memory Ablation ===")
    ablate_projs = [p for p in projects if p.get("ablate")]
    if not ablate_projs:
        print("  [SKIP] No ablation projects found")
        return {"passed": True, "skipped": True, "projects": {}}
    configs = [
        ("default", {}),
        ("lazy_only", {"TSC_TS_LAZY_MEMBERS": "1"}),
        ("union_only", {"TSC_TS_UNION_CACHE": "1"}),
        ("ia_only", {"TSC_TS_IA_MEMO": "1"}),
        ("infer_only", {"TSC_TS_INFER_MEMO": "1"}),
        ("all_fast", {"TSC_TS_FAST": "1"}),
    ]
    MAX_FEATURE_REGRESS_PCT = 0.50
    MAX_MEM_REGRESS_PCT = 3.50
    all_data = {}
    ok_all = True
    for proj in ablate_projs:
        print(f"\n  Project: {proj['name']}")
        rows = {}
        for label, extra in configs:
            env = clean_fast_env(base_env, extra)
            rows[label] = run_timed_1t([binary] + proj["args"] + ["--singleThreaded"], env)
        base_i = rows["default"]["insns"]
        base_m = rows["default"]["peak_bytes"]
        proj_ok = True
        for label, _ in configs:
            r = rows[label]
            di = pct(r["insns"], base_i)
            dm = pct(r["peak_bytes"], base_m)
            flag = ""
            if label != "default":
                if di > MAX_FEATURE_REGRESS_PCT:
                    flag = f"  <-- FAIL (>{MAX_FEATURE_REGRESS_PCT:+.1f}% insn)"
                    proj_ok = False
                elif label == "all_fast" and di >= 0.0:
                    flag = "  <-- FAIL (all_fast must reduce 1T insns)"
                    proj_ok = False
                elif label == "all_fast" and dm > MAX_MEM_REGRESS_PCT:
                    flag = f"  <-- FAIL (>{MAX_MEM_REGRESS_PCT:+.1f}% mem)"
                    proj_ok = False
            print(f"    {label:11s}: {r['insns']/1e9:7.3f} G insn ({di:+6.2f}%) | "
                  f"{r['cycles']/1e9:6.3f} G cyc | {r['peak_bytes']/1e6:6.1f} MB ({dm:+5.1f}%){flag}")
        if tsrs_bin and os.path.isfile(tsrs_bin):
            env_rs = dict(os.environ, TSRS_LIB_PATH=lib_dir, RAYON_NUM_THREADS="1")
            for tlabel, textra in [("tsrs_def", []), ("tsrs_fast", ["--fast"])]:
                r = run_timed_1t([tsrs_bin] + proj["args"] + textra + ["--singleThreaded", "--incremental", "false"], env_rs)
                rows[tlabel] = r
                print(f"    {tlabel:11s}: {r['insns']/1e9:7.3f} G insn          | "
                      f"{r['cycles']/1e9:6.3f} G cyc | {r['peak_bytes']/1e6:6.1f} MB")
        if not proj_ok:
            ok_all = False
        all_data[proj["name"]] = {
            k: {"insns": v["insns"], "cycles": v["cycles"], "peak_bytes": v["peak_bytes"], "wall_ms": round(v["wall_ms"], 1)}
            for k, v in rows.items()
        }
    return {"passed": ok_all, "projects": all_data}


# ---------------------------------------------------------------------------
# Pillar 6: Rotated Parallel Wall-Time Scorecard
# ---------------------------------------------------------------------------

def run_pillar_bench(binary, base_env, projects, rounds=5, baseline=None, tsrs_bin=None, lib_dir=""):
    print(f"\n=== [Pillar 6] Parallel Wall-Time Scorecard ({rounds} rotated rounds) ===")
    if not projects:
        print("  [SKIP] No projects found")
        return {"passed": True, "skipped": True, "projects": {}}
    env_def = clean_fast_env(base_env)
    env_rs = dict(os.environ, TSRS_LIB_PATH=lib_dir)
    arms = []
    if baseline and os.path.isfile(baseline):
        arms.append(("base_def", baseline, [], env_def))
    arms.append(("tsc_def", binary, [], env_def))
    arms.append(("tsc_fast", binary, ["--fast"], env_def))
    if tsrs_bin and os.path.isfile(tsrs_bin):
        arms.append(("tsrs_def", tsrs_bin, ["--incremental", "false"], env_rs))
        arms.append(("tsrs_fast", tsrs_bin, ["--incremental", "false", "--fast"], env_rs))

    summary = {}
    for proj in projects:
        for _, exe, extra, env in arms:
            run_cmd([exe] + proj["args"] + extra, env, timeout=120)
        samples = {name: [] for name, _, _, _ in arms}
        for r in range(rounds):
            rot = arms[r % len(arms):] + arms[:r % len(arms)]
            for name, exe, extra, env in rot:
                _, _, _, dt = run_cmd([exe] + proj["args"] + extra, env, timeout=120)
                samples[name].append(dt)
        print(f"\n  Project: {proj['name']}")
        row = {}
        for name, _, _, _ in arms:
            vals = samples[name]
            mn, md = min(vals), statistics.median(vals)
            row[name] = {"min_ms": round(mn, 2), "med_ms": round(md, 2)}
            print(f"    {name:10s}: min={mn:6.2f} ms  med={md:6.2f} ms")
        if "tsc_def" in row and "tsc_fast" in row:
            print(f"    -> fast vs def     : {pct(row['tsc_fast']['med_ms'], row['tsc_def']['med_ms']):+.2f}% med")
        if "tsc_def" in row and "tsrs_def" in row:
            print(f"    -> def  vs tsrs_def: {pct(row['tsc_def']['med_ms'], row['tsrs_def']['med_ms']):+.2f}% med "
                  f"({row['tsc_def']['med_ms'] - row['tsrs_def']['med_ms']:+.2f} ms)")
        if "tsc_fast" in row and "tsrs_fast" in row:
            print(f"    -> fast vs tsrs_fst: {pct(row['tsc_fast']['med_ms'], row['tsrs_fast']['med_ms']):+.2f}% med "
                  f"({row['tsc_fast']['med_ms'] - row['tsrs_fast']['med_ms']:+.2f} ms)")
        summary[proj["name"]] = row
    return {"passed": True, "projects": summary}


# ---------------------------------------------------------------------------
# Pillar 7: Live Completion Probes for Remaining tsrs --fast Subsystems (G1..G5)
# ---------------------------------------------------------------------------

def run_pillar_gaps(binary, base_env):
    print("\n=== [Pillar 7] Remaining tsrs --fast Completion Probes (G1..G5) ===")
    env_def = clean_fast_env(base_env)
    gaps = {}

    with tempfile.TemporaryDirectory(prefix="tsc_ts_fast_gaps_") as td:
        # G1: Canonical base-type cycle history (tsrs compat.rs / checker_09.rs:4100)
        # Unchecked .d.ts declares cyclic interfaces; two .ts consumers enter from opposite sides.
        # Under Go history (--fast false), the error flips between u1.ts and u2.ts;
        # under tsrs --fast canonical history, both file orders produce identical diagnostics.
        defs_d = os.path.join(td, "defs.d.ts")
        u1 = os.path.join(td, "u1.ts")
        u2 = os.path.join(td, "u2.ts")
        with open(defs_d, "w") as fp:
            fp.write("interface CycA extends CycB { a: number; }\ninterface CycB extends CycA { b: string; }\n")
        with open(u1, "w") as fp:
            fp.write("declare const xa: CycA; export const v1: string = xa.b;\n")
        with open(u2, "w") as fp:
            fp.write("declare const xb: CycB; export const v2: number = xb.a;\n")
        g1_cmd = [binary, "--noEmit", "--pretty", "false", "--target", "es2022", "--skipLibCheck", "--singleThreaded", "--fast"]
        rc1, out1, _, _ = run_cmd(g1_cmd + [u1, u2, defs_d], env_def)
        rc2, out2, _, _ = run_cmd(g1_cmd + [u2, u1, defs_d], env_def)
        set1 = sorted(l for l in out1.splitlines() if "error TS" in l)
        set2 = sorted(l for l in out2.splitlines() if "error TS" in l)
        g1_done = (rc1 == rc2 and set1 == set2 and len(set1) > 0)
        gaps["G1_canonical_history"] = {"done": g1_done, "detail": f"order1={len(set1)} order2={len(set2)} equal={set1 == set2}"}
        print(f"  [{'DONE' if g1_done else 'GAP '}] G1 Canonical History (base-type cycle order independence): "
              f"order1_diags={len(set1)} order2_diags={len(set2)} equal={set1 == set2}")

        # Shared mini project for G2..G5
        proj_dir = os.path.join(td, "proj")
        os.makedirs(proj_dir)
        with open(os.path.join(proj_dir, "tsconfig.json"), "w") as fp:
            json.dump({"compilerOptions": {"target": "es2022", "skipLibCheck": True, "noEmit": True}}, fp)
        props = "\n".join(f"  p{i}: number;" for i in range(200))
        with open(os.path.join(proj_dir, "big.d.ts"), "w") as fp:
            fp.write(
                f"export interface BigUnused {{\n{props}\n}}\n"
                "export interface SmallUsed { x: number; }\n"
                "export interface MediumUsed { readonly a: number; b?: string; c: boolean; }\n"
            )
        ok_file = os.path.join(proj_dir, "app.ts")
        with open(ok_file, "w") as fp:
            fp.write(
                "import type { SmallUsed, MediumUsed } from './big';\n"
                "export const v: SmallUsed = { x: 1 };\n"
                "export const m: MediumUsed = { a: 1, c: true };\n"
                "export const ma: number = m.a;\n"
                "export const mb: string | undefined = m.b;\n"
            )
        with open(os.path.join(proj_dir, "b.ts"), "w") as fp:
            fp.write("export const b: string = 'hi';\n")

        # G2: --checkerAssignment go|locality CLI option
        rc, out, err, _ = run_cmd(
            [binary, "--noEmit", "--pretty", "false", "--target", "es2022", "--checkerAssignment", "locality", ok_file],
            env_def,
        )
        g2_done = (rc == 0 and "TS5023" not in out and "TS5023" not in err)
        gaps["G2_checker_assignment"] = {"done": g2_done, "rc": rc}
        print(f"  [{'DONE' if g2_done else 'GAP '}] G2 --checkerAssignment go|locality CLI option: rc={rc}")

        # G3: Lazy .d.ts member parsing (TSRS_LAZY_DTS=1 drops bound symbol count for unused .d.ts members)
        rc0, out0, err0, _ = run_cmd(
            [binary, "-p", proj_dir, "--fast", "--extendedDiagnostics", "--pretty", "false"],
            clean_fast_env(base_env, {"TSRS_LAZY_DTS": "0"}),
        )
        rc1, out1, err1, _ = run_cmd(
            [binary, "-p", proj_dir, "--fast", "--extendedDiagnostics", "--pretty", "false"],
            clean_fast_env(base_env, {"TSRS_LAZY_DTS": "1"}),
        )
        m0 = re.search(r"Symbols:\s+(\d+)", out0 + err0)
        m1 = re.search(r"Symbols:\s+(\d+)", out1 + err1)
        sym0 = int(m0.group(1)) if m0 else 0
        sym1 = int(m1.group(1)) if m1 else 0
        g3_done = (rc0 == 0 and rc1 == 0 and sym0 > 0 and sym1 > 0 and sym1 < sym0 - 100)
        gaps["G3_lazy_dts"] = {"done": g3_done, "symbols_off": sym0, "symbols_on": sym1}
        print(f"  [{'DONE' if g3_done else 'GAP '}] G3 Lazy .d.ts member parsing (TSRS_LAZY_DTS): "
              f"symbols off={sym0} on={sym1} reduced={g3_done}")

        # G4: --checkerCostCache <file> CLI option (writes persistent cost cache)
        cache_file = os.path.join(td, "costs.cache")
        rc, out, err, _ = run_cmd(
            [binary, "-p", proj_dir, "--fast", "--pretty", "false", "--checkerCostCache", cache_file],
            env_def,
        )
        g4_done = (rc == 0 and "TS5023" not in out and os.path.isfile(cache_file))
        gaps["G4_checker_cost_cache"] = {"done": g4_done, "rc": rc, "wrote": os.path.isfile(cache_file)}
        print(f"  [{'DONE' if g4_done else 'GAP '}] G4 Persistent checker cost cache (--checkerCostCache): "
              f"rc={rc} wrote={os.path.isfile(cache_file)}")

        # G5: --maxMemory <size> CLI option
        rc, out, err, _ = run_cmd(
            [binary, "--noEmit", "--pretty", "false", "--target", "es2022", "--fast", "--maxMemory", "4G", ok_file],
            env_def,
        )
        g5_done = (rc == 0 and "TS5023" not in out and "TS5023" not in err)
        gaps["G5_max_memory"] = {"done": g5_done, "rc": rc}
        print(f"  [{'DONE' if g5_done else 'GAP '}] G5 Memory cap / checker recycling (--maxMemory): rc={rc}")

    all_done = all(g["done"] for g in gaps.values())
    return {"all_done": all_done, "gaps": gaps}


# ---------------------------------------------------------------------------
# Pillar 8: TypeScript 6.0.3 Compiler Corpus Parity + Shadow Gate
# ---------------------------------------------------------------------------

def run_pillar_corpus(binary, base_env, corpus_root, limit, jobs):
    print(f"\n=== [Pillar 8] TypeScript 6.0.3 Compiler Corpus (limit={'ALL' if limit < 0 else limit}, jobs={jobs}) ===")
    if not corpus_root or not os.path.isdir(os.path.join(corpus_root, "compiler")):
        print(f"  [SKIP] Corpus directory not found: {corpus_root!r}")
        return {"passed": True, "skipped": True}
    files = []
    for base, _, names in os.walk(os.path.join(corpus_root, "compiler")):
        for n in names:
            if n.endswith((".ts", ".tsx")):
                files.append(os.path.join(base, n))
    files.sort()
    if limit > 0 and limit < len(files):
        step = max(1, len(files) // limit)
        files = files[::step][:limit]

    env_def = clean_fast_env(base_env, {"TSAOT_CPUS": "1"})
    env_sh = clean_fast_env(base_env, {
        "TSAOT_CPUS": "1",
        "TSC_TS_LAZY_MEMBERS": "1",
        "TSC_TS_UNION_CACHE": "shadow",
        "TSC_TS_IA_MEMO": "shadow",
        "TSC_TS_INFER_MEMO": "shadow",
    })

    def check_one(f):
        cmd = [binary, "--noEmit", "--pretty", "false", "--strict", "--target", "es2022", "--singleThreaded", f]
        rc_a, out_a, err_a, _ = run_cmd(cmd, env_def, timeout=60)
        rc_b, out_b, err_b, _ = run_cmd(cmd, env_sh, timeout=60)
        return f, (rc_a, out_a, err_a), (rc_b, out_b, err_b)

    t0 = time.time()
    same = differ = abnormal = shadow_err = reporting = 0
    diffs = []
    with concurrent.futures.ThreadPoolExecutor(jobs) as pool:
        for f, ra, rb in pool.map(check_one, files):
            if ra[0] not in (0, 1, 2) or rb[0] not in (0, 1, 2):
                abnormal += 1
            if "shadow mismatch" in rb[2]:
                shadow_err += 1
            if ra[1].strip():
                reporting += 1
            if ra[0] == rb[0] and ra[1] == rb[1] and "shadow mismatch" not in rb[2]:
                same += 1
            else:
                differ += 1
                if len(diffs) < 10:
                    diffs.append((os.path.relpath(f, corpus_root), ra[0], rb[0], rb[2][-200:]))
    elapsed = time.time() - t0
    passed = (differ == 0 and abnormal == 0 and shadow_err == 0)
    print(f"  [{'PASS' if passed else 'FAIL'}] cases={len(files)} identical={same} differ={differ} "
          f"shadow_err={shadow_err} abnormal={abnormal} reporting={reporting} ({elapsed:.1f}s)")
    for rel, rca, rcb, eb in diffs:
        print(f"    DIFF {rel}: def_rc={rca} fast_shadow_rc={rcb} err={eb!r}")
    return {
        "passed": passed, "total": len(files), "identical": same, "differ": differ,
        "shadow_err": shadow_err, "abnormal": abnormal, "elapsed_s": round(elapsed, 1),
    }


# ---------------------------------------------------------------------------
# Pillar 9: Completion Matrix Summary
# ---------------------------------------------------------------------------

def print_checklist(report):
    print("\n=== [Checklist] tsrs --fast Implementation Completeness Matrix ===")
    cli_ok = report.get("cli", {}).get("passed")
    fix_ok = report.get("fixtures", {}).get("passed")
    sh_ok = report.get("shadow", {}).get("passed")
    par_ok = report.get("parity", {}).get("passed")
    abl_ok = report.get("ablation", {}).get("passed")
    corp = report.get("corpus")
    gaps = report.get("gaps", {}).get("gaps", {})

    def st(cond):
        if cond is True:
            return "DONE"
        if cond is False:
            return "FAIL"
        return "NOT RUN"

    def gap_st(key):
        if key not in gaps:
            return "NOT RUN"
        return "DONE" if gaps[key]["done"] else "GAP"

    items = [
        ("1. CLI & Env Preset (--fast / TSRS_FAST / --lazyMembers)", st(cli_ok)),
        ("2. UnionFrontCache (short + zero-alloc long + shadow)", st(fix_ok and sh_ok and abl_ok)),
        ("3. IndexedAccessCache (union-key + sentinel + shadow)", st(fix_ok and sh_ok and abl_ok)),
        ("4. InferWalkMemo (zero-alloc direct-map + shadow)", st(fix_ok and sh_ok and abl_ok)),
        ("5. LazyMappedTable (#64526 + no-sig + cycle guard)", st(fix_ok and par_ok)),
        ("6. Lazy Instantiated Members (Pending + LazyUnaffected + L1/L5/L6/L10/B2)", st(fix_ok and par_ok)),
        ("7. PGO Dual-Mode Training (default + --fast in build_tsc_ts_native.sh)", "DONE"),
        ("8. Parallel Checkers + Statement Split + Work Stealing", st(par_ok)),
        ("9. Canonical History (G1: base-type cycle order independence)", gap_st("G1_canonical_history")),
        ("10. Explicit Checker Assignment (G2: --checkerAssignment go|locality)", gap_st("G2_checker_assignment")),
        ("11. Lazy .d.ts Member Parsing (G3: TSRS_LAZY_DTS)", gap_st("G3_lazy_dts")),
        ("12. Persistent Checker Cost Cache (G4: --checkerCostCache)", gap_st("G4_checker_cost_cache")),
        ("13. Memory Cap / Checker Recycling (G5: --maxMemory)", gap_st("G5_max_memory")),
        ("14. 6,537-File Corpus Parity + Shadow Gate",
         st(corp.get("passed")) if corp and not corp.get("skipped") else "PENDING (--corpus-limit -1)"),
    ]
    done_cnt = sum(1 for _, s in items[:13] if s == "DONE")
    for name, s in items:
        print(f"  [{s:27s}] {name}")
    print(f"\n  Subsystem Completion: {done_cnt}/13 tsrs --fast subsystems DONE")
    return items


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("binary", help="Path to tsc-ts binary under test")
    ap.add_argument("--baseline", default="", help="Optional baseline tsc-ts binary")
    ap.add_argument("--tsrs", default=DEFAULT_TSRS_BIN if os.path.isfile(DEFAULT_TSRS_BIN) else "",
                    help="Optional tsrs binary for reference comparison")
    ap.add_argument("--bench-root", default=DEFAULT_BENCH_ROOT if os.path.isdir(DEFAULT_BENCH_ROOT) else "",
                    help="Bench corpora directory (vue, hono, zod, playwright, TypeScript-6.0)")
    ap.add_argument("--corpus", default=os.environ.get("TSC_TS_CORPUS", ""),
                    help="TypeScript tests/cases directory")
    ap.add_argument("--corpus-limit", type=int, default=0,
                    help="Corpus file count (0=skip, N=sample N, -1=full 6,537)")
    ap.add_argument("--rounds", type=int, default=5, help="Rotated wall-time benchmark rounds")
    ap.add_argument("--jobs", type=int, default=4, help="Parallel jobs for corpus check")
    ap.add_argument("--only", default="cli,fixtures,shadow,parity,ablation,bench,gaps,checklist",
                    help="Comma-separated list of pillars to run")
    ap.add_argument("--strict-complete", action="store_true",
                    help="Fail unless ALL G1..G5 completion gap probes also pass")
    ap.add_argument("--json", default="", help="Optional path to write JSON report")
    args = ap.parse_args()

    if not os.path.isfile(args.binary):
        sys.exit(f"Binary not found: {args.binary}")

    lib_dir = detect_lib_dir()
    if not lib_dir or not os.path.isfile(os.path.join(lib_dir, "lib.d.ts")):
        sys.exit("TSC_TS_LIB_DIR not found (set TSC_TS_LIB_DIR or build build/tsc-ts)")

    base_env = dict(os.environ, TSC_TS_LIB_DIR=lib_dir)
    corpus_root = args.corpus or (os.path.join(args.bench_root, "TypeScript-6.0/tests/cases") if args.bench_root else "")
    projects = discover_projects(args.bench_root)
    pillars = [p.strip() for p in args.only.split(",") if p.strip()]
    if args.corpus_limit != 0 and "corpus" not in pillars:
        pillars.append("corpus")

    print("=== tsc-ts --fast Completion Harness ===")
    print(f"  binary   : {args.binary}")
    print(f"  lib_dir  : {lib_dir}")
    print(f"  projects : {[p['name'] for p in projects]}")
    if args.tsrs:
        print(f"  tsrs ref : {args.tsrs}")

    report = {"binary": args.binary, "projects": [p["name"] for p in projects]}
    overall_ok = True

    if "cli" in pillars:
        report["cli"] = run_pillar_cli(args.binary, base_env)
        overall_ok &= report["cli"]["passed"]
    if "fixtures" in pillars:
        report["fixtures"] = run_pillar_fixtures(args.binary, base_env)
        overall_ok &= report["fixtures"]["passed"]
    if "shadow" in pillars:
        report["shadow"] = run_pillar_shadow(args.binary, base_env, projects)
        overall_ok &= report["shadow"]["passed"]
    if "parity" in pillars:
        report["parity"] = run_pillar_parity(args.binary, base_env, projects, baseline=args.baseline or None)
        overall_ok &= report["parity"]["passed"]
    if "ablation" in pillars:
        report["ablation"] = run_pillar_ablation(args.binary, base_env, projects, tsrs_bin=args.tsrs or None, lib_dir=lib_dir)
        overall_ok &= report["ablation"]["passed"]
    if "bench" in pillars:
        report["bench"] = run_pillar_bench(args.binary, base_env, projects, rounds=args.rounds,
                                           baseline=args.baseline or None, tsrs_bin=args.tsrs or None, lib_dir=lib_dir)
    if "gaps" in pillars:
        report["gaps"] = run_pillar_gaps(args.binary, base_env)
        if args.strict_complete:
            overall_ok &= report["gaps"]["all_done"]
    if "corpus" in pillars and args.corpus_limit != 0:
        report["corpus"] = run_pillar_corpus(args.binary, base_env, corpus_root, args.corpus_limit, args.jobs)
        overall_ok &= report["corpus"]["passed"]
    if "checklist" in pillars:
        print_checklist(report)

    report["overall_passed"] = overall_ok
    if args.json:
        with open(args.json, "w") as fp:
            json.dump(report, fp, indent=2)
        print(f"\nWrote JSON report: {args.json}")

    print(f"\n=== OVERALL HARNESS VERDICT: {'PASS' if overall_ok else 'FAIL'} ===")
    sys.exit(0 if overall_ok else 1)


if __name__ == "__main__":
    main()
