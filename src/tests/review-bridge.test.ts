import test from 'node:test';
import assert from 'node:assert/strict';
import { channel } from 'node:diagnostics_channel';
import {
  fallbackChannel,
  getFallbackCounts,
  getFallbackReasons,
  resetSoftErrorTelemetry,
} from '../core/runtime-error-telemetry.js';

test('fallback diagnosis preserves the original event without retaining message text', () => {
  resetSoftErrorTelemetry();
  const label = 'snapshot:write:commit';
  const messages: unknown[] = [];
  const listener = (event: unknown) => { messages.push(event); };
  const events = channel('hakimi.fallback');
  events.subscribe(listener);
  try {
    fallbackChannel.publish(label, Object.assign(new Error('private text'), { code: 'ENOSPC' }));
    assert.deepEqual(messages, [label]);
    assert.equal(getFallbackCounts()[label], 1);
    const snapshot = getFallbackReasons();
    assert.equal(snapshot[label]?.category, 'ENOSPC');
    assert.ok(!JSON.stringify(snapshot).includes('private text'));
    snapshot[label]!.category = 'changed';
    assert.equal(getFallbackReasons()[label]?.category, 'ENOSPC');
    fallbackChannel.publish(label, { get code() { throw Error('hidden'); } });
    assert.equal(getFallbackReasons()[label]?.category, 'unreadable');
    fallbackChannel.publish(label, new SyntaxError('private text'));
    assert.equal(getFallbackReasons()[label]?.category, 'parse');
  } finally {
    events.unsubscribe(listener);
    resetSoftErrorTelemetry();
  }
});

test('fallback reasons expire with their counts and reset together', () => {
  resetSoftErrorTelemetry();
  try {
    for (let i = 0; i < 140; i++) fallbackChannel.publish('queue:notify:job' + i, new Error());
    assert.equal(Object.keys(getFallbackReasons()).length, 128);
    assert.deepEqual(Object.keys(getFallbackCounts()), Object.keys(getFallbackReasons()));
    channel('hakimi.fallback').publish('old:cleanup:close');
    assert.equal(getFallbackReasons()['queue:notify:job12'], undefined);
  } finally {
    resetSoftErrorTelemetry();
  }
  assert.deepEqual(getFallbackReasons(), {});
});
