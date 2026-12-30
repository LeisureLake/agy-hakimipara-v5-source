// Run after npm run build:standalone from the repository root on Windows.
// Only the final stage copies .runtime-ts. Don't start a build while this command runs.
import { meetsMaintenanceTargets } from './maintenance-targets.mts';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const checks = [
  'dictionaries',
  'diary-state',
  'vector-state',
  'sleep-state',
  'qq-turn',
  'incoming-turn',
  'sticker-backfill',
  'wake-prompt',
  'market-state',
  'memory-writes',
  'memory-schema',
  'profile-patch',
  'whale-receipts',
  'extension-state',
  'ui-composition',
];
const dir = '.data/goal95';
fs.mkdirSync(dir, { recursive: true });
const report = fs.mkdtempSync(path.join(dir, 'release-'));
console.log('Report directory', report);

function run(name: string, ...args: string[]) {
  console.log('Running', name);
  const output = fs.openSync(path.join(report, name + '.log'), 'wx');
  try {
    execFileSync(process.execPath, args, { windowsHide: true, stdio: ['ignore', output, 'inherit'] });
  } finally {
    fs.closeSync(output);
  }
}

function checkWorkspace() {
  const entries = fs.readdirSync('.runtime-ts').filter((f) => /^\.(dict|vectors|qq-turn|wake-check)-/.test(f));
  assert.deepEqual(entries, [], 'A comparison is still using .runtime-ts. Run the checks sequentially.');
}
function runComparisons() {
  checkWorkspace();
  run('architecture', 'tools/architecture-audit.mjs');
  run('delivery-load', 'tools/bench-delivery.mjs');
  // Some archived modules resolve dependencies via .runtime-ts/node_modules.
  // Their transient directories must be gone before the tag runner copies the app.
  for (const check of checks) run(check, 'tools/verify-' + check + '.mts');
  run('pet-renderer', 'tools/verify-pet-renderer.mjs');
  run('stream-bubbles', 'tools/verify-stream-bubbles.mjs');
  checkWorkspace();
  run('measure', 'tools/verify-maintenance.mts', '--details');
  const stats = JSON.parse(fs.readFileSync(path.join(report, 'measure.log'), 'utf8')).summary;
  const outstanding = stats.files - stats.atLeast95;
  console.log({ ...stats, below95: outstanding });
  return meetsMaintenanceTargets(stats);
}
function runTag() {
  const file = 'dist/tag-4910-with-singer.json';
  const before = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')).stamp : null;
  run('tag', 'tools/verify-v4910-windows.mjs');
  const result = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.notEqual(result.stamp, before);
  assert.equal(result.commit, '8b8878eab1ced5b8e4d557e9f41afa59c7604b84');
  assert.equal(result.passed, 196);
  assert.equal(result.skipped, 0);
  assert.equal(result.results.length, 196);
  for (const row of result.results) {
    assert.equal(row.code, 0, row.file);
    assert.equal(row.signal, null, row.file);
    assert.equal(row.timedOut, false, row.file);
    assert.equal(row.counts.tests, row.counts.pass, row.file);
    for (const key of ['skipped', 'fail', 'cancelled', 'todo'])
      assert.equal(row.counts[key] ?? 0, 0, row.file);
  }
  fs.copyFileSync(file, path.join(report, 'regression.json'));
  console.log('Git v4.9.10 with sing-cover passed 196/196');
}

assert.deepEqual(JSON.parse(fs.readFileSync('dist/standalone.json', 'utf8')).omitted, []);
const ready = runComparisons();
if (process.argv.includes('--comparisons-only')) {
  console.log('Comparisons only. Git regressions were not run.');
} else {
  runTag();
}
if (!ready) {
  console.log('Maintenance targets still outstanding.');
  if (process.argv.includes('--strict')) process.exitCode = 1;
}
