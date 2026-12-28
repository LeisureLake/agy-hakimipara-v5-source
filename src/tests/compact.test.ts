import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EventEmitter } from 'node:events';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
type Compact = typeof import('../core/agy/private-compact.js');
const load = (root: string): Promise<Compact> =>
  import(pathToFileURL(resolve(root, 'src/agy/private-compact.js')).href);
test('private handover omits unread and zero-budget fields, normal handover matches old prompts', async () => {
  const [old, next] = await Promise.all([load('compat'), load('.runtime')]);
  const input = {
    recentMessages: [
      { seq: 1, isSelf: true, text: 'first' },
      { seq: 2, text: 'unread' },
      { seq: 3, text: 'last' },
    ],
    unreadSeqs: [2],
  };
  const prompt = next.buildExtendedPrivateHandover(input);
  assert.equal(prompt, old.buildExtendedPrivateHandover(input));
  assert.doesNotMatch(prompt, /unread/);
  assert.equal(
    next.buildExtendedPrivateHandover({
      ...input,
      config: { carryoverMaxMessages: 0, carryoverSelfSamples: 0 },
    }),
    '',
  );
});
test('compact timeout keeps the force-stop timer until the child exits', async (t) => {
  const next = await load('.runtime');
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const signals: string[] = [];
  const stub = Object.assign(new EventEmitter(), { kill: (signal: string) => signals.push(signal) });
  const result = next.executeAgyCliCompact({
    binaryPath: 'test-only',
    conversationId: 'fixture',
    timeoutSec: 1,
    spawnImpl: (() => stub) as unknown as typeof import('node:child_process').spawn,
  });
  t.mock.timers.tick(6000);
  assert.deepEqual(await result, { ok: false, error: 'compact_timeout:1s' });
  t.mock.timers.tick(3000);
  assert.deepEqual(signals, ['SIGTERM', 'SIGKILL']);
  stub.emit('close', 1);
});
