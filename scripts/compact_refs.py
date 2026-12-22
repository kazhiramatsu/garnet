#!/usr/bin/env python3
"""Which class fields of a program to make four-byte references (docs/compact_refs_design.md; needs numpy).

  scripts/compact_refs.py classes <build> <heap.snap>... [--min 1000]
      the classes with eligible fields and that many instances (or their subclasses) in one of the snapshots: the
      first part of a list for TSAOT_COMPACT_REFS
  scripts/compact_refs.py whole <build> <coverage> <heap.snap>... [--price 9]
      the compact fields of that build to leave whole: the list's exceptions

A snapshot is what TSAOT_HEAP_SNAPSHOT writes (scripts/heap_snapshot.py), one for each kind of input that matters.

<build> has the program.json and, for `whole`, the units of a build with the list so far (or `all`). <coverage> has
one text file a unit, `llvm-cov show --show-line-counts --use-color=0` of the same units compiled with
`-fprofile-instr-generate -fcoverage-mapping` and run on inputs of the same size as the snapshots'.

A field is left whole when what its loads and stores cost there (in instructions: `COST`) is worth more than the
bytes it takes: `--price` million instructions a megabyte of the first snapshot, the other snapshots' megabytes
scaled by their size against it, whichever is most. The size class of a cell rounds up, so one field alone may take
nothing, or eight bytes; pairs of one class are tried too."""
import argparse
import collections
import glob
import itertools
import json
import os
import re

import numpy as np

from heap_snapshot import MB, OBJECT, Snapshot

COST = {"ts_cref_load": 2.2, "ts_cref_load_object": 1.0, "ts_cref_of": 3.0}


def instances(paths):
    """Class name -> its instances in each snapshot."""
    out = {}
    for j, path in enumerate(paths):
        s = Snapshot(path)
        words, n = np.unique(s.cls[s.k == OBJECT], return_counts=True)
        for word, k in zip(words, n):
            out.setdefault(s.name(int(word)), [0] * len(paths))[j] += int(k)
    return out


class Layout:
    """The classes of a build and the bytes of their cells, any set of the compact fields left whole."""

    def __init__(self, build):
        program = json.load(open(os.path.join(build, "program.json")))
        self.field_name = {f["id"]: f.get("name") for f in program["fields"]}
        self.classes = {c["id"]: c for c in program["classes"]}
        self.width, self.compact = {}, []
        header = open(os.path.join(build, "units", "prog.h"), errors="replace").read()
        for m in re.finditer(r"^struct Class(\d+) \{(.*?)^\}", header, re.M | re.S):
            c = int(m.group(1))
            for f in re.finditer(r"^\s*(tsv|double|int32_t|ts_cref|long long) f(\d+);", m.group(2), re.M):
                key = (c, int(f.group(2)))
                self.width[key] = 4 if f.group(1) in ("int32_t", "ts_cref") else 8
                if f.group(1) == "ts_cref" and key[1] in self.own(c):
                    self.compact.append(key)

    def own(self, c):
        return self.classes[c]["ownFields"]

    def chain(self, c):
        out = []
        while c is not None:
            out.append(c)
            c = self.classes[c].get("parent")
        return out[::-1]

    def name(self, key):
        return "%s.%s" % (self.classes[key[0]].get("name"), self.field_name[key[1]])

    def cell(self, c, whole):
        """As emit_c.rs lays a compact instance out: header, then each class's eight-byte fields, then its four-byte
        ones, one of these first where the parent left a gap; then the size class (ts_rt.c)."""
        at, seen = 8, set()
        for k in self.chain(c):
            own = [f for f in self.own(k) if f not in seen]
            seen.update(own)
            width = [8 if (k, f) in whole else self.width.get((c, f), 8) for f in own]
            narrow = [w for w in width if w == 4]
            order = [narrow.pop()] if at % 8 == 4 and narrow else []
            for w in order + [w for w in width if w == 8] + narrow:
                at = (at + w - 1) // w * w + w
        at = (at + 7) // 8 * 8
        if at <= 128 and at % 32 == 24:
            at += 8
        return at if at <= 128 else (at + 15) // 16 * 16


def executions(coverage):
    """(class, field) -> what its loads and stores cost, in instructions."""
    unit = {"k": 1e3, "M": 1e6, "G": 1e9}
    load = re.compile(r"(ts_cref_load(?:_object)?)\(\(+\(Class(\d+)\*\)[^>]*->f(\d+)\)")
    store = re.compile(r"\(\(Class(\d+)\*\)[^>]*->f(\d+) = ts_cref_of")
    out = collections.Counter()
    for path in glob.glob(os.path.join(coverage, "*.txt")):
        for line in open(path, errors="replace"):
            if "ts_cref_" not in line:
                continue
            part = line.split("|", 2)
            count = part[1].strip() if len(part) == 3 else ""
            if not count:
                continue
            n = float(count[:-1]) * unit[count[-1]] if count[-1] in unit else float(count)
            for m in load.finditer(part[2]):
                out[(int(m.group(2)), int(m.group(3)))] += n * COST[m.group(1)]
            for m in store.finditer(part[2]):
                out[(int(m.group(1)), int(m.group(2)))] += n * COST["ts_cref_of"]
    return out


def leave_whole(build, coverage, snapshots, price):
    layout, cost, count = Layout(build), executions(coverage), instances(snapshots)
    made = {}
    for c, d in layout.classes.items():
        if d.get("name") in count and any(k[0] == c for k in layout.width):
            made.setdefault(d["name"], c)   # (two classes of one name: the first takes the instances)
    counted = {c: count[name] for name, c in made.items()}
    below = collections.defaultdict(list)
    for c in counted:
        for k in layout.chain(c):
            below[k].append(c)
    whole = set()

    def size(cells, keep):
        total = [0] * len(snapshots)
        for c in cells:
            z = layout.cell(c, keep)
            for j, n in enumerate(counted[c]):
                total[j] += z * n
        return total

    def weigh(keys):
        cells = set(itertools.chain.from_iterable(below[k[0]] for k in keys))
        now, then = size(cells, whole), size(cells, whole | set(keys))
        grown = [(b - a) / MB for a, b in zip(now, then)]
        gain = sum(cost[k] for k in keys) / 1e6
        return gain - price * max(g / s for g, s in zip(grown, scale)), gain, grown

    first = size(counted, whole)
    scale = [z / first[0] for z in first]
    print("instances of %s MB, whose compact fields' accesses cost %.1f M instructions" %
          (" / ".join("%.1f" % (z / MB) for z in first), sum(cost.values()) / 1e6))
    back = 0.0
    while True:
        open_ = [k for k in layout.compact if k not in whole and cost[k] > 2e4]
        by_class = collections.defaultdict(list)
        for k in open_:
            by_class[k[0]].append(k)
        tries = [[k] for k in open_]
        for keys in by_class.values():   # (the first of two costs the eight bytes, the second is free)
            tries += [list(p) for p in itertools.combinations(sorted(keys, key=lambda k: -cost[k])[:6], 2)]
        best = max(((*weigh(keys), keys) for keys in tries), key=lambda t: (t[0], -len(t[3])), default=None)
        if best is None or best[0] <= 0.02:
            break
        _, gain, grown, keys = best
        whole.update(keys)
        back += gain
        print("%-60s %7.2f M  %s MB" % (", ".join(map(layout.name, keys)), gain, " / ".join("+%.2f" % g for g in grown)))
    print("%d fields left whole give %.1f M instructions back; as the list's exceptions:\n" % (len(whole), back))
    for k in sorted(whole, key=lambda k: -cost[k]):
        print("-" + layout.name(k))


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest="report", required=True)
    q = sub.add_parser("classes")
    q.add_argument("build")
    q.add_argument("snapshots", nargs="+")
    q.add_argument("--min", type=int, default=1000)
    q = sub.add_parser("whole")
    q.add_argument("build")
    q.add_argument("coverage")
    q.add_argument("snapshots", nargs="+")
    q.add_argument("--price", type=float, default=9.0)
    a = p.parse_args()
    if a.report == "classes":
        classes = {c["id"]: c for c in json.load(open(os.path.join(a.build, "program.json")))["classes"]}
        count, total, taken = instances(a.snapshots), {}, set()
        for c, d in classes.items():
            if d.get("name") not in count or d["name"] in taken:
                continue
            taken.add(d["name"])
            above = c
            while above is not None:   # (a field is made compact by the entry of the class that declares it)
                total[above] = [x + y for x, y in zip(total.get(above, [0] * len(a.snapshots)), count[d["name"]])]
                above = classes[above].get("parent")
        for name, n in sorted((classes[c].get("name") or "", n) for c, n in total.items() if classes[c].get("compactFields")):
            if name and max(n) >= a.min:
                print("%s   %s" % (name, " / ".join(map(str, n))))
    else:
        leave_whole(a.build, a.coverage, a.snapshots, a.price)


if __name__ == "__main__":
    main()
