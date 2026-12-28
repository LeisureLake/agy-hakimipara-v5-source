import assert from 'node:assert/strict';
import { channel } from 'node:diagnostics_channel';
import test from 'node:test';
import { getFallbackCounts, resetSoftErrorTelemetry } from '../core/runtime-error-telemetry.js';

test('fallback counters reject exception payloads, cap storage and return isolated snapshots', () => {
  const events = channel('hakimi.fallback');
  resetSoftErrorTelemetry();
  try {
    events.publish(new Error('private content'));
    events.publish('bad label:write:message body');
    events.publish('fs:lookup:' + 'a'.repeat(181));
    assert.deepEqual(getFallbackCounts(), {});
    for (let i = 0; i < 128; i++) events.publish('fs:lookup:read' + i);
    events.publish('fs:lookup:read0');
    events.publish('fs:cleanup:close');
    const snapshot = getFallbackCounts();
    assert.equal(Object.keys(snapshot).length, 128);
    assert.equal(snapshot['fs:lookup:read0'], 2);
    assert.equal(snapshot['fs:lookup:read1'], undefined);
    snapshot['fs:cleanup:close'] = 100;
    assert.equal(getFallbackCounts()['fs:cleanup:close'], 1);
  } finally {
    resetSoftErrorTelemetry();
  }
  assert.deepEqual(getFallbackCounts(), {});
});
