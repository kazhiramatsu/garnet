#!/usr/bin/env python3
"""Exercise --fast parsing, resolution, scheduling and type checking in a native tsc-ts build.

    TSC_TS_LIB_DIR=... python3 tests/tsc_ts_fast.py build/up/tsc-ts [--gc]

The optional GC checks exercise the threaded native runtime.
"""

import argparse
import json
import os
from pathlib import Path
import re
import runpy
import subprocess
import tempfile


def check(binary, root, single, fast, *extra, settings=None):
    command = [binary, '-p', str(root), '--pretty', 'false', '--incremental', 'false']
    if single:
        command.append('--singleThreaded')
    if fast:
        command.append('--fast')
    env = {k: v for k, v in os.environ.items() if not k.startswith('TSC_TS_') or k == 'TSC_TS_LIB_DIR'}
    env['TSC_TS_CACHE'] = '0'
    if single:
        env['TSC_TS_PARSE_THREADS'] = '1'
    if settings:
        env.update(settings)
    proc = subprocess.run(command + list(extra), cwd=root, env=env, capture_output=True, text=True, timeout=30)
    return proc.returncode, proc.stdout, proc.stderr


def exercise(binary, root, label, main, declaration='', expected=(), dependency=False, extra=()):
    (root / 'main.ts').write_text(main, encoding='utf-8')
    (root / 'node_modules/sample/index.d.ts').write_text(declaration, encoding='utf-8')
    for single in (True, False):
        regular = check(binary, root, single, False, *extra)
        codes = re.findall(r'error (TS\d+):', regular[1])
        if sorted(codes) != sorted(expected) or regular[0] != (2 if expected else 0) or regular[2]:
            raise AssertionError((label, single, 'unexpected reference diagnostics', regular))
        actual = check(binary, root, single, True, *extra)
        if actual != regular:
            raise AssertionError((label, single, 'fast diagnostics', actual, regular))
        if dependency:
            baseline = check(binary, root, single, False, '--listFilesOnly')
            files = check(binary, root, single, True, '--listFilesOnly')
            if files != baseline or 'sub.d.ts' not in files[1]:
                raise AssertionError((label, single, 'dependency list', files, baseline))
    print('PASS', label)


def gc_budgets(binary, root):
    benchmark = Path(__file__).resolve().parents[1] / 'scripts' / 'tsc_ts_vs_tsrs.py'
    summarize = runpy.run_path(str(benchmark))['gc_summary']
    # Workers log when they finish, and a pause ending exactly when another
    # starts must not contribute to the overlap.
    sample = summarize("""[gc] pid=2 worker=1 kind=young start_ms=2.250 pause_ms=0.250 young_bytes=524288 limit=cells
[gc] pid=2 worker=2 kind=full start_ms=1.500 pause_ms=1.000 young_bytes=524288 limit=heap
[gc] pid=2 worker=3 kind=young start_ms=2.500 pause_ms=1.250 young_bytes=524288
""")
    if summarize('') is not None or sample != dict(budgets=[], young=2, full=1, peak_concurrent=2,
                                                   sum_pause_ms=2.5, max_pause_ms=1.25,
                                                   limits={'cells': 1, 'heap': 1, 'unknown': 1}):
        raise AssertionError(('GC overlap', sample))
    # The CLI and the parse-to-check transition both request budgets. A
    # caller's explicit GC thresholds must survive either path.
    settings = dict(TSAOT_GC_TRACE='1', TSAOT_GC_NURSERY_BYTES='524288',
                    TSAOT_GC_YOUNG_THRESHOLD='8192', TSAOT_GC_PAYLOAD_BUDGET_BYTES='4194304')
    for single in (True, False):
        args = () if single else ('--checkers', '4')
        expected = check(binary, root, single, True, *args)
        rc, out, trace = check(binary, root, single, True, *args, settings=settings)
        if (rc, out) != expected[:2]:
            raise AssertionError(('forced collections changed diagnostics', single, rc, out))
        events = [dict(re.findall(r'(\w+)=([\w.]+)', line))
                  for line in trace.splitlines() if line.startswith('[gc] ')]
        budgets = [event for event in events if event['kind'] == 'budget']
        if not budgets or not single and not any(b['worker'] != '0' for b in budgets):
            raise AssertionError(('expected isolate budgets', single, trace[:1000]))
        for b in budgets:
            if (b['young_bytes'], b['young_cells'], b['payload_bytes']) != ('524288', '8192', '4194304'):
                raise AssertionError(('ignored explicit GC thresholds', single, b))
        pauses = [event for event in events if event['kind'] in ('young', 'full')]
        summary = summarize(trace)
        if (summary is None or len(summary['budgets']) != len(budgets)
                or summary['young'] + summary['full'] != len(pauses)):
            raise AssertionError(('incomplete GC trace', summary, trace[:1000]))
        if single and not pauses:
            raise AssertionError(('no collection with tiny nursery', trace[:1000]))
        if any(float(p['pause_ms']) < 0 or float(p['start_ms']) < 0 for p in pauses):
            raise AssertionError(('invalid GC timing', pauses))
        # A byte override alone must let the implicit cell count grow.
        # Conversely, a cell override must not shrink the worker's byte budget.
        for byte_limit, cell_limit in [('268435456', ''), ('', '4194304'), ('268435456', '16384')]:
            settings2 = dict(TSAOT_GC_TRACE='1', TSAOT_GC_NURSERY_BYTES=byte_limit,
                             TSAOT_GC_YOUNG_THRESHOLD=cell_limit, TSAOT_GC_PAYLOAD_BUDGET_BYTES='')
            rc, out, trace = check(binary, root, single, True, *args, settings=settings2)
            summary = summarize(trace)
            if (rc, out) != expected[:2] or not summary or not summary['budgets']:
                raise AssertionError(('changed diagnostics or missing budgets', single, settings2, rc, out, trace[:500]))
            for b in summary['budgets']:
                if (b['young_cells'] != int(cell_limit or '4194304') or
                        (byte_limit and b['young_bytes'] != int(byte_limit)) or
                        (not byte_limit and b['worker'] and b['young_bytes'] < 256 << 20)):
                    raise AssertionError(('unexpected young generation limits', single, settings2, b))
    print('PASS explicit GC budgets and collection trace')


def declaration_ranges(binary, root, options):
    sub = root / 'ranges'
    sub.mkdir()
    files = ['large.d.ts']
    for i in range(10):
        files.append(f'consumer{i}.ts')
        (sub / files[-1]).write_text(f'import type {{ Entry{i} }} from "./large"; export type T = Entry{i};\n')
    config = dict(options, skipLibCheck=False)
    (sub / 'tsconfig.json').write_text(json.dumps(dict(compilerOptions=config, files=files)))
    lib = sub / 'large.d.ts'
    # Each top-level statement must be checked, even when it is not referenced.
    header = 'export interface Box<T extends string> { value: T; }\n'
    body = ''.join(f'export interface Entry{i} extends Box<"Entry{i}"> {{ '
                   f'index: {i}; apply(arg: Box<"field{i}">): Entry{(i + 1) % 4800}; }}\n'
                   for i in range(4800))
    bad = 'export type Bad = Box<123>;\n'
    settings = dict(TSC_TS_CHECKERS_TRACE='1', TSC_TS_FAST_LOCALITY='1', TSAOT_CPUS='4')
    for case, suffix, expected in (
        ('clean', '', []),
        ('errors', bad + 'export type Other = NoSuchName;\n', ['TS2344', 'TS2304']),
        ('directive', '// @ts-expect-error\n' + bad, []),
        ('unused', '// @ts-expect-error\nexport type Good = Box<"ok">;\n', ['TS2578']),
        ('executable', '1 + 2;\n3 + 4;\n', ['TS1036']),
    ):
        lib.write_text(header + body + suffix)
        single = check(binary, sub, True, True)
        if re.findall(r'error (TS\d+):', single[1]) != expected or single[0] != (2 if expected else 0):
            raise AssertionError(('reference declaration', case, single))
        for enabled in (False, True):
            rc, out, trace = check(binary, sub, False, True, '--checkers', '4',
                                   settings=settings if enabled else dict(settings, TSC_TS_RANGES='0'))
            if (rc, out) != single[:2]:
                raise AssertionError(('declaration ranges', case, enabled, rc, out, single))
            split = enabled and case != 'executable'
            count = re.search(r'\((\d+) statement ranges\)', trace)
            if not count or (int(count[1]) >= 2) != split:
                raise AssertionError(('expected declaration split', case, enabled, trace[:1200]))
            if split and ('whole: its ranges have diagnostics' in trace) != (case in ('errors', 'directive')):
                raise AssertionError(('declaration recheck', case, trace[-1000:]))


def dotted_excludes(binary, root, options):
    sub = root / 'excludes'
    for directory in ('out.v1', 'src/out.v1', 'src/kept.v1'):
        path = sub / directory / 'nested'
        path.mkdir(parents=True)
        (path / 'child.ts').write_text('export const t: number = "failed";\n')
    (sub / 'out.v1/direct.ts').write_text('export const x = 42;\n')
    config = dict(compilerOptions=options, files=['out.v1/direct.ts'], include=['**/*.ts'])
    for exclude in (['./out.v1/**/*'], ['**/out.v1/**/*'], []):
        config['exclude'] = exclude
        (sub / 'tsconfig.json').write_text(json.dumps(config))
        expected = {'out.v1/direct.ts', 'src/kept.v1/nested/child.ts'}
        if not exclude or exclude[0].startswith('./'):
            expected.add('src/out.v1/nested/child.ts')
        if not exclude:
            expected.add('out.v1/nested/child.ts')
        for single in (True, False):
            rc, out, err = check(binary, sub, single, True, '--listFilesOnly')
            found = {str(Path(file).relative_to(sub)) for file in out.splitlines() if file.startswith(str(sub) + '/')}
            if rc or err or found != expected:
                raise AssertionError(('dotted glob', exclude, single, found, out[-460:], err))


def small_wrappers(binary, root, options):
    # Mix wrappers of a large dependency and a re-export with ordinary
    # files. Partitioning a range must neither skip nor duplicate a file.
    names = ['heavy.ts', 'exports.ts']
    (root / names[0]).write_text(
        'export function Row(props: {id: number}) { return null; }\n'
        + ''.join(f'export const item{i} = {i};\n' for i in range(500)))
    (root / names[1]).write_text('export {Row} from "./heavy";\n')
    for i in range(160):
        name = f'wrapper{i}.tsx'
        names.append(name)
        if i % 3 == 2:
            source = 'export const value: number = "wrong";\n'
        else:
            target = 'heavy' if i % 3 == 0 else 'exports'
            source = (f'import {{Row}} from "./{target}";\n'
                      'export const element = <Row id="wrong" />;\n')
        (root / name).write_text(source + '// padding\n' * 200)
    config = dict(compilerOptions=dict(options, jsx='preserve'), files=names)
    (root / 'tsconfig.json').write_text(json.dumps(config))
    expected = check(binary, root, True, False)
    if expected[0] != 2 or expected[1].count('error TS2322:') != 160 or expected[2]:
        raise AssertionError(('wrapper reference', expected[0], expected[1][:400], expected[2]))
    for dynamic in ('0', '1'):
        result = check(binary, root, False, True,
                       settings=dict(TSAOT_CPUS='8', TSC_TS_CHECK_DYNAMIC=dynamic))
        if result != expected:
            raise AssertionError(('small wrapper assignment', dynamic, result[0], result[1][:400], result[2]))
    print('PASS parallel JSX wrappers')


def parallel_limit(binary, root, options, gc):
    # A file count above the locality threshold and enough text to start parse
    # workers. The error in the last file must survive a restarted round.
    names = [f'unit{i}.ts' for i in range(128)]
    for i, name in enumerate(names):
        text = 'export type Id<T> = T;\n' + '// padding\n' * 200
        if i == 0:
            text += 'type Loop<T> = T extends string ? Loop<T> : never;\nexport type X = Loop<"a">;\n'
        if i == len(names) - 1:
            text += 'export const y: number = "wrong";\n'
        (root / name).write_text(text)
    (root / 'tsconfig.json').write_text(json.dumps(dict(compilerOptions=options, files=names)))
    args = ('--checkers', '4')
    expected = check(binary, root, False, False, *args)
    if sorted(re.findall(r'error (TS\d+):', expected[1])) != ['TS2322', 'TS2589'] or expected[0] != 2:
        raise AssertionError(expected)
    for env in ({}, {'TSC_TS_FAST_LOCALITY': '1'}, {'TSC_TS_CHECK_DYNAMIC': '0'},
                {'TSC_TS_CHECK_HELPED': 'taken'}):
        result = check(binary, root, False, True, *args, settings=env)
        if result != expected:
            raise AssertionError((env, result, expected))
    traced = check(binary, root, False, True, *args,
                   settings={'TSC_TS_CHECK_HELPED': 'taken', 'TSC_TS_CHECKERS_TRACE': '1'})
    if 'checking on the fixed ranges' not in traced[2] or traced[:2] != expected[:2]:
        raise AssertionError(('missing recovery', traced))
    benchmark = Path(__file__).resolve().parents[1] / 'scripts' / 'tsc_ts_vs_tsrs.py'
    summarize = runpy.run_path(str(benchmark))['checker_summary']
    summary = summarize(traced[2])
    if (summary is None or summary['restarts'] != 1 or summary['rounds'][0]['retry'] != 'instantiation'
            or not summary['rounds'][-1]['workers'] or summary['rounds'][-1]['retry'] is not None
            or summarize('') is not None):
        raise AssertionError(('incomplete checker trace', summary, traced[2][:1000]))
    print('PASS parallel limit recovery')
    if gc:
        gc_budgets(binary, root)


def multiple_limits(binary, root, options):
    # Independent recursive types trigger limits in different ranges. Some
    # produce no diagnostic, and helpers must report each tail error exactly once.
    names = []
    for group in range(8):
        package = root / f'part{group}'
        package.mkdir()
        for i in range(32):
            path = package / f'file{i}.ts'
            text = 'export type Id<T> = [' + ','.join(['T'] * 20) + '];\n' + '// padding\n' * 128
            if i == 0 and group < 4:
                text += 'type Loop<T> = T extends string ? Loop<T> : never;\n'
                if group % 2:
                    text += '// @ts-expect-error Intentional instantiation limit\n'
                text += 'export type X = Loop<"a">;\n'
                # Spend time on the prefix after the hit, leaving a tail available to helpers.
                text += 'type Build<N, A extends number[] = []> = A["length"] extends N ? A : Build<N, [...A, 1]>;\n'
                text += 'export type Long = Build<120>;\n'
            if i == 31:
                text += 'export const y: number = "wrong";\n'
            path.write_text(text)
            names.append(path.relative_to(root).as_posix())
    (root / 'tsconfig.json').write_text(json.dumps(dict(compilerOptions=options, files=names)))
    for count in (4, 8):
        args = ('--checkers', str(count))
        expected = check(binary, root, False, False, *args)
        if sorted(re.findall(r'error (TS\d+):', expected[1])) != ['TS2322'] * 8 + ['TS2589'] * 2 or expected[0] != 2:
            raise AssertionError(expected)
        for env in ({}, {'TSC_TS_FAST_LOCALITY': '1'}, {'TSC_TS_CHECK_DYNAMIC': '0'},
                    {'TSC_TS_CHECK_HELPED': 'taken'}):
            actual = check(binary, root, False, True, *args, settings=env)
            if actual != expected:
                raise AssertionError((count, env, actual, expected))
    print('PASS multiple parallel limits')


def shared_variances(binary, root, options):
    # Trigger the same recursive, covariant, contravariant and invariant checks on
    # multiple workers. Require the complete diagnostics from the independent run.
    names = [f'client{i}.ts' for i in range(128)]
    (root / 'common.ts').write_text('''
export interface A { name: string }
export interface B extends A { tag: string }
export interface Tree<T> { value: T; next: Link<T> | undefined }
interface Link<T> { tree: Tree<T> }
export type Input<T> = { consume: (arg: T) => void };
export interface Cell<T> extends Input<T> { read(): T }
export type Pack<T, U, V, W, X> = [Tree<T>, Input<U>, Cell<V>, W, X];
export interface Wide<T, U, V, W, X, Y, Z> {
    value: Pack<T, U, V, W, X>;
    put: (value: Y) => void;
    last: Tree<Z>;
    next?: Wide<T, U, V, W, X, Y, Z>;
}
export type Receive<T, U> = (event: Update<T, U>) => void;
interface Update<T, U> { channel: Channel<T, U>; payload: U }
export interface Channel<T, U> { key: T; receive?: Receive<T, U> }
''')
    for i, name in enumerate(names):
        text = '''
import type { A, B, Tree, Input, Cell, Pack, Wide, Channel, Receive } from "./common";
declare let ch1: Channel<A, B>, ch2: Channel<B, A>, r1: Receive<A, B>, r2: Receive<B, A>;
declare let ta: Tree<A>, tb: Tree<B>, ia: Input<A>, ib: Input<B>, ca: Cell<A>, cb: Cell<B>;
ta = tb;
ib = ia;
declare let lhs: Pack<A, B, B, A, B>, rhs: Pack<B, A, B, B, B>;
lhs = rhs;
declare let wide: Wide<A, B, B, A, B, B, A>, narrow: Wide<B, A, B, B, B, A, B>;
wide = narrow;
'''
        if i % 16 == 0:
            text += 'tb = ta; ia = ib; ca = cb; cb = ca; narrow = wide;\n'
        # Enter the same variance cycle through a callback and through its owner.
        if i % 8 == 0:
            text += 'r1 = r2; ch2 = ch1;\n' if i % 16 else 'ch2 = ch1; r1 = r2;\n'
        (root / name).write_text(text + '// padding\n' * 200)
    (root / 'tsconfig.json').write_text(json.dumps(dict(compilerOptions=options, files=names)))
    args = ('--checkers', '4')
    expected = check(binary, root, False, False, *args)
    if expected[0] != 2 or expected[1].count('error TS') != 72 or expected[2]:
        raise AssertionError(expected)
    for env in ({}, {'TSC_TS_FAST_LOCALITY': '1'}, {'TSC_TS_SHARED_VARIANCES': '0'}, {'TSC_TS_ID_ORDER': 'reverse'},
                {'TSC_TS_ID_ORDER': 'scramble'}):
        actual = check(binary, root, False, True, *args, settings=env)
        if actual != expected:
            raise AssertionError((env, actual, expected))
    print('PASS parallel generic variance')


def variance_order(binary, root, options):
    # Entering the same cycle through Receiver or Mapping first can make
    # the second parameter of Mapping appear independent or invariant.
    # Reusing one answer before the other checker measures it hides the
    # conflict and can lose TS2322 on the assignments below.
    (root / 'common.ts').write_text('''
export interface Receiver<T, U> {
  result: T extends U ? U : T;
  f: (x: Mapping<T, U>) => void;
}
export interface Mapping<T, U> { map<V>(f: (x: T) => V): Receiver<V, U> }
''')
    names = [f'client{i}.ts' for i in range(192)]
    for i, name in enumerate(names):
        source = '''import type {Receiver, Mapping} from "./common";
interface X { id: string }
interface Y extends X { value: number }
'''
        if i % 6 == 0:
            source += 'declare let l: Receiver<X, X>, r: Receiver<X, Y>; l = r; r = l;\n'
        source += 'declare let lhs: Mapping<Y, X>, rhs: Mapping<Y, Y>; lhs = rhs; rhs = lhs;\n'
        (root / name).write_text(source + '// padding\n' * 240)
    (root / 'tsconfig.json').write_text(json.dumps(dict(compilerOptions=options, files=names)))
    for args in ((), ('--checkers', '4')):
        settings = dict(TSAOT_CPUS='4')
        fixed = check(binary, root, False, True, *args,
                      settings=dict(settings, TSC_TS_CHECK_DYNAMIC='0', TSC_TS_SHARED_VARIANCES='0'))
        if fixed[0] != 2 or fixed[2] or 'error TS2322' not in fixed[1]:
            raise AssertionError(('expected variance errors', args, fixed[0], fixed[1][:500], fixed[2]))
        for order in ('', 'reverse', 'scramble'):
            actual = check(binary, root, False, True, *args, settings=dict(settings, TSC_TS_ID_ORDER=order))
            if actual != fixed:
                raise AssertionError(('variance entry order', args, order, actual[0], actual[1].count('error TS'),
                                      fixed[1].count('error TS'), actual[2]))
    print('PASS parallel variance entry order')


def star_exports(binary, root):
    (root / 'a.ts').write_text('export const key = 1; export class A {} export default 3;\n')
    (root / 'b.ts').write_text('export const key = "b"; export class B {}\n')
    (root / 'left.ts').write_text('export * from "./a"; export * from "./right";\n')
    (root / 'right.ts').write_text('export * from "./left"; export const right = true;\n')
    barrel = root / 'barrel.ts'
    barrel.write_text('export * from "./a"; export const key = false;\n')
    exercise(binary, root, 'single star excludes default and preserves local exports', '''
import { A, key } from "./barrel";
import * as ns from "./barrel";
const x: A = new A(), k: false = key;
const fail = ns.default;
''', expected=['TS2339'])
    barrel.write_text('export * from "./a"; export * from "./b";\n')
    exercise(binary, root, 'star export conflict', '''
import { A, B } from "./barrel";
export const a = new A(), b = new B();
''', expected=['TS2308'])
    barrel.write_text('export type * from "./a"; export * from "./b"; export { key } from "./b";\n')
    exercise(binary, root, 'type-only star preserves value restrictions', '''
import { A, B, key } from "./barrel";
const x: A = new A(), y = new B(), k: "b" = key;
''', expected=['TS1362'])
    barrel.write_text('export type * from "./a"; export * from "./left";\n')
    exercise(binary, root, 'cycle and repeated type-only and value exports', '''
import { A, key, right } from "./barrel";
export const x: A = new A(), y: 1 = key, z: true = right;
''')
    # Empty and repeated stars contribute no names. Each ambiguity must
    # still cite the first contributing module, even on a later duplicate.
    (root / 'empty.ts').write_text('export default 0;\n')
    (root / 'both.ts').write_text('export const A = 1, B = 2, key = "overridden";\n')
    (root / 'third.ts').write_text('export const A = 3;\n')
    barrel.write_text('export const key = false;\n' + ''.join(
        f'export * from "./{module}";\n' for module in ('a', 'empty', 'empty', 'b', 'both', 'third')))
    exercise(binary, root, 'first conflicting star', '''
import { A, B, key } from "./barrel";
export const items = [A, B, key];
''', expected=['TS2308'] * 3)
    for single in (True, False):
        messages = check(binary, root, single, True)[1]
        origins = re.findall(r"""Module "(\./[ab])" has already exported a member named '([AB])'""", messages)
        if origins != [('./a', 'A'), ('./b', 'B'), ('./a', 'A')]:
            raise AssertionError(('star export origin', single, messages))


def parallel_star_exports(binary, root, options):
    # Starting with outer visits a before nested. Its second visit to a is a
    # miss, so an error on c may incorrectly cite b as the original exporter.
    files = []
    for index in range(24):
        prefix = f'f{index}'
        suppress = '// @ts-expect-error duplicate\n' if index % 2 == 0 else ''
        modules = {
            'a': 'export const key = 1;',
            'b': 'export const key = 2;',
            'c': 'export const key = 3;',
            'nested': 'export * from "./a";\nexport * from "./b";\n' + suppress + 'export * from "./c";',
            'outer': 'export * from "./a";\nexport * from "./nested";\nexport { key } from "./a";',
        }
        for name, source in modules.items():
            path = prefix + name + '.ts'
            files.append(path)
            (root / path).write_text(source.replace('./', './' + prefix) + '\n')
    (root / 'tsconfig.json').write_text(json.dumps(dict(compilerOptions=options, files=files)))
    expected = check(binary, root, True, False)
    if expected[0] != 2 or expected[2] or re.findall(r'error (TS\d+):', expected[1]) != ['TS2308'] * 36:
        raise AssertionError(expected)
    for fast in (False, True):
        for env in ({}, {'TSC_TS_CHECK_DYNAMIC': '0'}):
            actual = check(binary, root, False, fast, '--checkers', '4', settings=env)
            if actual != expected:
                raise AssertionError(('parallel star exports', fast, env, actual, expected))
    print('PASS parallel star exports')


def computed_members(binary, root):
    # Merge two declaration ranges and resolve the same key on both sides of
    # a class. An omitted member changes these assignment errors to missing keys.
    declaration = '''export declare const key: unique symbol;
declare const tag: 'tag';
export interface Box {
  somePropertyWithANameLongEnoughToExerciseDeferredMembersOfDeclarations: string;
  [key]: number;
}
export interface Box { [tag]: string }
export declare class Model {
  static [key]: string;
  [key]: number;
}
export declare const Dict: { other: string; [key]: number };
'''
    source = '''import { key, Box, Dict, Model } from 'sample';
declare const box: Box;
declare const model: Model;
const check1: string = box[key];
const check2: boolean = box.tag;
const check3: string = model[key];
const check4: number = Model[key];
const check5: string = Dict[key];
declare const local: unique symbol;
class Widget {
  static [local] = 123;
  [local] = 'value';
}
const check6: boolean = Widget[local];
const check7: boolean = new Widget()[local];
const object = { id: 1, [local]: 'value' };
const check8: number = object[local];
'''
    exercise(binary, root, 'late-bound members', source, declaration, ['TS2322'] * 8)


def generic_members(binary, root):
    # Read the original members after several cache hits and misses have
    # borrowed scratch argument lists of the same length and in other orders.
    exercise(binary, root, 'retained type arguments across cache hits', '''
interface Pair<A, B> { left: A; right: B }
type Box<A, B, C> = { pair: Pair<B, A>; tail: C; flip: Box<C, A, B> };
declare function wrap<A, B, C>(a: A, b: B, c: C): Box<A, B, C>;
const first = wrap(1, "b", true);
const second = wrap("b", true, 1);
const again = wrap(2, "a", false);
const pair = second.flip.pair;
const original: Pair<string, number> = first.pair;
const same: typeof original = again.pair;
const back: typeof first = second.flip;
const tail: boolean = first.tail;
const badLeft: number = pair.left;
const badRight: string = first.pair.right;
const badTail: number = first.flip.tail;
''', expected=['TS2322', 'TS2322', 'TS2322'])
    # Force repeated instantiations and member enumeration, including an override.
    exercise(binary, root, 'inherited properties and modifiers', '''
interface Parent<T> { id: T; readonly title: string; flag?: boolean; tag: string }
interface Child<T> extends Parent<T> { tag: "child"; value: T; copy(): Child<T> }
declare const a: Child<number>, b: Child<string>, c: Child<boolean>;
const ns = { ...a }, ss = { ...b }, bs = { ...c };
const n: number = ns.id, s: string = ss.value, t: "child" = bs.tag;
const fail: number = ss.id;
const fail2: string = bs.copy().value;
''', expected=['TS2322', 'TS2322'])
    exercise(binary, root, 'classes with private and static fields', '''
class Base<T> {
  static #hidden = 0;
  private value!: T;
  public a!: T; public b!: T; public c!: T; public d!: T;
}
class Derived<T> extends Base<T> { extra!: T; }
declare const x: Derived<number>, y: Derived<string>, z: Derived<boolean>;
const a = { ...x }, b = { ...y }, c = { ...z };
const skip: string = b.a;
const fail: number = c.b;
const secret = b.value;
''', expected=['TS2322', 'TS2339'], extra=('--target', 'es2022'))
    # Exercise indexed mappers for both a large tuple and a generic signature.
    letters = ','.join('T' + str(i) for i in range(32))
    values = ','.join(str(i) for i in range(32))
    exercise(binary, root, 'long generic signature and tuple', f'''
type Copy<T extends readonly unknown[]> = {{ [P in keyof T]: T[P] }};
interface Large<A> {{ make<{letters}>(v: A): Copy<[{letters}, A]> }}
declare const source: Large<"saved">;
const result = source.make<{values}>("saved");
const exact: 20 = result[20], outer: "saved" = result[32];
const bad: 31 = result[30];
''', expected=['TS2322'])


def sparse_jsx_attributes(binary, root, options):
    # More than three uses of the same wide generic target are needed to
    # build its name index. Then exercise the last slot, a missing required
    # base property, two mismatches in reverse order and an inherited attribute.
    attrs = ''.join(f'attr{i}?: T;\n' for i in range(324))
    uses = ''.join(f'const n{i} = <box id="x" attr{i}="y" />;\n' for i in range(17))
    (root / 'main.tsx').write_text(f'''
        interface Base<T> {{ id: T; shared?: T }}
        interface Props<T> extends Base<T> {{ {attrs} }}
        declare namespace JSX {{
            interface Element {{}}
            interface IntrinsicElements {{ box: Props<string> }}
        }}
        {uses}
        const last = <box id="x" attr323={{1}} />;
        const missing = <box attr19="x" />;
        const multi = <box id="x" attr225={{false}} attr4={{2}} />;
        const ok = <box id="x" shared="x" />;
        const inherited = <box id="x" shared={{false}} />;
    ''')
    config = root / 'tsconfig.json'
    original = config.read_text()
    try:
        config.write_text(json.dumps(dict(compilerOptions=dict(options, jsx='preserve'), files=['main.tsx'])))
        for single in (True, False):
            expected = check(binary, root, single, False)
            actual = check(binary, root, single, True)
            codes = re.findall(r'error (TS\d+):', expected[1])
            if (codes != ['TS2322', 'TS2741', 'TS2322', 'TS2322', 'TS2322'] or
                    expected[0] != 2 or expected[2] or actual != expected):
                raise AssertionError(('sparse JSX attributes', single, expected, actual))
    finally:
        config.write_text(original)
    print('PASS sparse JSX attributes')


def union_comparisons(binary, root):
    members = '\n'.join(f'interface A{i} {{ tag: "a{i}", data: number }}' for i in range(40))
    union = ' | '.join(f'A{i}' for i in range(40))
    exercise(binary, root, 'distributed union and assignment filter', f'''
{members}
type U = {union};
interface Meta {{ note?: string }}
function attach(x: U & Meta, y: U) {{
    x = y;
    if (x.tag === "a12") {{
        const good: A12 = x;
        const bad: A11 = x;
    }}
}}
''', expected=['TS2322'])
    exercise(binary, root, 'shared factor and a missing required field', f'''
{members}
type U = {union};
type Left = U & {{ state: 1 }};
type Right = U & {{ state: 2 }};
declare let l: Left, r: Right;
l = r;
''', expected=['TS2322'])
    # The pinned compiler reports both failed checks on large primitive products.
    exercise(binary, root, 'relation complexity limit', '''
type Bit = 'a' | 'b' | 'c' | 'd' | 'e' | 'f' | 'g' | 'h';
type Key = `${Bit}${Bit}${Bit}${Bit}` | undefined;
type Annotated = Key & ({ x: number } | { y: string });
function setKey(a: Key | null, b: Annotated) { a = b; }
''', expected=['TS2859', 'TS2859'])


def template_groups(binary, root):
    # Include two patterns with the same prefix and a non-BMP prefix. A
    # single short prefix makes the entire list take the ordered fallback.
    terms = [f'`k{i:02d}-${{number}}`' for i in range(18)]
    terms += ["`😀${string}!`", "`k00-${string}?`"]
    terms += [f"'k{i:02d}-123'" for i in range(18)] + ["'😀!'", "'k00-text?'", "'x'", "''"]
    for last in ('', ' | `p${string}`', ' | Uppercase<string>'):
        exercise(binary, root, 'template prefix groups' + last, '''
type T = ''' + ' | '.join(terms) + last + ''';
const a: T = "k01-456";
const b: T = "😀hello!";
const c: T = "k00-test?";
const d: T = "";
const e: T = "k01-oops";
const f: T = "😀no";
''', expected=['TS2322', 'TS2322'])


def mapper_counts(binary, root):
    # The limit counts substitutions too, including direct leaf mappers.
    (root / 'main.ts').write_text('''
interface Pair<T, U> { a: T; b: U; swap: Pair<U, T> }
type Item<T> = { value: T; pair: Pair<T, T> };
declare const x: Item<string>;
const a: string = x.pair.swap.swap.a;
const b: string = x.value;
''')
    counts = []
    for fast in (False, True):
        rc, out, err = check(binary, root, True, fast, '--extendedDiagnostics')
        match = re.search(r'^Instantiations:\s*(\d+)', out, re.M)
        if rc or err or not match:
            raise AssertionError(('direct substitution', rc, out, err))
        counts.append(int(match[1]))
    if counts[0] == 0 or counts[1] != counts[0]:
        raise AssertionError(('direct substitution counts', counts))
    print('PASS direct substitution counts', counts[0])


def contextual_overloads(binary, root):
    # Overloads that differ in generic parameter count cannot collapse into one
    # contextual signature. A shorter call signature may be inapplicable, though.
    cases = [
        ('different counts', '<U>(arg: string): void; <X,Y>(arg: string, tag?: T): void;',
         'x => { x.toFixed(); }', ['TS7006']),
        ('rest tuple', '<U>(arg: string): void; <X,Y>(...args: [string, T?]): void;',
         'x => { x.toFixed(); }', ['TS7006']),
        ('duplicate', '<U>(arg: string): void; <X>(arg: string): void;',
         'x => { x.toFixed(); }', ['TS2339']),
        ('shorter signature', '<U>(arg: string, tag: string): void; <X,Y>(arg: string): void;',
         '(x, y) => { x.toFixed(); }', ['TS2322', 'TS2339']),
        ('shorter tuple', '<U>(arg: string, tag: string): void; <X,Y>(...args: [string]): void;',
         '(x, y) => { x.toFixed(); }', ['TS2322', 'TS2339']),
        ('explicit this', '<U>(this: T, arg: string): void; <X,Y>(this: T, arg: string, tag?: T): void;',
         'function (this: unknown, x) { x.toFixed(); }', ['TS7006']),
        ('rest callback', '<U>(arg: string): void; <X,Y>(arg: string, tag?: T): void;',
         '(x, ...xs) => { x.toFixed(); }', ['TS7006', 'TS7019']),
    ]
    for label, signatures, expr, expected in cases:
        main = f"interface H<T> {{ {signatures} }}\nexport const h: H<'a'> & H<'b'> = {expr};"
        exercise(binary, root, 'contextual overloads ' + label, main, expected=expected)


def peer_resolution(binary, root):
    # Two copies have the same package name and version but different peers.
    # The second subpath should reuse the version only within its own package.
    for i, name in enumerate(('left', 'right'), 1):
        base = root / 'node_modules' / name
        deps = base / 'node_modules'
        host = deps / 'host'
        plugin = deps / 'plugin'
        host.mkdir(parents=True)
        plugin.mkdir(parents=True)
        (host / 'package.json').write_text(json.dumps(dict(name='host', version=f'{i}.0.0')))
        metadata = dict(name='plugin', version='1.0.0', peerDependencies=dict(host='*'))
        (plugin / 'package.json').write_text(json.dumps(metadata))
        (plugin / 'index.d.ts').write_text(f'export declare const value: {i};\n')
        (plugin / 'util.d.ts').write_text(f'export declare const util: {i};\n')
        (base / 'index.d.ts').write_text("export {value} from 'plugin'; export {util} from 'plugin/util';\n")
    (root / 'main.ts').write_text("""
        import * as l from 'left';
        import * as r from 'right';
        const good: [1, 2, 1, 2] = [l.value, r.value, l.util, r.util];
        export const bad: 1 = r.util;
    """)
    for single in (True, False):
        for extra in ((), ('--traceResolution',)):
            regular = check(binary, root, single, False, *extra)
            fast = check(binary, root, single, True, *extra)
            if (regular != fast or regular[0] != 2 or regular[2] or
                    re.findall(r'error (TS\d+):', regular[1]) != ['TS2322'] or
                    (extra and regular[1].count('peerDependency') != 4)):
                raise AssertionError(('peer versions', single, extra, regular, fast))
    print('PASS peer versions and resolution trace')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('binary', type=Path)
    parser.add_argument('--gc', action='store_true')
    args = parser.parse_args()
    binary = str(args.binary.resolve(strict=True))
    with tempfile.TemporaryDirectory() as directory:
        root = Path(directory).resolve()
        package = root / 'node_modules/sample'
        package.mkdir(parents=True)
        (package / 'sub.d.ts').write_text('export interface Item { id: string }\n')
        options = dict(skipLibCheck=True, noEmit=True, strict=True, module='esnext',
                       moduleResolution='bundler', types=[], lib=['es5'])
        (root / 'tsconfig.json').write_text(json.dumps(dict(compilerOptions=options, files=['main.ts'])))
        # The long member keeps each example over the deferred-list size threshold.
        prefix = 'somePropertyWithANameLongEnoughToExerciseDeferredMembersOfDeclarations: string;\n'
        source = "import type { A } from 'sample';\nexport declare const value: A;\n"
        use = source + 'export const result: number = value.item.id;\n'
        for head in ('export interface A ', 'export type A = '):
            body = head + '{\n' + prefix
            for suffix in ('', ' /* comment */ ', '\u00a0', '// comment\n'):
                exercise(binary, root, head + 'import' + repr(suffix), use,
                         body + 'item: import' + suffix + "('./sub').Item;\n}\n", ['TS2322'], True)
            for extra in ((), ('--noCheck',)):
                exercise(binary, root, head + 'malformed ' + str(extra), source,
                         body + 'invalid: ;\n}\n', ['TS1110'], extra=extra)
            exercise(binary, root, head + 'nested dependency', use,
                     body + 'item: { ' + prefix + "id: import /* ref */ ('./sub').Item['id'] };\n}\n",
                     ['TS2322'], True)
            exercise(binary, root, head + 'ordinary members', use,
                     body + 'item: { ' + prefix + 'id: string };\n}\n', ['TS2322'])
            docs = '/** @deprecated Use {@link A} instead.\n * @see A\n */\n'
            for flags in ((), ('--skipLibCheck', 'false')):
                exercise(binary, root, head + 'documented member ' + str(flags), use,
                         docs + body + docs + 'item: { id: string };\n}\n', ['TS2322'], extra=flags)
        for constraint in ('T extends { [K in keyof T]: string }',
                           'T extends { [K in keyof U]: string }, U extends { [K in keyof T]: string }',
                           'T extends { [K in keyof T]: string } & { tag: string }',
                           'T extends Partial<Readonly<T>>'):
            exercise(binary, root, constraint, 'export function f<' + constraint +
                     '>(value: T) { return value.toString(); }\n')
        for source, expected in [
            ('export const a: number = a;', ['TS2448', 'TS2454']),
            ('for (const a of [a]) {}', ['TS7022', 'TS2448']),
            ('for (const key in {value: key}) {}', ['TS7022', 'TS2448']),
            ('class A { v=this.k; k=1 }', ['TS2729']),
            ('const x=1; const w=x; export {w};', []),
        ]:
            exercise(binary, root, source, source, expected=expected)
        computed_members(binary, root)
        generic_members(binary, root)
        sparse_jsx_attributes(binary, root, options)
        union_comparisons(binary, root)
        template_groups(binary, root)
        mapper_counts(binary, root)
        contextual_overloads(binary, root)
        peer_resolution(binary, root)
        star_exports(binary, root)
        parallel_star_exports(binary, root, options)
        declaration_ranges(binary, root, options)
        dotted_excludes(binary, root, options)
        small_wrappers(binary, root, options)
        parallel_limit(binary, root, options, args.gc)
        multiple_limits(binary, root, options)
        shared_variances(binary, root, options)
        variance_order(binary, root, options)


if __name__ == '__main__':
    main()
