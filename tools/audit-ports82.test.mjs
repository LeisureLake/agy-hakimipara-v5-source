import assert from 'node:assert/strict';
import test from 'node:test';
import { qqListGroups } from '../.runtime-ts/src/v5/onebot-conversation.js';
import { qqMemoryQuery } from '../.runtime-ts/src/v5/onebot-memory.js';
import { qqReminderList } from '../.runtime-ts/src/v5/onebot-schedule.js';
import { parseOneBotMessage } from '../.runtime-ts/src/v5/wechat-bridge.js';
import { mimeFromBuffer } from '../.runtime-ts/src/bridge/v5-media-formats.js';

test('group list refuses uncertain access before driver use and projects only permitted groups', async () => {
  let calls = 0;
  const ports = {
    serializeModelData: JSON.stringify,
    legacyReadToolAllowed() { throw Error('unavailable'); },
    getAccess: () => ({ allowGroups: [2] }),
    isAllowed: (allow, _deny, id) => allow.includes(id),
    async onebot() {
      calls++;
      return { data: [{ group_id: 1 }, { group_id: 2, group_name: '测试', ignored: 3 }] };
    },
  };
  assert.equal((await qqListGroups(ports)).isError, true);
  assert.equal(calls, 0);
  const result = await qqListGroups({ ...ports, legacyReadToolAllowed: () => true });
  assert.deepEqual(JSON.parse(result.content[0].text), [{ group_id: 2, group_name: '测试' }]);
  assert.equal(calls, 1);
});

test('memory query preserves special characters and reminders prefer bound session', async () => {
  const calls = [];
  const ports = {
    serializeModelData: JSON.stringify,
    resolveBoundKey: () => 'group:2',
    canonicalKey: () => 'group:1',
    agentApi: async path => { calls.push(new URL(path, 'http://localhost')); return []; },
  };
  const input = { key: 'group:1', category: '节日 & 约定+1' };
  for (const read of [qqMemoryQuery, qqReminderList]) {
    assert.equal((await read(input, ports)).content[0].text, '[]');
  }
  assert.deepEqual(Object.fromEntries(calls[0].searchParams), input);
  assert.equal(calls[0].pathname, '/api/socialV2/memory');
  assert.equal(calls[1].searchParams.get('key'), 'group:2');
  assert.equal(calls[1].pathname, '/api/socialV2/reminders');
});

test('bridge public entrypoints preserve text segments and infer PNG from bytes', () => {
  const text = '验收 🌙';
  assert.deepEqual(parseOneBotMessage([{ type: 'text', data: { text } }]), { text, images: [] });
  assert.equal(mimeFromBuffer(Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex')), 'image/png');
});
