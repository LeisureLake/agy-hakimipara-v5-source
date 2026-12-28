import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { tmpdir } from 'node:os';
import { collectWeiboStatusDescriptor } from '../core/v5/public-video.js';
import { speechCacheKey } from '../core/tts-engine.js';
import { normalizeTtsConfig } from '../core/v5/tts-config.js';
import { parseOneBotMessage, readPlainImage } from '../sidecars/wechat-bridge/v5-protocol.mjs';

const url = 'https://example.org/pub.mp4';
const media = (media_info: Record<string, unknown>) => ({ page_info: { media_info } });
for (const [name, fixture] of Object.entries({
  ordinary: media({ mp4_hd_url: url }),
  playback: media({ playback_list: [{ play_info: { url, mime: 'video/mp4' } }] }),
  hevc: media({ hevc_mp4_hd: url }),
  mixed: { mix_media_info: { items: [{ data: { media_info: { mp4_hd_url: url } } }] } },
  live: { pics: [{ videoSrc: url }] },
  indexed: { pic_infos: { first: { video: url } } },
})) {
  test('Weibo public video format ' + name, () => {
    for (const post of [fixture, { retweeted_status: fixture }]) {
      const result = collectWeiboStatusDescriptor(post);
      assert.ok(result && 'urls' in result);
      assert.deepEqual(result.urls, [url]);
    }
  });
}

test('Weibo ranks 720p ahead of 1080p, excludes restricted media, and retains mixed FIDs', () => {
  const post = media({ playback_list: [
    { url: url + '?high', quality_label: '1080p' },
    { url, quality_desc: '720p' },
    { url, quality_label: '480p' },
    { url: url + '?paid', is_pay: true },
  ] });
  const result = collectWeiboStatusDescriptor(post);
  assert.ok(result && 'urls' in result);
  assert.deepEqual(result.urls, [url, url + '?high']);
  assert.equal(collectWeiboStatusDescriptor(media({ is_drm: 1, mp4_hd_url: url })), null);
  assert.equal(collectWeiboStatusDescriptor({ ...post, is_pay: true }), null);
  const mixed = { mix_media_info: { items: [{ data: { object_id: '1034:123' } }] } };
  assert.deepEqual(collectWeiboStatusDescriptor(mixed), { fid: '1034:123' });
});

test('TTS cache keys use the active voice, model and rendering settings', () => {
  const key = (engine: string, fields: Record<string, unknown>) =>
    speechCacheKey(normalizeTtsConfig({ engine, ...fields }), '你好');
  for (const [engine, field] of Object.entries({
    openai: 'openaiVoice', doubao: 'doubaoVoice', gemini: 'geminiVoice', googlecloud: 'googlecloudVoice',
    breeze: 'breezeVoiceId', fish: 'fishVoiceId', dashscope: 'dashscopeVoice', gptsovits: 'gptsovitsRefAudio',
  })) {
    assert.notEqual(key(engine, { [field]: 'alloy' }), key(engine, { [field]: 'nova' }), engine);
  }
  assert.notEqual(key('openai', { openaiModel: 'tts-1' }), key('openai', { openaiModel: 'tts-1-hd' }));
  assert.equal(key('openai', { geminiModel: 'unrelated' }), key('openai', {}));
});

test('Client host diagnostics distinguish disconnected, rejected and explicitly configured transports', async t => {
  const file = new URL('../core/client-ls/model-catalog-and-bootstrap.js', import.meta.url);
  const runtime = pathToFileURL(resolve('.runtime/src/v5')).href;
  const source = readFileSync(file, 'utf8').replaceAll('../v5/', runtime + '/');
  const { getClientLsHostStatus, setClientLsHost }: typeof import('../core/client-ls/model-catalog-and-bootstrap.js') =
    await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
  t.after(() => setClientLsHost(null));
  setClientLsHost(null);
  assert.equal(getClientLsHostStatus().source, 'none');
  const fetchImpl = async () => { throw new Error('no network expected'); };
  assert.throws(() => setClientLsHost({ address: 'invalid', fetchImpl }));
  assert.equal(getClientLsHostStatus().source, 'invalid');
  setClientLsHost({ address: 'localhost:3182', fetchImpl });
  const status = getClientLsHostStatus();
  assert.equal(status.configured, true);
  assert.equal(status.source, 'injected');
  assert.deepEqual(Object.keys(status).sort(), ['configured', 'hint', 'source']);
  setClientLsHost(null);
});

test('WeChat normalizes granted export paths and reports refused attachments without a false send', t => {
  const dir = mkdtempSync(join(tmpdir(), 'chat-review-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const bytes = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
  const message = (file: string) => [{ type: 'image', data: { file } }];
  for (const name of ['a.png', 'b.tmp', 'c']) {
    const file = join(dir, name);
    writeFileSync(file, bytes);
    const parsed = parseOneBotMessage(message(file), join(dir, 'out'), ref => readPlainImage(dir, ref));
    assert.equal(parsed.images.length, 1);
    assert.deepEqual(readFileSync(parsed.images[0]!), bytes);
    assert.equal(parsed.images[0]!.endsWith('.png'), true);
  }
  const denied = message(join(dir, 'missing.png'));
  assert.throws(() => parseOneBotMessage(denied, dir, undefined, () => { throw Error('refused'); }), /refused/);
  assert.throws(() => parseOneBotMessage(denied, dir, ref => readPlainImage(dir, ref)), /未获授权/);
});
