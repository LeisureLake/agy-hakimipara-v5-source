import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as speech from '../.runtime-ts/src/tts-engine.js';
import { formatForwardResponse } from '../.runtime-ts/src/forward.js';
import { parseQqJsonCard } from '../.runtime-ts/src/qq-card-parser.js';
import { extractSafeSentencePrefix } from '../.runtime-ts/src/v5/fast-envelope.js';

async function original(name, oid) {
  const url = new URL('../compat/src/' + name + '.js', import.meta.url);
  const bytes = readFileSync(url);
  assert.equal(createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex'), oid);
  return import(url);
}

test('v4.9.10 forwarded attachments preserve missing, alternate and conflicting names', async () => {
  const old = await original('forward', '541aadbe0ef5aa0f66545e10abbeea38c5f9a539');
  for (const type of ['image', 'mface', 'face', 'video', 'record', 'file', 'unknown']) {
    for (const name of ['', 'clip.MOV', '音频.aac', 'x.bin', 'a.mp4.png']) {
      for (const data of [{}, { name }, { file: name, text: '文本' }, { file_id: '7', filename: name },
        { fileId: '4', src: 'u', file_name: name, face_id: 1 }, { id: '6', emojiId: '9', summary: name }]) {
        const rows = [{ content: [{ type, data }] }];
        assert.deepEqual(formatForwardResponse(rows), old.formatForwardResponse(rows));
      }
    }
  }
});

test('v4.9.10 card parser and sentence cuts at every partial token', async () => {
  const cards = await original('qq-card-parser', '70af1222542b63208115162db19ec893928ca5a2');
  const stream = await original('v2-hybrid-speedup', '1dcc9a03866df13ec3c499392fb50ab8f7ddb5a3');
  for (const data of ['{}', '[]', '{', 'null', '{"app":"com.tencent.multimsg","meta":{"detail":{"resid":"abcd"}}}',
    '{"prompt":"测试","meta":{"news":{"title":"示例","jumpUrl":"https://example.org"}}}']) {
    assert.deepEqual(parseQqJsonCard({ data }), cards.parseQqJsonCard({ data }));
  }
  for (const value of ['很长的前半段在这里，接着还有一些内容；然后再结束。最后还有一段文字。',
    '前面“不能，断句”然后（也，不能切）下一段，还有很多字&amp;测试。结束', '表情😺和 https://example.org/a，不能误切。']) {
    for (let i = 1; i <= value.length; i++) {
      for (const allowClauseSplit of [false, true]) {
        const options = { allowClauseSplit, minClauseChars: 6, minFirstChars: 5, minTrailingChars: 3 };
        const prefix = value.slice(0, i);
        assert.equal(extractSafeSentencePrefix(prefix, options), stream.extractSafeSentencePrefix(prefix, options));
      }
    }
  }
});

test('legacy edge configuration uses host voice, isolates replacements and respects strict mode', async t => {
  const cacheDir = mkdtempSync(join(tmpdir(), 'speech74-'));
  t.after(() => rmSync(cacheDir, { recursive: true, force: true }));
  const options = { cacheDir, config: { engine: 'edge', fallbackToSystem: false }, text: '你好' };
  const audio = Buffer.from('524946460400000057415645', 'hex');
  const detach = speech.attachEdgeSpeechProvider(async () => audio);
  t.after(detach);
  assert.equal(speech.edgeSpeechStatus(), 'host');
  assert.equal((await speech.synthesizeSpeech(options)).engineUsed, 'edge');
  const release = speech.attachEdgeSpeechProvider(async () => { throw Error('offline'); });
  t.after(release);
  detach();
  await assert.rejects(speech.synthesizeSpeech(options), /offline/);
  release();
  assert.notEqual(speech.edgeSpeechStatus(), 'host');
});
