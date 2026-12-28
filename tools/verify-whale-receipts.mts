import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

type Adapter = typeof import('../src/core/whale-wechat-adapter.js');
const mod: Adapter = await import(
  pathToFileURL(path.resolve('.runtime-ts/src/whale-wechat-adapter.js')).href
);
const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'whale-receipts-'));
try {
  const adapter = mod.createWhaleWeChatAdapter({ stateDir, launcherSystemScan: false });
  try {
    const { record } = adapter.idStore.upsert({ wxKey: 'test-peer', displayName: 'Tester', isGroup: false });
    const transport = adapter.asOneBotTransport();
    const [first, second] = await Promise.all([
      transport.sendPrivateMessage(record.id, [
        { type: 'text', data: { text: 'first' } },
        { type: 'poke', data: {} },
      ]),
      transport.sendPrivateMessage(record.id, 'second'),
    ]);
    assert(first && typeof first === 'object' && 'message_id' in first);
    assert(second && typeof second === 'object' && 'message_id' in second);
    assert.equal(Number(first.message_id) + 1, Number(second.message_id));
    console.log('Concurrent sends received consecutive IDs', first.message_id, second.message_id);
  } finally {
    await adapter.stopAll();
  }
} finally {
  fs.rmSync(stateDir, { recursive: true, force: true, maxRetries: 4 });
}
