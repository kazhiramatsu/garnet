#!/usr/bin/env bash
# Check the IR as well as the V8 output of the conformance fixture.
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root"
work="$(mktemp -d "${TMPDIR:-/tmp}/garnet-projection.XXXXXX")"
trap 'rm -rf "$work"' EXIT
node exporter/exporter.js tests/conformance/exhaustive/arrays/literal_projection.ts "$work/input.json" "$work/labels.json"
"${TSAOT:-analyzer/target/release/tsaot}" "$work/input.json" sroa > "$work/output.json"
node - "$work/output.json" <<'JS'
const assert = require('node:assert/strict');
const { functions } = require(process.argv[2]);
const byName = new Map(functions.map(f => [f.name, f]));
for (const name of ['readOne', 'readTwo', 'readLength', 'readGuarded']) {
  const { body } = byName.get(name);
  for (const op of ['AllocArray', 'Call', 'ArrayLen', 'LoadIndex', 'StoreIndex'])
    assert(!body.some(i => i.kind === op), name + ' retained ' + op);
}
// The module calls second with a missing entry and passes other arrays
// to functions that mutate them or keep them in a global.
const main = byName.get('__module_init');
for (const name of ['second', 'change', 'keep']) {
  const id = byName.get(name).id;
  assert(main.body.some(i => i.kind === 'Call' && i.callee.func === id), 'lost call to ' + name);
}
console.log('literal projections eliminated, unsafe calls retained');
JS

node exporter/exporter.js tests/conformance/exhaustive/arrays/singleton_iteration.ts "$work/list.json" "$work/list_labels.json"
"${TSAOT:-analyzer/target/release/tsaot}" "$work/list.json" sroa > "$work/lists.json"
node - "$work/lists.json" <<'JS'
const assert = require('node:assert/strict');
const { functions } = require(process.argv[2]);
const named = name => functions.find(f => f.name === name);
function instructions(body) {
  return body.flatMap(i => [i, ...['thenBody','elseBody','condBody','body'].flatMap(k => instructions(i[k] || []))]);
}
function sequences(body) {
  return [body, ...body.flatMap(i => ['thenBody','elseBody','condBody','body'].flatMap(k => i[k] ? sequences(i[k]) : []))];
}
const callsProducer = i => i.kind === 'Call' && i.callee.func === named('members').id;
for (const name of ['walk', 'repeated']) {
  const ops = instructions(named(name).body);
  assert(!ops.some(callsProducer), name + ' retained the producer call');
  assert(!ops.some(i => i.kind === 'AllocArray'), name + ' retained the singleton');
  assert(ops.some(i => i.builtin === 'forof.fusedSource'), name + ' lost the existing iterable');
  // The list is defined once, in the sequence of the loop that reads it and before it: only then is it a
  // known array there, and the existing list reads through the accessors the unfused loop has.
  assert(sequences(named(name).body).some(seq => {
    const at = seq.findIndex(i => i.builtin === 'forof.fusedSource');
    return at >= 0 && seq.slice(at + 1).some(i => i.kind === 'Loop' &&
      instructions(i.condBody || []).some(c => c.kind === 'ArrayLen' && c.arr === seq[at].dst));
  }), name + ' defines the list where its loop does not see the definition');
  assert.equal(ops.filter(i => i.dst !== undefined && i.dst === ops.find(o => o.builtin === 'forof.fusedSource').dst).length, 1,
    name + ' defines the list more than once');
}
assert(instructions(named('retained').body).some(callsProducer), 'escaping list lost its identity');
console.log('immediate iterations fused, escaping list retained');
JS
