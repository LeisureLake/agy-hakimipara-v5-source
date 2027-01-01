import fs from 'node:fs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

// platform103 has a dedicated OS/evidence workflow. All other test files must
// have a group. Use explicit paths so Windows and Unix discover the same files.
const files = fs
  .readdirSync('tools')
  .filter((f) => f.endsWith('.test.mjs'))
  .sort();
const included = files.filter((f) => /^(audit|review)-/.test(f));
assert.deepEqual(
  files.filter((f) => !included.includes(f)),
  ['platform103.test.mjs'],
  'Unclassified tests: use audit-/review- or register an independent workflow',
);
assert.ok(included.some((f) => f.startsWith('review-')) && included.some((f) => f.startsWith('audit-')));
included.push('audit-storage.mjs', 'audit-wechat-map.mjs');
const suites = included.map((f) => 'tools/' + f);
export function runAudits(selected = suites) {
  console.log('Source audit manifest', selected.length, JSON.stringify(selected));
  if (!selected.length || process.argv.includes('--list')) return;
  const run = spawnSync(
    process.execPath,
    ['--test', '--test-concurrency=1', '--test-reporter=tap', ...selected],
    { encoding: 'utf8', maxBuffer: 128 * 1024 * 1024, windowsHide: true },
  );
  if (run.error) throw run.error;
  process.stdout.write(run.stdout);
  process.stderr.write(run.stderr);
  assert.equal(run.status, 0, 'Source audits failed');
  const counts = Object.fromEntries(
    [...run.stdout.matchAll(/^# (tests|pass|fail|cancelled|skipped|todo) (\d+)\r?$/gm)].map((m) => [
      m[1],
      Number(m[2]),
    ]),
  );
  assert.ok(counts.tests > 0 && counts.tests === counts.pass);
  for (const metric of ['fail', 'cancelled', 'skipped', 'todo']) assert.equal(counts[metric], 0, metric);
}
export { suites };
if (import.meta.main) runAudits();
