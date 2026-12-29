// Retain the original per-function gate. Also protect newly lowered module budgets.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const rows = readFileSync('docs/architecture81-modules.csv', 'utf8').trimEnd().split(/\r?\n/).slice(1);
assert.equal(rows.length, 966);
const limits = new Map(rows.map(row => {
  assert.ok(!row.includes('"'), 'Review CSV quoting before comparing the snapshot');
  const fields = row.split(',');
  assert.equal(fields.length, 21);
  return [fields[2], { peak: +fields[10], total: +fields[16], async: +fields[17] }];
}));
assert.equal(limits.size, rows.length);
const run = (name, ...args) => JSON.parse(execFileSync(process.execPath, ['tools/' + name, ...args], { encoding: 'utf8' }));
const changes = [];
const actual = new Map();
const { calls, counts } = run('audit-io-inventory76.mjs');
for (const site of calls) {
  const path = 'src/core/' + site.file;
  const current = actual.get(path) ?? { total: 0, async: 0 };
  current.total++;
  if (site.group === 'async') current.async++;
  actual.set(path, current);
}
for (const [file, metrics] of actual) {
  const baseline = limits.get(file);
  for (const metric of ['total', 'async']) {
    const max = baseline?.[metric] ?? 0;
    if (metrics[metric] > max) changes.push({ file, metric, max, actual: metrics[metric] });
  }
}
for (const { file, peak } of run('check-complexity74.mjs', '--details')) {
  const max = Math.max(29, limits.get(file)?.peak ?? 0);
  if (peak > max) changes.push({ file, metric: 'peak', max, actual: peak });
}
console.log(JSON.stringify({ counts, changes }, null, 2));
assert.deepEqual(changes, []);
assert.equal(counts.module, 0);
assert.ok(calls.length <= 992 && counts.async <= 40);
