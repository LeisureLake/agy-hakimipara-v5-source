// Per-function I/O budgets prevent moving blocking work into another function
// or replacing a removed async-site write with a read elsewhere.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

function table(file, size) {
  const rows = readFileSync(file, 'utf8').trimEnd().split(/\r?\n/).slice(1);
  assert.equal(rows.length, size, file);
  return rows.map(row => {
    assert.ok(!row.includes('"'), 'Expected unquoted inventory fields');
    return row.split(',');
  });
}
function run(file, ...args) {
  return JSON.parse(execFileSync(process.execPath, ['tools/' + file, ...args], { encoding: 'utf8' }));
}
const limits = new Map(table('docs/architecture80-modules.csv', 966).map(row => [row[2], Number(row[10])]));
const budget = new Map();
const key = (...fields) => JSON.stringify(fields);
for (const [file, , name, group, call] of table('docs/architecture80-io.csv', 1179)) {
  const id = key(file, name, group, call);
  budget.set(id, (budget.get(id) ?? 0) + 1);
}
const regressions = [];
const modules = run('check-complexity74.mjs', '--details');
for (const { file, peak } of modules) {
  const ceiling = Math.max(29, limits.get(file) ?? 0);
  if (peak > ceiling) regressions.push({ file, peak, ceiling });
}
const { calls, counts } = run('audit-io-inventory76.mjs');
for (const { file, line, name, group, callee } of calls) {
  const id = key('src/core/' + file, name, group, callee);
  const remaining = budget.get(id) ?? 0;
  if (!remaining) regressions.push({ file, line, name, group, callee });
  else budget.set(id, remaining - 1);
}
console.log(JSON.stringify({ modules: modules.length, counts, regressions }, null, 2));
assert.equal(regressions.length, 0, 'Review new I/O or complexity with a per-function justification');
