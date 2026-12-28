import test from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import * as tts from '../core/tts-short-phrase-cache.js';
import * as zip from '../core/extension-zip.js';
import * as meta from '../core/extension-modules.js';
import * as templates from '../core/extension-scaffold-templates.js';
function old<T>(name: string): Promise<T> {
  return import(pathToFileURL(resolve('compat/src', name + '.js')).href);
}
test('Extension scaffolds, classification, previews and ZIP payloads round-trip across versions', async () => {
  const v4 = await old<typeof zip>('extension-zip');
  const v4meta = await old<typeof meta>('extension-modules');
  const v4templates = await old<typeof templates>('extension-scaffold-templates');
  for (const key of [...Object.keys(meta.MODULE_ALIASES), 'ops', ' DAILY ', 'unknown', '']) {
    const modNorm = meta.normalizeExtensionModule(key);
    assert.deepEqual(modNorm, v4meta.normalizeExtensionModule(key));
    const options = {
      cleanName: '测试扩展',
      cleanId: 'demo',
      cleanDesc: '用途',
      cleanAuthor: 'user',
      modNorm,
    };
    const output = templates.buildExtensionScaffoldFiles(options);
    assert.deepEqual(output, v4templates.buildExtensionScaffoldFiles(options));
  }
  const files = new Map<string, Buffer>([
    ['manifest.json', Buffer.from('{}')],
    ['index.mjs', Buffer.from('/* long */'.repeat(100))],
    ['图/示例.png', Buffer.from([0, 1, 255])],
    ['empty', Buffer.alloc(0)],
  ]);
  assert.deepEqual(v4.readZipBuffer(zip.createZipBuffer(files)), files);
  assert.deepEqual(zip.readZipBuffer(v4.createZipBuffer(files)), files);
  const manifest = {
    id: 'demo',
    icon: '图/示例.png',
    screenshots: ['missing.png', './图/示例.png'],
    menuCommands: [null, { cmd: ' /查 ', scope: 'group' }],
    previewChat: [
      { role: 'user', text: 'hello' },
      { role: 'bot', image: '图/示例.png' },
    ],
  };
  const describe = (api: typeof meta) => {
    const warnings: string[] = [];
    return [
      api.registryMarketMetadata(manifest, { files, warnings, assetsBase: 'https://example.org/' }),
      warnings,
    ];
  };
  assert.deepEqual(describe(meta), describe(v4meta));
});
test('TTS short phrases preserve old normalization, key format, byte limits, LRU and TTL', async () => {
  const v4 = await old<typeof tts>('tts-short-phrase-cache');
  function exercise(api: typeof tts) {
    api.clearTtsShortPhraseCache();
    const keys = [' 你好   😀', '再见', '早安'].map((cleanText) =>
      api.buildShortPhraseTtsCacheKey({
        cleanText,
        engine: ' TTS ',
        voice: ' A ',
        rate: 0,
        pitch: 0,
        roleName: '助手',
      }),
    );
    const save = (i: number) =>
      api.storeShortPhraseTtsCache(keys[i]!, {
        buffer: Buffer.from([i, 2, 3]),
        ttlMs: 2000,
        maxBytes: 6,
        nowMs: 5,
      });
    const read = (i: number, nowMs = 10) => api.lookupShortPhraseTtsCache(keys[i]!, { nowMs });
    save(0);
    save(1);
    read(0)!.buffer.fill(255);
    save(2);
    const results = [keys, read(1), read(0), read(2, 2005), api.getTtsShortPhraseCacheStats()];
    api.clearTtsShortPhraseCache();
    return results;
  }
  assert.deepEqual(exercise(tts), exercise(v4));
});

test('Audio library discovery and preflight match without a live gateway or encoder', async (t) => {
  const { mkdtempSync, writeFileSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const lib = await import('../core/send-voice-lib.js');
  const prev = await old<typeof lib>('send-voice-lib');
  const dir = mkdtempSync(resolve(tmpdir(), 'audio-library-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = resolve(dir, '测试.silk');
  writeFileSync(file, Buffer.from([0, 1, 2]));
  assert.deepEqual(
    lib.resolveAudioSource('测试', { voiceDir: dir }),
    prev.resolveAudioSource('测试', { voiceDir: dir }),
  );
  assert.deepEqual(lib.listAudioFiles(dir), prev.listAudioFiles(dir));
  assert.deepEqual(await lib.inspectAudio(file), await prev.inspectAudio(file));
  assert.deepEqual(
    await lib.inspectAudio(file, { maxBytes: 2 }),
    await prev.inspectAudio(file, { maxBytes: 2 }),
  );
  assert.equal(lib.safeJoinLibrary(dir, '../outside.silk'), null);
  for (const loudness of ['quiet', 'loud', -20])
    assert.deepEqual(
      lib.resolveAudioProcessing({ normalize: true, loudness }),
      prev.resolveAudioProcessing({ normalize: true, loudness }),
    );
  const controller = new AbortController();
  controller.abort('cancelled');
  await assert.rejects(lib.inspectAudio(file, { signal: controller.signal }), {
    name: 'AbortError',
    code: 'AUTO_VOICE_ABORTED',
  });
});
