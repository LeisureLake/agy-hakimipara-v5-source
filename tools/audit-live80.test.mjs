import test from 'node:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import assert from 'node:assert/strict';

test('live event display preserves ordered text, sticker and voice details without replaying tools', () => {
  const url = new URL('../.runtime-ts/public/views/live.js', import.meta.url);
  const context = { document: { getElementById: () => ({ addEventListener() {} }) } };
  runInNewContext(readFileSync(url, 'utf8'), context, { filename: url.href });
  const entries = (tool, args) => Array.from(context.extractLiveSpokenEntries(tool, args));
  assert.deepEqual(entries('qq_send_burst', {
    messages: JSON.stringify([' first ', { message: 'second' }, { content: 'last' }]),
    stickerId: 'smile',
  }), ['first', 'second', 'last', '🖼️ 附带表情：smile']);
  assert.deepEqual(entries('qq_reply', '{'), ['（发送文字回复）']);
  assert.deepEqual(entries('qq_speak', '{"text":" hello "}'), ['🔊 语音：hello']);
});
