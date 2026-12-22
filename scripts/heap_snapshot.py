#!/usr/bin/env python3
"""What holds a garnet program's memory, from a snapshot of its heap (needs numpy).

  TSAOT_MEM_STATS=1 TSAOT_MEM_STATS_GC=1 TSAOT_HEAP_SNAPSHOT=/path/heap.snap ./program
  scripts/heap_snapshot.py /path/heap.snap [summary]          blocks, kinds, classes: alive and garbage
  scripts/heap_snapshot.py /path/heap.snap arrays [n]         lengths, storage, and the fields that hold the live ones
  scripts/heap_snapshot.py /path/heap.snap buffers [n]        the typed arrays' bytes by the field that holds the view
  scripts/heap_snapshot.py /path/heap.snap unreferenced [n]   dead cells that no word of the heap refers to
  scripts/heap_snapshot.py /path/heap.snap fields <Class,...|top:N>   what each field of a class holds

"Alive" is what the collection before the snapshot marked, so a program that never collected needs
TSAOT_MEM_STATS_GC=1 for it. A dead cell no word refers to was never stored, or everything it was stored in has been
overwritten or freed: what a free at the end of a function could have taken. The reader knows the runtime's cells
(ts_rt.h) and blocks (ts_rt.c gc_block); the version in the header is TS_HEAP_SNAPSHOT_VERSION."""
import collections
import sys

import numpy as np

MB = 1048576
BLOCK = 65536
MAGIC, VERSION = 0x50414E5354414E52, 1
KINDS = {1: "object", 2: "array", 3: "string", 4: "function", 5: "map", 6: "set", 7: "arraybuffer", 8: "typedarray",
         9: "regexp", 10: "promise", 12: "accessor", 13: "symbol"}
OBJECT, ARRAY, STRING, FUNCTION, MAP, SET, BUFFER, VIEW = 1, 2, 3, 4, 5, 6, 7, 8
UNDEFINED, NULL = 4 << 48, 5 << 48
COMPACT = (4, 6)  # a class field's kind (ts_class_field.numeric) whose four bytes are a reference
BLOCKS = ["free", "payload", "large", "large (rest)", "cell", "large cell"]


class Snapshot:
    """The cells as arrays: address `a` (from the base), size `z`, kind `k`, class word `cls`, `alive`."""

    def __init__(self, path):
        image = np.memmap(path, dtype=np.uint8, mode="r")
        at = 0

        def take(dtype, count):
            nonlocal at
            r = np.frombuffer(image, dtype=dtype, count=int(count), offset=at)
            at += r.nbytes
            return r

        magic, version, self.base, self.n, nclass, nwords, bitmap, blk = (int(x) for x in take("<u8", 8))
        if magic != MAGIC or version != VERSION or blk != 32:
            sys.exit("%s: not a heap snapshot of this version" % path)
        self.class_size = take("<u4", nclass)
        take("<u4", nwords)
        self.blocks = take(np.dtype([("state", "u1"), ("cls", "u1"), ("mark", "u1"), ("dirty", "u1"), ("epoch", "<u4"),
                                     ("cursor", "<u4"), ("live", "<u4"), ("next", "<u4"), ("prev", "<u4"),
                                     ("nblocks", "<u4"), ("slack", "<u4")]), self.n)
        bits = take("u1", self.n * bitmap * 8)
        self.u4 = np.frombuffer(image, dtype="<u4", count=self.n * (BLOCK // 4), offset=at)
        self.u8 = np.frombuffer(image, dtype="<u8", count=self.n * (BLOCK // 8), offset=at)
        state = self.blocks["state"]
        starts, sizes = [], []
        for b in np.nonzero(state == 4)[0]:
            size = int(self.class_size[self.blocks["cls"][b]])
            count = BLOCK // size
            starts.append(b * BLOCK + np.arange(count, dtype=np.int64) * size)
            sizes.append(np.full(count, size, np.int64))
        large = np.nonzero(state == 5)[0]
        starts.append(large.astype(np.int64) * BLOCK)
        sizes.append(self.blocks["nblocks"][large].astype(np.int64) * BLOCK - self.blocks["slack"][large])
        a, z = np.concatenate(starts), np.concatenate(sizes)
        head = self.u4[a // 4]
        kind = (head & 255).astype(np.uint8)
        made = (kind > 0) & (((head >> 8) & 3) != 2)
        self.a, self.z, self.k = a[made], z[made], kind[made]
        granule = self.a >> 3
        self.alive = ((bits[granule >> 3] >> (granule & 7)) & 1).astype(bool)
        big = state[self.a >> 16] == 5  # a large cell's mark is its block's
        self.alive[big] = self.blocks["mark"][self.a[big] >> 16] != 0
        self.cls = self.u4[self.a // 4 + 1] & 0x3FFFFFFF
        self.names, self.fields, self.size = {}, {}, {}
        for line in open(path + ".classes", errors="replace"):
            part = line.rstrip("\n").split(" ")
            word = int(part[0])
            self.names[word], self.size[word] = part[3], int(part[2])
            self.fields[word] = [(n, int(o), int(t)) for n, o, t in (x.rsplit(":", 2) for x in part[4:] if x)]

    def name(self, word):
        return self.names.get(int(word), "class word %d" % word)

    def field(self, cells, offset, kind):
        """The words of one field of the instances `cells`, a four-byte reference decoded."""
        if kind not in COMPACT:
            return self.u8[(cells + offset) // 8]
        code = self.u4[(cells + offset) // 4].astype(np.uint64)
        cage = np.uint64(self.base & ~((1 << 35) - 1))
        return np.where(code == 0, np.uint64(UNDEFINED), cage | (code << np.uint64(3)))

    def instances(self, alive=True):
        """(class word, addresses) of each class with instances."""
        m = (self.k == OBJECT) & (self.alive if alive else ~self.alive)
        words, cells = self.cls[m], self.a[m]
        order = np.argsort(words, kind="stable")
        words, cells = words[order], cells[order]
        for word, part in zip(np.unique(words), np.split(cells, np.nonzero(np.diff(words))[0] + 1)):
            yield int(word), part

    def elements(self, cells):
        """The element words of the arrays `cells`."""
        data = self.u8[cells // 8 + 2].astype(np.int64) - self.base
        length = self.u4[cells // 4 + 6].astype(np.int64)
        ok = (data > 0) & (data < self.n * BLOCK) & (length > 0)
        data, length = data[ok] // 8, length[ok]
        if not len(data):
            return self.u8[:0]
        first = np.concatenate([[0], np.cumsum(length)[:-1]])
        return self.u8[np.repeat(data, length) + np.arange(length.sum()) - np.repeat(first, length)]

    def map_values(self, cells):
        keys = self.u8[cells // 8 + 2].astype(np.int64) - self.base
        length, cap = self.u4[cells // 4 + 8].astype(np.int64), self.u4[cells // 4 + 9].astype(np.int64)
        ok = (keys > 0) & (keys < self.n * BLOCK) & (length > 0)
        at, length = keys[ok] // 8 + cap[ok], length[ok]
        if not len(at):
            return self.u8[:0]
        first = np.concatenate([[0], np.cumsum(length)[:-1]])
        return self.u8[np.repeat(at, length) + np.arange(length.sum()) - np.repeat(first, length)]

    def holders(self, note):
        """note(words, label) for every place a live cell keeps a reference in: fields, elements, map values."""
        for word, cells in self.instances():
            for name, offset, kind in self.fields.get(word, []):
                if kind == 0 or kind in COMPACT:
                    note(self.field(cells, offset, kind), self.name(word) + "." + name)
        note(self.elements(self.a[(self.k == ARRAY) & self.alive]), "[an array's element]")
        note(self.map_values(self.a[(self.k == MAP) & self.alive]), "[a map's value]")


class Lookup:
    """From words to the indices of the cells they refer to."""

    def __init__(self, s, cells):
        self.order = np.argsort(cells)
        self.sorted = cells[self.order] + s.base

    def __call__(self, words):
        if not len(self.sorted) or not len(words):
            return np.zeros(0, int)
        v = words.astype(np.int64)
        i = np.searchsorted(self.sorted, v)
        i[i == len(self.sorted)] = 0
        return self.order[i[self.sorted[i] == v]]


def summary(s, n):
    state = s.blocks["state"]
    print("blocks, MB: " + ", ".join("%s %.1f" % (name, (state == i).sum() / 16) for i, name in enumerate(BLOCKS)))
    print("%-12s %9s %8s   %9s %8s   %8s" % ("kind", "cells", "MB", "alive", "MB", "garbage"))
    rows = [(KINDS.get(int(k), str(k)), s.k == k) for k in np.unique(s.k)] + [("all", s.k > 0)]
    for name, m in rows:
        al = m & s.alive
        t, l = s.z[m].sum() / MB, s.z[al].sum() / MB
        print("%-12s %9d %8.1f   %9d %8.1f   %8.1f" % (name, m.sum(), t, al.sum(), l, t - l))
    m = s.k == OBJECT
    words, z, al = s.cls[m], s.z[m], s.alive[m]
    rows = []
    for c in np.unique(words):
        q = words == c
        rows.append((z[q].sum(), q.sum(), z[q & al].sum(), (q & al).sum(), c))
    rows.sort(reverse=True)
    print("\n%-34s %6s %9s %8s   %9s %8s   %8s" % ("class", "bytes", "cells", "MB", "alive", "MB", "garbage"))
    for t, cells, live, nlive, c in rows[:n]:
        print("%-34s %6.0f %9d %8.2f   %9d %8.2f   %8.2f" % (s.name(c), t / cells, cells, t / MB, nlive, live / MB, (t - live) / MB))


def arrays(s, n):
    m = s.k == ARRAY
    a, al = s.a[m], s.alive[m]
    data, length, cap = s.u8[a // 8 + 2].astype(np.int64) - s.base, s.u4[a // 4 + 6], s.u4[a // 4 + 7].astype(np.int64)
    outside = data != a + 32
    for name, q in (("alive", al), ("garbage", ~al)):
        e = q & outside
        print("%-8s %d arrays, %d with storage of their own: %.1f MB of elements in %.1f MB" %
              (name, q.sum(), e.sum(), length[e].astype(np.int64).sum() * 8 / MB, cap[e].sum() * 8 / MB))
        c = collections.Counter(np.minimum(length[q], 16).tolist())
        print("         by length: " + "  ".join("%s%d: %d" % (">=" if k == 16 else "", k, v) for k, v in sorted(c.items())))
    find = Lookup(s, a)
    count, size = collections.Counter(), collections.Counter()

    def note(words, label):
        i = np.unique(find(words))
        if len(i):
            count[label] += len(i)
            size[label] += len(i) * 48 + int(cap[i][outside[i]].sum()) * 8

    s.holders(note)
    print("\n%-56s %9s %8s" % ("held by", "arrays", "MB"))
    for label, b in size.most_common(n):
        print("%-56s %9d %8.2f" % (label, count[label], b / MB))


def buffers(s, n):
    m = s.k == BUFFER
    cells, al = s.a[m], s.alive[m]
    length = s.u4[cells // 4 + 10].astype(np.int64)
    print("live %d, %.1f MB; garbage %d, %.1f MB (the bytes are outside the heap's blocks)" %
          (al.sum(), length[al].sum() / MB, (~al).sum(), length[~al].sum() / MB))
    views = s.a[s.k == VIEW]
    of = np.full(len(views), -1)
    find_buffer = Lookup(s, cells)
    for i in range(2, 8):
        v = s.u8[views // 8 + i].astype(np.int64)
        at = np.searchsorted(find_buffer.sorted, v)
        at[at == len(find_buffer.sorted)] = 0
        hit = find_buffer.sorted[at] == v
        of[hit] = find_buffer.order[at[hit]]
    find = Lookup(s, views)
    seen, count, size = set(), collections.Counter(), collections.Counter()

    def note(words, label):
        for i in np.unique(find(words)):
            b = int(of[i])
            if b >= 0 and b not in seen:
                seen.add(b)
                count[label] += 1
                size[label] += int(length[b])

    s.holders(note)
    print("%-56s %9s %8s" % ("held by", "buffers", "MB"))
    for label, b in size.most_common(n):
        print("%-56s %9d %8.2f" % (label, count[label], b / MB))


def unreferenced(s, n):
    limit = s.n * BLOCK
    named = np.zeros(limit >> 3, dtype=bool)  # by eight bytes of the heap: some word of it refers to them
    for b in np.nonzero(s.blocks["state"] != 0)[0]:
        words = s.u8[b * (BLOCK // 8):(b + 1) * (BLOCK // 8)]
        at = (words & np.uint64((1 << 48) - 1)).astype(np.int64) - s.base
        at = at[((words >> np.uint64(48)) <= 2) & (at >= 0) & (at < limit) & (at & 7 == 0)]
        named[at >> 3] = True
    for alive in (True, False):
        for word, cells in s.instances(alive):
            for _, offset, kind in s.fields.get(word, []):
                if kind in COMPACT:
                    at = s.field(cells, offset, kind).astype(np.int64) - s.base
                    named[at[(at >= 0) & (at < limit)] >> 3] = True
    print("%-12s %10s   %s" % ("garbage", "MB", "of it nothing in the heap refers to"))
    for k in np.unique(s.k):
        m = (s.k == k) & ~s.alive
        free = ~named[s.a[m] >> 3]
        print("%-12s %10.1f   %6.1f MB, %d of %d cells" % (KINDS.get(int(k), k), s.z[m].sum() / MB, s.z[m][free].sum() / MB, free.sum(), m.sum()))
    a = s.a[(s.k == ARRAY) & ~s.alive]
    cap = s.u4[a // 4 + 7].astype(np.int64)
    outside = s.u8[a // 8 + 2].astype(np.int64) - s.base != a + 32
    free = ~named[a >> 3]
    print("the dead arrays' own storage: %.1f MB, of the unreferenced ones %.1f MB" % (cap[outside].sum() * 8 / MB, cap[outside & free].sum() * 8 / MB))
    rows = []
    for word, cells in s.instances(False):
        size = int(s.z[np.searchsorted(s.a, cells[0])]) if len(cells) else 0
        rows.append((len(cells) * size / MB, (~named[cells >> 3]).sum() * size / MB, s.name(word)))
    rows.sort(reverse=True)
    for total, part, name in rows[:n]:
        print("   %-34s %6.2f MB, unreferenced %6.2f" % (name, total, part))


def fields(s, which):
    size = collections.Counter()
    found = {}
    for word, cells in s.instances():
        found.setdefault(s.name(word), []).append((word, cells))
        size[s.name(word)] += len(cells) * s.size.get(word, 0)
    names = [x for x, _ in size.most_common(int(which[4:]))] if which.startswith("top:") else which.split(",")
    for name in names:
        for word, cells in found.get(name, []):
            print("\n%s: %d live, %d bytes of fields and header" % (name, len(cells), s.size.get(word, 0)))
            for field, offset, kind in sorted(s.fields.get(word, []), key=lambda f: f[1]):
                if kind == 0 or kind in COMPACT:
                    v = s.field(cells, offset, kind)
                    top = (v >> np.uint64(48)).astype(int)
                    note = "undefined %3.0f%%  null %3.0f%%  object %3.0f%%  string %3.0f%%" % tuple(
                        100 * x.mean() for x in (v == UNDEFINED, v == NULL, top == 0, (top == 2) | (top == 3)))
                    width = 4 if kind in COMPACT else 8
                elif kind == 1:
                    v = s.u8[(cells + offset) // 8].view("<f8")
                    note, width = "double     0 %3.0f%%  -1 %3.0f%%" % (100 * (v == 0).mean(), 100 * (v == -1).mean()), 8
                else:
                    v = s.u4[(cells + offset) // 4].view("<i4")
                    note, width = "int32      0 %3.0f%%  -1 %3.0f%%  max %d" % (100 * (v == 0).mean(), 100 * (v == -1).mean(), v.max()), 4
                print("   +%-4d %d  %-30s %s  distinct %d" % (offset, width, field, note, len(np.unique(v))))


def main():
    if len(sys.argv) < 2 or sys.argv[1] in ("-h", "--help"):
        sys.exit(__doc__)
    s = Snapshot(sys.argv[1])
    report = sys.argv[2] if len(sys.argv) > 2 else "summary"
    rest = sys.argv[3] if len(sys.argv) > 3 else ""
    if report == "fields":
        fields(s, rest or "top:10")
    elif report in ("summary", "arrays", "buffers", "unreferenced"):
        {"summary": summary, "arrays": arrays, "buffers": buffers, "unreferenced": unreferenced}[report](s, int(rest or 40))
    else:
        sys.exit(__doc__)


if __name__ == "__main__":
    main()
