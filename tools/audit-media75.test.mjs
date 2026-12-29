import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as speech from '../.runtime-ts/src/tts-engine.js';
import * as media from '../.runtime-ts/src/media-normalize.js';
import * as decoder from '../.runtime-ts/src/image-dhash-decoder.js';

async function original(name, blob) {
  const url = new URL('../compat/src/' + name + '.js', import.meta.url);
  const bytes = readFileSync(url);
  assert.equal(createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex'), blob);
  return import(url);
}
const oldMedia = await original('media-normalize', '92340a49104074b3a59c9fe1b8e1d2e07352f5af');
const oldDecoder = await original('image-dhash-decoder', '9e9f5656570e1c4ed6c8afb5236eae86b346c96b');

function cache(t) {
  const dir = mkdtempSync(join(tmpdir(), 'speech-75-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('changing a speech service invalidates cached voices but unrelated services do not', () => {
  const fields = ['openaiBaseUrl', 'geminiBaseUrl', 'googlecloudBaseUrl', 'breezeBaseUrl', 'dashscopeBaseUrl', 'gptsovitsUrl'];
  for (const field of fields) {
    const engine = field.replace(/(?:Base)?Url$/, '');
    const key = config => speech.speechCacheKey(speech.normalizeTtsConfig({ engine, ...config }), '早上好');
    const first = { [field]: 'https://one.invalid/tts' };
    assert.notEqual(key(first), key({ [field]: 'https://two.invalid/tts' }), field);
    assert.equal(key(first), key({ ...first, [fields.find(other => other !== field)]: 'https://other.invalid' }));
  }
});

test('identical prompts on two OpenAI-compatible services keep distinct in-flight and cached audio', async t => {
  const calls = [];
  const cacheDir = cache(t);
  const run = host => speech.synthesizeSpeech({
    cacheDir,
    text: '午安',
    config: { engine: 'openai', openaiBaseUrl: 'https://' + host + '.invalid' },
    fetchImpl: async url => {
      calls.push(url);
      const audio = Buffer.alloc(512, host.charCodeAt(0));
      audio.write('RIFF');
      audio.write('WAVE', 8);
      return new Response(audio, { headers: { 'content-type': 'audio/wav' } });
    },
  });
  const pair = await Promise.all(['a', 'b'].map(run));
  for (const [i, host] of ['a', 'b'].entries()) {
    const hit = await run(host);
    assert.equal(hit.cached, true);
    assert.equal(readFileSync(hit.filePath)[16], host.charCodeAt(0));
    assert.deepEqual(readFileSync(hit.filePath), readFileSync(pair[i].filePath));
  }
  assert.equal(calls.length, 2);
});

test('legacy timeoutMs cancels even a speech provider that does not finish', async () => {
  let received;
  const edgeProvider = async ({ signal }) => {
    received = signal;
    await new Promise(resolve => setTimeout(resolve, 80));
    return Buffer.alloc(12);
  };
  await assert.rejects(speech.synthesizeEdgeTts('测试', { timeoutMs: 10, edgeProvider }), { name: 'TimeoutError' });
  assert.equal(received.aborted, true);
});

test('legacy strict role never uses the local fallback and a cancelled request never starts speech', async t => {
  const cacheDir = cache(t);
  let calls = 0;
  const opts = {
    cacheDir, text: '不要回退', roleName: 'One',
    config: { engine: 'edge', strictRoleVoice: true, roleVoices: { One: { voice: 'zh-CN-XiaoyiNeural' } } },
    edgeProvider: async () => { calls++; throw Error('offline'); },
  };
  await assert.rejects(speech.synthesizeSpeech(opts), /offline/);
  await assert.rejects(speech.synthesizeSpeech({ ...opts, signal: AbortSignal.abort() }), { name: 'AbortError' });
  assert.equal(calls, 1);
  assert.deepEqual(readdirSync(cacheDir), []);
});

// Optional local Windows integration check. No audio playback or client connection.
if (process.platform === 'win32' && process.env.HAKIMI_TEST_SYSTEM_SPEECH === '1') {
  test('Windows system fallback preserves rate, marks actual engine and isolates a returning host', async t => {
    const cacheDir = cache(t);
    assert.equal(speech.edgeSpeechStatus(), 'unconfigured');
    const say = rate => speech.synthesizeSpeech({ cacheDir, text: '你好，语音测试。', config: { rate, pitch: '+3Hz' } });
    const slow = await say('-40%');
    const fast = await say('+40%');
    const hit = await say('+40%');
    assert.equal(slow.engineUsed, 'system');
    assert.equal(readFileSync(slow.filePath).toString('ascii', 0, 4), 'RIFF');
    assert.ok(slow.bytes > fast.bytes);
    assert.equal(hit.cached, true);
    assert.equal(hit.engineUsed, 'system');
    const release = speech.attachEdgeSpeechProvider(async () => Buffer.from('524946460400000057415645', 'hex'));
    t.after(release);
    assert.equal((await say('+40%')).engineUsed, 'edge');
  });
}

function bitmap(bits, height) {
  const stride = (11 * (bits / 8) + 3) & ~3;
  const buffer = Buffer.alloc(54 + stride * Math.abs(height));
  buffer.write('BM');
  buffer.writeUInt32LE(buffer.length, 2);
  buffer.writeUInt32LE(54, 10);
  buffer.writeUInt32LE(40, 14);
  buffer.writeInt32LE(11, 18);
  buffer.writeInt32LE(height, 22);
  buffer.writeUInt16LE(1, 26);
  buffer.writeUInt16LE(bits, 28);
  for (let p = 54; p < buffer.length; p++) buffer[p] = (p * 47) & 255;
  return buffer;
}

const gifFrame = '21f904010a0000002c0000000001000100000202440100';
const gif = Buffer.from('47494638396101000100800000000000ffffff' + gifFrame.repeat(2) + '3b', 'hex');
const webp = Buffer.from('UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA', 'base64');
const assets = new URL('../resources/assets/', import.meta.url);
const stickers = new URL('stickers/hakimi/', assets);
const samples = [
  readFileSync(new URL('author-avatar.jpg', assets)),
  ...readdirSync(stickers).filter(f => f.endsWith('.png')).sort().slice(0, 3).map(f => readFileSync(new URL(f, stickers))),
  gif, webp, bitmap(24, 9), bitmap(32, -9),
];

test('Git 4.9.10 image sniffing, animation and crop policy agree at every header cut', () => {
  assert.deepEqual(samples.slice(0, 6).map(buf => media.sniffImage(buf)?.format), ['jpeg', 'png', 'png', 'png', 'gif', 'webp']);
  assert.equal(media.sniffImage(gif).frames, 2);
  for (const sample of samples) {
    const info = media.sniffImage(sample);
    for (let i = 0; i <= Math.min(sample.length, 96); i++) {
      const buf = sample.subarray(0, i);
      assert.deepEqual(media.sniffImage(buf), oldMedia.sniffImage(buf));
      assert.equal(media.describeImage(buf), oldMedia.describeImage(buf));
    }
    if (!info) continue;
    assert.deepEqual(info, oldMedia.sniffImage(sample));
    assert.deepEqual(media.planAnimation(info), oldMedia.planAnimation(info));
    for (const size of [0, 1024, 3 * 1024 ** 2, 3 * 1024 ** 2 + 1, sample.length])
      assert.deepEqual(media.planNormalization(info, size), oldMedia.planNormalization(info, size));
  }
  for (const w of [1, 80, 1024, 4096]) for (const h of [1, 256, 1280, 4096, 18000])
    assert.deepEqual(media.computeLongImageSlicePlan(w, h), oldMedia.computeLongImageSlicePlan(w, h));
});

test('Git 4.9.10 dHash grayscale, GIF frames and PNG crops agree for complete and truncated data', () => {
  for (const sample of samples) {
    for (const size of [0, 12, 24, sample.length >> 1, sample.length - 1, sample.length]) {
      const buf = sample.subarray(0, size);
      assert.deepEqual(decoder.tryDecodePureJsTo9x8Gray(buf), oldDecoder.tryDecodePureJsTo9x8Gray(buf));
    }
  }
  for (const sample of [samples[0], samples[1], bitmap(24, 9), bitmap(32, -9)])
    assert.equal(decoder.tryDecodePureJsTo9x8Gray(sample)?.length, 72);
  assert.deepEqual(media.decodeGifFirstFrameToPng(gif), oldMedia.decodeGifFirstFrameToPng(gif));
  for (const cropRect of [null, { x: 2, y: 2, width: 24, height: 24 }]) {
    const options = { cropRect, maxLongEdge: 32 };
    assert.deepEqual(media.shrinkPngInPureNode(samples[1], options), oldMedia.shrinkPngInPureNode(samples[1], options));
  }
});

test('v4.9.10 speech profiles preserve defaults, prior settings and role decisions across every engine', async () => {
  const old = await original('tts-engine', '141473bcc80b5490aa1b72d325aec67cd2659187');
  assert.deepEqual(speech.TTS_ENGINES, old.TTS_ENGINES);
  const previous = { rate: '+17%', pitch: '-5Hz', maxTextChars: 237 };
  for (const engine of old.TTS_ENGINES) {
    for (const strictRoleVoice of [false, true]) {
      for (const fallbackToSystem of [false, true]) {
        for (const voice of ['', 'zh-CN-XiaoyiNeural', 'zh-CN-XiaoxiaoNeural']) {
          const raw = { engine, strictRoleVoice, fallbackToSystem, voice,
            roleVoices: { '测试': { engine: 'edge', voice: 'zh-CN-XiaoxiaoNeural' } } };
          const cfg = speech.normalizeTtsConfig(raw, previous);
          assert.deepEqual(cfg, old.normalizeTtsConfig(raw, previous));
          assert.deepEqual(old.normalizeTtsConfig(cfg), speech.normalizeTtsConfig(cfg));
          for (const role of ['', '测试', '不存在']) {
            assert.deepEqual(speech.resolveRoleTtsConfig(cfg, role), old.resolveRoleTtsConfig(cfg, role));
          }
        }
      }
    }
  }
});

test('v4.9.10 → standalone → v4.9.10 preserves persisted provider, fallback and role choices', async t => {
  const oldStore = await original('config-snapshots', '608e3aa0629249f028ee22915a771b73548d1fd0');
  const oldSpeech = await original('tts-engine', '141473bcc80b5490aa1b72d325aec67cd2659187');
  const current = await import('../.runtime-ts/src/config-snapshots.js');
  const [first, second, third] = [cache(t), cache(t), cache(t)];
  const source = oldStore.createConfigSnapshotManager({ dataDir: first });
  const target = current.createConfigSnapshotManager({ dataDir: second });
  const rollback = oldStore.createConfigSnapshotManager({ dataDir: third });
  const read = dir => JSON.parse(readFileSync(join(dir, 'config.json'), 'utf8')).socialV2.voice.tts;
  for (const engine of oldSpeech.TTS_ENGINES) {
    for (const strictRoleVoice of [true, false]) {
      const tts = { engine, enabled: true, rate: '+17%', pitch: '-5Hz', strictRoleVoice,
        fallbackToSystem: !strictRoleVoice, autoVoiceTimeoutMs: 13456,
        roleVoices: { '角色A': { engine: 'edge', voice: 'zh-CN-XiaoxiaoNeural' },
          '测试 B': { engine: 'system' } } };
      writeFileSync(join(first, 'config.json'), JSON.stringify({ socialV2: { voice: { tts } } }));
      assert.equal(target.importMigrationBundle(source.exportMigrationBundle()).appliedConfig, true);
      assert.deepEqual(read(second), tts);
      assert.equal(rollback.importMigrationBundle(target.exportMigrationBundle()).appliedConfig, true);
      assert.deepEqual(read(third), tts);
      for (const role of ['角色A', '测试 B', '']) {
        const expected = oldSpeech.resolveRoleTtsConfig(read(first), role);
        assert.deepEqual(speech.resolveRoleTtsConfig(read(second), role), expected);
        assert.deepEqual(oldSpeech.resolveRoleTtsConfig(read(third), role), expected);
      }
    }
  }
});
