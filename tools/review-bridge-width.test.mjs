import assert from 'node:assert/strict';
import test from 'node:test';
import { execFileSync } from 'node:child_process';

test('bridge consumers and assembly adapters have no wide service inputs', () => {
  const report = JSON.parse(execFileSync(process.execPath, ['tools/check-bridge-services.mts'], { encoding: 'utf8' }));
  assert.ok(report.consumers.length > 0);
  assert.deepEqual(report.expanded, []);
  assert.deepEqual(report.adapters, []);
});
