#!/usr/bin/env python3
"""What two tsc-ts builds report on projects that differ in their file system only.

    scripts/tsc_ts_fs_same.py ORACLE CANDIDATE [--lib DIR] [--only NAME[,NAME]] [--keep] [-v]

A patch of the benchmark (benchmarks/tsc_ts_native) may change how fast the compiler runs and nothing it
reports. The corpus and the projects the other gates compare are ordinary trees: plain lower-case ASCII
names, every directory readable, one compile. A patch to the file calls (a directory's entries answering
for the files asked of it, a cache shared by the processes) passed them and reported `TS2307` for a file
the system finds (Session 372 (7)): an import whose case differs from the file's on a file system that
folds case, a name in another normal form, a directory that can be entered and not read, a build whose
later project imports what an earlier one wrote. Each case here is one such tree, made fresh for every
run; ORACLE is the build whose answers are right by construction (upstream's sources unpatched,
`build/up-plain/tsc-ts`), CANDIDATE the patched one. Both run each case with the default threads and with
`--singleThreaded` (a build once), and the output (the root's path replaced) and the exit status must be
the same. Exit status 0 when every case is, 1 when one is not, 2 for an error of the tool.

The lib directory comes from `--lib` or TSC_TS_LIB_DIR; every run has TSC_TS_CACHE=0. A case that the
machine's file system cannot hold (a name that is not UTF-8 on APFS) is skipped and named.
"""
import argparse, json, os, shutil, subprocess, sys, tempfile, unicodedata

OPTIONS = {'strict': True, 'noEmit': True, 'target': 'es2022', 'module': 'esnext', 'moduleResolution': 'bundler', 'types': []}


class Skip(Exception):
    pass


def w(root, rel, text=''):
    p = os.path.join(root, rel) if isinstance(rel, str) else os.path.join(root.encode(), rel)
    os.makedirs(os.path.dirname(p), exist_ok=True)
    with open(p, 'w') as f:
        f.write(text)


def cfg(root, rel='tsconfig.json', include=('src',), files=None, references=None, **options):
    o = dict(OPTIONS)
    o.update(options)
    o = {k: v for k, v in o.items() if v is not None}
    config = {'compilerOptions': o}
    if files is not None:
        config['files'] = list(files)
    else:
        config['include'] = list(include)
    if references is not None:
        config['references'] = [{'path': r} for r in references]
    w(root, rel, json.dumps(config))


USE = 'export const s: string = v;\n'   # an error that shows the import resolved
PROJECT = ['-p', 'tsconfig.json']

CASES = {}


def case(f):
    CASES[f.__name__] = f
    return f


@case
def import_other_case(root):
    """`./Foo` where the file is `foo.ts`: found on a file system that folds case, and reported for its casing."""
    cfg(root)
    w(root, 'src/foo.ts', 'export const v = 1;\n')
    w(root, 'src/main.ts', 'import { v } from "./Foo";\n' + USE)
    return PROJECT


@case
def import_other_case_unchecked(root):
    cfg(root, forceConsistentCasingInFileNames=False)
    w(root, 'src/foo.ts', 'export const v = 1;\n')
    w(root, 'src/main.ts', 'import { v } from "./Foo";\n' + USE)
    return PROJECT


@case
def import_lower_of_upper(root):
    """`./foo` where the file is `Foo.ts`, among files in lower case."""
    cfg(root)
    w(root, 'src/Foo.ts', 'export const v = 1;\n')
    w(root, 'src/bar.ts', 'export const b = 1;\n')
    w(root, 'src/main.ts', 'import { v } from "./foo";\n' + USE)
    return PROJECT


@case
def directory_other_case(root):
    cfg(root)
    w(root, 'src/lib/x.ts', 'export const v = 1;\n')
    w(root, 'src/main.ts', 'import { v } from "./Lib/x";\n' + USE)
    return PROJECT


@case
def name_in_another_normal_form(root):
    """A file named in NFD imported in NFC: one name to APFS and HFS+."""
    cfg(root)
    nfd = unicodedata.normalize('NFD', 'ガイド')
    nfc = unicodedata.normalize('NFC', 'ガイド')
    w(root, 'src/' + nfd + '.ts', 'export const v = 1;\n')
    w(root, 'src/main.ts', 'import { v } from "./' + nfc + '";\n' + USE)
    return PROJECT


@case
def absent_beside_a_name_past_ascii(root):
    cfg(root)
    w(root, 'src/été.ts', 'export const e = 1;\n')
    w(root, 'src/k.ts', 'export const v = 1;\n')
    w(root, 'src/main.ts', 'import { v } from "./k";\nimport { n } from "./nothing";\n' + USE + 'export const m = n;\n')
    return PROJECT


@case
def kelvin_sign(root):
    """U+212A is `K` to a file system that normalizes: the ASCII name asks for the file listed past ASCII."""
    cfg(root)
    w(root, 'src/K.ts', 'export const v = 1;\n')
    w(root, 'src/main.ts', 'import { v } from "./K";\n' + USE)
    return PROJECT


@case
def names_that_are_not_plain(root):
    cfg(root)
    w(root, 'src/a~b.ts', 'export const v = 1;\n')
    w(root, 'src/c d.ts', 'export const d = 1;\n')
    w(root, 'src/main.ts',
      'import { v } from "./a~b";\nimport { d } from "./c d";\nimport { x } from "./LONGFI~1";\n'
      'import { y } from "./a~b.";\nimport { z } from "./c d ";\n' + USE + 'export const all = [d, x, y, z];\n')
    return PROJECT


@case
def null_byte_in_an_import(root):
    cfg(root)
    w(root, 'src/main.ts', 'import { v } from "./a\\0b";\n' + USE)
    return PROJECT


@case
def null_byte_in_files(root):
    cfg(root, files=['src/a\u0000.ts', 'src/main.ts'])
    w(root, 'src/main.ts', 'export const s = 1;\n')
    return PROJECT


@case
def null_byte_in_include(root):
    """Five roots, so that the walk reads ahead, one of them a name the host cannot pass on."""
    cfg(root, include=['a\u0000b', 's1', 's2', 's3', 's4'])
    for d in ('s1', 's2', 's3', 's4'):
        w(root, d + '/m.ts', 'export const ' + d + ': string = 1;\n')
    return PROJECT


@case
def directory_entered_not_read(root):
    cfg(root)
    w(root, 'src/sec/x.ts', 'export const v = 1;\n')
    w(root, 'src/main.ts', 'import { v } from "./sec/x";\n' + USE)
    os.chmod(os.path.join(root, 'src/sec'), 0o311)
    return PROJECT


@case
def file_not_readable(root):
    cfg(root)
    w(root, 'src/x.ts', 'export const v = 1;\n')
    w(root, 'src/main.ts', 'import { v } from "./x";\n' + USE)
    os.chmod(os.path.join(root, 'src/x.ts'), 0)
    return PROJECT


@case
def empty_directory(root):
    cfg(root)
    os.makedirs(os.path.join(root, 'src/empty'))
    w(root, 'src/main.ts', 'import { v } from "./empty/x";\nimport { e } from "./empty";\n' + USE + 'export const m = e;\n')
    return PROJECT


@case
def file_where_a_directory_is_asked(root):
    cfg(root)
    w(root, 'src/x.ts', 'export const v = 1;\n')
    w(root, 'src/d/index.ts', 'export const i = 1;\n')
    w(root, 'src/main.ts', 'import { v } from "./x/y";\nimport { i } from "./d";\n' + USE + 'export const m: string = i;\n')
    return PROJECT


@case
def links(root):
    """A link to a file, to a directory, to nothing, and around."""
    cfg(root)
    w(root, 'real/t.ts', 'export const v = 1;\n')
    w(root, 'real/dir/u.ts', 'export const u = 1;\n')
    w(root, 'src/main.ts',
      'import { v } from "./lf";\nimport { u } from "./ld/u";\nimport { g } from "./gone";\nimport { r } from "./round/main";\n'
      + USE + 'export const m: string = u;\nexport const n = [g, r];\n')
    os.symlink('../real/t.ts', os.path.join(root, 'src/lf.ts'))
    os.symlink('../real/dir', os.path.join(root, 'src/ld'))
    os.symlink('nowhere.ts', os.path.join(root, 'src/gone.ts'))
    os.symlink('.', os.path.join(root, 'src/round'))
    return PROJECT


@case
def the_order_of_the_files(root):
    """The root files in the order the directories list them: names that sort apart by byte, by case and by locale."""
    cfg(root, include=['src'])
    names = ['B', 'a', '_c', '-d', 'é', 'Z1', 'z10', 'z2', 'A', 'b', 'É', 'ア', 'z', '0', '~t', 'a b', 'a.b', 'a-b', 'a_b', 'aB', 'ab']
    for d in ['', 'D/', 'd2/', 'c/', '_e/', 'E1/', 'e10/', 'é/', 'f/g/', 'F/G/']:
        for n in names:
            w(root, 'src/' + d + n + '.ts', 'export {};\n')
    return PROJECT + ['--listFilesOnly']


@case
def package(root):
    cfg(root, types=None, moduleResolution='node16', module='node16')
    w(root, 'node_modules/pkg/package.json', json.dumps({'name': 'pkg', 'version': '1.0.0', 'types': './lib/index.d.ts'}))
    w(root, 'node_modules/pkg/lib/index.d.ts', 'export declare const v: number;\n')
    w(root, 'node_modules/@types/glob/package.json', json.dumps({'name': '@types/glob', 'version': '1.0.0', 'types': 'index.d.ts'}))
    w(root, 'node_modules/@types/glob/index.d.ts', 'declare const globbed: number;\n')
    w(root, 'node_modules/@scope/other/package.json', json.dumps({'name': '@scope/other', 'exports': {'.': {'types': './o.d.ts'}}}))
    w(root, 'node_modules/@scope/other/o.d.ts', 'export declare const o: number;\n')
    w(root, 'package.json', json.dumps({'name': 'app', 'type': 'module'}))
    w(root, 'src/main.ts',
      'import { v } from "pkg";\nimport { o } from "@scope/other";\nimport { p } from "Pkg";\nimport { q } from "absent";\n'
      + USE + 'export const m: string = o + globbed;\nexport const n = [p, q];\n')
    return PROJECT


@case
def json_and_type_roots(root):
    cfg(root, resolveJsonModule=True, typeRoots=['./typings'], types=['env'])
    w(root, 'typings/env/index.d.ts', 'declare const env: number;\n')
    w(root, 'src/data.json', json.dumps({'v': 1}))
    w(root, 'src/main.ts', 'import data from "./data.json";\nimport other from "./Data.json";\nconst v = data.v + env;\n' + USE + 'export const o = other;\n')
    return PROJECT


@case
def paths_outside_the_patterns(root):
    cfg(root, paths={'@lib/*': ['./lib/*'], '@gen/*': ['./generated/*']})
    w(root, 'lib/x.ts', 'export const v = 1;\n')
    w(root, 'src/main.ts', 'import { v } from "@lib/x";\nimport { g } from "@gen/y";\nimport { c } from "@lib/X";\n' + USE + 'export const m = [g, c];\n')
    return PROJECT


@case
def name_that_is_not_utf8(root):
    """A name of bytes no decoder reads alike: the listing and its order are the decoder's (not on APFS)."""
    cfg(root)
    w(root, 'src/main.ts', 'export const s: string = 1;\n')
    try:
        for name in (b'caf\xe9.ts', b'z\xff.ts', b'a.ts', b'\xc3\xa9.ts'):
            w(root, b'src/' + name, 'export {};\n')
    except OSError as e:
        raise Skip(f'the file system refuses the name ({e.strerror})')
    return PROJECT + ['--listFilesOnly']


def composite(**more):
    o = {'strict': True, 'target': 'es2022', 'module': 'esnext', 'moduleResolution': 'bundler', 'types': [],
         'composite': True, 'declaration': True, 'outDir': 'dist', 'rootDir': '.'}
    o.update(more)
    return o


@case
def build_imports_what_it_wrote(root):
    """`b` imports the output of `a`, written into a directory read before `a` was built."""
    w(root, 'a/tsconfig.json', json.dumps({'compilerOptions': composite()}))
    w(root, 'a/index.ts', 'export const v = 1;\n')
    w(root, 'b/tsconfig.json', json.dumps({'compilerOptions': composite()}))
    w(root, 'b/main.ts', 'import { v } from "../a/dist/index";\n' + USE)
    return ['-b', 'a', 'b']


@case
def build_imports_what_a_reference_wrote(root):
    w(root, 'a/tsconfig.json', json.dumps({'compilerOptions': composite()}))
    w(root, 'a/index.ts', 'export const v = 1;\n')
    w(root, 'b/tsconfig.json', json.dumps({'compilerOptions': composite(), 'references': [{'path': '../a'}]}))
    w(root, 'b/main.ts', 'import { v } from "../a/dist/index";\n' + USE)
    return ['-b', 'b']


@case
def build_through_a_link(root):
    """`b` reaches `a` through a link in its node_modules and names no reference."""
    w(root, 'a/tsconfig.json', json.dumps({'compilerOptions': composite()}))
    w(root, 'a/package.json', json.dumps({'name': 'a', 'types': './dist/index.d.ts'}))
    w(root, 'a/index.ts', 'export { u } from "./util";\nexport const v = 1;\n')
    w(root, 'a/util.ts', 'export const u = 2;\n')
    w(root, 'b/tsconfig.json', json.dumps({'compilerOptions': composite()}))
    w(root, 'b/main.ts', 'import { v, u } from "a";\n' + USE + 'export const m: string = u;\n')
    os.makedirs(os.path.join(root, 'b/node_modules'))
    os.symlink('../../a', os.path.join(root, 'b/node_modules/a'))
    return ['-b', 'a', 'b']


def run_case(binary, name, mode_flags, lib, base):
    root = tempfile.mkdtemp(prefix=name + '-', dir=base)
    args = CASES[name](root)
    env = dict(os.environ, TSC_TS_CACHE='0')
    if lib:
        env['TSC_TS_LIB_DIR'] = lib
    try:
        r = subprocess.run([binary] + args + ['--pretty', 'false'] + mode_flags, cwd=root, env=env, capture_output=True, timeout=120)
        out = (r.stdout + r.stderr).decode('utf-8', 'replace')
        return r.returncode, out.replace(os.path.realpath(root), '<root>').replace(root, '<root>')
    except subprocess.TimeoutExpired:
        return -1, 'TIMEOUT'


def restore(base):
    """Directories and files a case made unreadable, so that the tree can be removed (each before the walk enters it)."""
    for d, dirs, files in os.walk(base):
        for n in dirs + files:
            p = os.path.join(d, n)
            if not os.path.islink(p):
                try:
                    os.chmod(p, 0o755)
                except OSError:
                    pass


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('oracle')
    ap.add_argument('candidate')
    ap.add_argument('--lib', default=os.environ.get('TSC_TS_LIB_DIR', ''))
    ap.add_argument('--only', default='')
    ap.add_argument('--keep', action='store_true', help='keep the trees (their directory is printed)')
    ap.add_argument('-v', '--verbose', action='store_true', help="print each case's output")
    a = ap.parse_args()
    a.oracle, a.candidate = os.path.abspath(a.oracle), os.path.abspath(a.candidate)   # a case runs in its own tree
    if a.lib:
        a.lib = os.path.abspath(a.lib)
    for b in (a.oracle, a.candidate):
        if not os.access(b, os.X_OK):
            print(f'not an executable: {b}', file=sys.stderr)
            return 2
    only = [n for n in a.only.split(',') if n]
    for n in only:
        if n not in CASES:
            print(f'no case {n}; the cases: {" ".join(CASES)}', file=sys.stderr)
            return 2
    base = tempfile.mkdtemp(prefix='tsc_ts_fs_')
    differ = skipped = same = 0
    try:
        for name in only or CASES:
            modes = [('default', [])] if name.startswith('build') else [('default', []), ('one', ['--singleThreaded'])]
            for mode, flags in modes:
                try:
                    want = run_case(a.oracle, name, flags, a.lib, base)
                    got = run_case(a.candidate, name, flags, a.lib, base)
                except Skip as e:
                    skipped += 1
                    print(f'skip   {name}/{mode}: {e}')
                    continue
                if want == got:
                    same += 1
                    print(f'same   {name}/{mode}: exit {want[0]}, {len(want[1].splitlines())} lines')
                    if a.verbose:
                        for line in want[1].splitlines()[:12]:
                            print('         ' + line[:200])
                else:
                    differ += 1
                    print(f'DIFFER {name}/{mode}')
                    for label, (code, out) in (('oracle', want), ('candidate', got)):
                        print(f'    {label}: exit {code}')
                        for line in out.splitlines()[:8]:
                            print('      ' + line[:220])
    finally:
        if a.keep:
            print(f'kept: {base}')
        else:
            restore(base)
            shutil.rmtree(base, ignore_errors=True)
    print(f'cases x modes: same {same}, differ {differ}, skipped {skipped}')
    return 1 if differ else 0


if __name__ == '__main__':
    sys.exit(main())
