import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createMediaWakePrewarmer } from '../core/bridge/media-wake-prewarmer.js';
import { createAuditAndToolLogManager } from '../core/bridge/audit-and-tool-log.js';
test('clear stops queued media work, late completion cannot evict or repopulate new work', async () => {
  const cache = createMediaWakePrewarmer({ concurrency: 1 });
  const old = Promise.withResolvers<boolean>(),
    fresh = Promise.withResolvers<boolean>();
  const seen: string[] = [];
  const options = { sessionKey: 'chat', unreadMessages: [{ media: [{ file: 'a' }, { file: 'b' }] }] };
  const first = cache.prewarmComplexWakeMedia({
    ...options,
    warmMediaItem: (m) => {
      seen.push(m.file!);
      return old.promise;
    },
  });
  await Promise.resolve();
  cache.clear();
  const next = cache.prewarmComplexWakeMedia({ ...options, warmMediaItem: () => fresh.promise });
  old.resolve(true);
  await first;
  assert.deepEqual(seen, ['a']);
  assert.equal(cache.hasWarmed('media:chat:a'), false);
  fresh.resolve(true);
  await next;
  assert.equal(cache.hasWarmed('media:chat:a'), true);
});
test('tool audit masks nested fields for object and serialized arguments', () => {
  const lines: string[] = [];
  const manager = createAuditAndToolLogManager({
    feedbackFile: '',
    toolLogFile: '',
    readJsonSafe: () => [],
    atomicWriteJson: () => {},
    createCappedLogger: () => (line) => lines.push(line),
    redactSensitiveText: (s) => s,
  });
  const data = { nested: [{ password: 'dummy-value', valid: 'keep' }] };
  for (const args of [data, JSON.stringify(data), JSON.stringify(JSON.stringify(data))])
    manager.appendToolLog({ args });
  assert.equal(lines.length, 3);
  for (const line of lines) {
    assert.doesNotMatch(line, /dummy-value/);
    assert.match(line, /keep/);
  }
  assert.equal(data.nested[0]?.password, 'dummy-value');
});
