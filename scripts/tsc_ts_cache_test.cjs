// node scripts/tsc_ts_cache_test.cjs build/<patched>/source
// Transpile the actual cache classes. Forced hash collisions are hard to trigger from a project.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const ts = require('../exporter/node_modules/typescript');
const src = path.join(process.argv[2], 'src/compiler');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'garnet-cache-'));
try {
  for (const name of ['symbol', 'checker-types', 'link-tables']) {
    const source = fs.readFileSync(path.join(src, name + '.ts'), 'utf8');
    const js = ts.transpileModule(source, {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
    }).outputText;
    fs.writeFileSync(path.join(temp, name + '.js'), js);
  }
  const { TypeListTable, ReferenceCache } = require(path.join(temp, 'checker-types.js'));
  const a = { id: 1 }, b = { id: 2 }, c = { id: 1 };
  const lists = new TypeListTable();
  const refs = new ReferenceCache();
  const input = [[], [a], [a, b], [b, a], [c], [b], [c, b, a]];
  const scratch = [];
  const stored = [];
  const hash = 0;
  assert.equal(refs.get(hash, []), undefined);
  for (const parts of input) {
    scratch.push(...parts);
    const owned = lists.intern(hash, scratch, true);
    assert.notEqual(owned, scratch);
    scratch.length = 0;
    assert.deepEqual(owned, parts);
    if (parts.length) assert.equal(lists.intern(hash, parts), owned);
    assert.equal(refs.get(hash, parts), undefined);
    const ref = { resolvedTypeArguments: owned };
    refs.add(hash, ref);
    stored.push(ref);
    for (let i = 0; i < stored.length; i++) assert.equal(refs.get(hash, input[i]), stored[i]);
  }
  const other = { resolvedTypeArguments: [a] };
  refs.add(17, other);
  assert.equal(refs.get(17, [a]), other);
  assert.equal(refs.get(0, [a]), stored[1]);
  assert.equal(refs.get(0, [a, c]), undefined);
  console.log('cache identity, hash collisions and scratch ownership passed');

  // Exercise the entire range of page positions, including the byte that
  // wraps at 256. Deleting a non-last entry must preserve the moved value.
  const { CompactLinkTable, CompactIntLinkTable, LinkTable } = require(path.join(temp, 'link-tables.js'));
  for (const Table of [LinkTable, CompactLinkTable, CompactIntLinkTable]) {
    const table = new Table();
    const model = new Map();
    const missing = Table === CompactIntLinkTable ? 0 : undefined;
    function set(id, value) {
      table.set(id, value);
      if (value === missing) model.delete(id);
      else model.set(id, value);
      assert.equal(table.get(id), value);
      if (Table === CompactLinkTable) assert.equal(table.size, model.size);
    }
    function verify(base) {
      for (let i = 0; i < 256; i++) assert.equal(table.get(base + i), model.get(base + i) ?? missing);
    }
    for (const base of [0, 256, 4096]) {
      for (let i = 0; i < 256; i++) set(base + ((93 * i) & 255), i + 1);
      verify(base);
      for (let i = 0; i < 256; i++) {
        const id = base + ((71 * i) & 255);
        set(id, missing);
        set(id, missing);
        verify(base);
        set(id, i + 1);
        set(id, -1);
        verify(base);
      }
    }
    for (let i = 0; i < 20000; i++) {
      const id = (i * 533 + (i >> 3) * 3) & 2047;
      set(id, i % 7 < 3 ? missing : i);
      if (i % 177 === 0) verify(id & ~255);
    }
    table.clear();
    model.clear();
    verify(0);
    verify(4096);
    set(255, 1);
    set(255, 0);
  }
  console.log('link table insertion, replacement, deletion and reuse passed');

  // Force the first write after publication in both the publishing checker
  // and a worker. Extract the merge operations so other compiler subsystems
  // cannot choose when to merge, assign ids, or dispose a checker.
  const symbols = fs.readFileSync(path.join(src, 'checker-symbols.ts'), 'utf8');
  const ast = ts.createSourceFile('checker-symbols.ts', symbols, ts.ScriptTarget.Latest);
  const operations = ['TableChanges', 'MergedGlobals', 'shareMergedGlobals', 'setMergedSymbol', 'getMergedSymbol'];
  const selected = ast.statements.filter(n => n.name && operations.includes(n.name.text));
  assert.equal(selected.length, operations.length);
  const mergeModule = [
    "import { LinkTable } from './link-tables.js';",
    "import { Symbol, SymbolFlags, getSymbolId } from './symbol.js';",
    ...selected.map(n => n.getText(ast)),
    'export { setMergedSymbol };',
  ].join('\n');
  fs.writeFileSync(path.join(temp, 'merges.js'), ts.transpileModule(mergeModule, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText);
  const { TableChanges, shareMergedGlobals, setMergedSymbol, getMergedSymbol } = require(path.join(temp, 'merges.js'));
  const publisher = {
    globalThisSymbol: { name: 'globalThis' }, undefinedSymbol: {}, fileIndex: new Map(),
    globals: new Map(), mergedSymbols: new Map(), mergedSymbolIndex: new LinkTable(), maxMergedSymbolId: 0,
    ambientModuleSymbols: [], patternAmbientModules: [], mergeDiagnostics: [],
    patternAmbientModuleAugmentations: new Map(), patternAmbientModuleAugmentationTargets: new Map(),
  };
  const original = { id: 13 }, replacement = { id: 14 }, far = { id: 100050 };
  setMergedSymbol(publisher, 255, original);
  setMergedSymbol(publisher, 256, original);
  const snapshot = shareMergedGlobals(publisher);
  const reader = () => ({
    mergedGlobals: snapshot, mergedSymbols: snapshot.mergedSymbols,
    mergedSymbolIndex: snapshot.symbolIndex, maxMergedSymbolId: snapshot.maxMergedSymbolId,
  });
  const worker = reader(), sibling = reader();
  const empty = { id: 0 };
  assert.equal(getMergedSymbol(worker, empty), empty);
  assert.equal(getMergedSymbol(worker, far), far);
  setMergedSymbol(worker, 255, replacement);
  setMergedSymbol(worker, far.id, replacement);
  assert.equal(getMergedSymbol(worker, { id: 255 }), replacement);
  assert.equal(getMergedSymbol(worker, { id: 256 }), original);
  assert.equal(getMergedSymbol(worker, far), replacement);
  assert.equal(getMergedSymbol(sibling, far), far);
  assert.equal(getMergedSymbol(sibling, { id: 255 }), original);
  assert.equal(snapshot.mergedSymbols.get(255), original);
  assert.equal(snapshot.mergedSymbols.has(far.id), false);
  publisher.mergedSymbolChanges = new TableChanges();
  setMergedSymbol(publisher, 256, replacement);
  assert.equal(getMergedSymbol(publisher, { id: 256 }), replacement);
  assert.equal(getMergedSymbol(sibling, { id: 256 }), original);
  publisher.mergedSymbolChanges.undo(publisher.mergedSymbols);
  assert.equal(publisher.mergedSymbols.get(256), original);
  assert.equal(snapshot.maxMergedSymbolId, 256);
  console.log('merged symbol snapshots, local writes and library undo passed');
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}
