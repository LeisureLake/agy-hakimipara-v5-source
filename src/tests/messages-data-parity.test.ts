import test from 'node:test';
import assert from 'node:assert/strict';
import { resolve, join } from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import * as faces from '../core/qq-faces.js';
import * as model from '../core/qq-model-view.js';
import * as tasks from '../core/slow-worker-pool.js';
import * as history from '../core/qzone-browse-history.js';
const docs: typeof import('../core/trpg-helpdoc.js') = await import(
  pathToFileURL(resolve('.runtime/src/trpg-helpdoc.js')).href
);
import * as bank from '../core/tabletop-builtin-bank.js';
const quota: typeof import('../core/quota-sense-sync.js') = await import(
  pathToFileURL(resolve('.runtime/src/quota-sense-sync.js')).href
);
const legacy = <T,>(name: string): Promise<T> =>
  import(pathToFileURL(resolve('compat/src', name + '.js')).href);
function temp(t: test.TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'v5-parity-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}
test('QQ face IDs, aliases and fallback segments match all 4.9.10 entries', async () => {
  const old = await legacy<typeof faces>('qq-faces');
  assert.deepEqual(faces.QQ_FACES, old.QQ_FACES);
  for (const f of old.QQ_FACES) {
    for (const token of [f.id, f.name, ...f.aliases]) {
      const msg = '开头[表情:' + token + '][face：' + f.id + '][' + f.name + ']结尾[表情:99999]';
      for (const opts of [
        { maxPerBubble: 1 },
        { allowBareName: false },
        { mode: 'downgrade' as const, nonQqFallback: 'strip' as const },
      ]) {
        assert.deepEqual(faces.parseQqFaceSegments(msg, opts), old.parseQqFaceSegments(msg, opts));
      }
    }
  }
});
test('QQ folded text and forwarded media keep the original model-facing JSON', async () => {
  const old = await legacy<typeof model>('qq-model-view');
  const msg = {
    sender: '张三',
    text: '消息',
    plain: '消息',
    fullText: '😀'.repeat(400),
    media: [{ file: 'f', url: 'url' }],
    time: 12345,
  };
  const data = {
    messages: [msg, { ...msg, atSelf: true }, { ...msg, seq: 1 }],
    newMessages: [{ ...msg, messageSeq: 2 }],
  };
  for (const isOwnerPrivate of [false, true]) {
    const opts = { isOwnerPrivate, longMessageFold: { enabled: true, previewChars: 49 }, now: 600000 };
    assert.equal(model.serializeModelData(data, opts), old.serializeModelData(data, opts));
  }
});
test('Threaded JSON, bot context filtering and duplicate decisions match 4.9.10', async () => {
  const old = await legacy<typeof tasks>('slow-worker-pool');
  async function exercise(api: typeof tasks) {
    const pool = api.createSlowWorkerPool();
    try {
      const events = [
        { isSelf: true, text: '我猜你会来' },
        { isSelf: true, text: '来吗？' },
        { isSelf: false, plain: '好的' },
      ];
      const facts = [1, 2, 3].map((id) => ({ id, owner_uid: id === 3 ? 2 : 1, content: '今天走路上班' }));
      return await Promise.all([
        pool.stringifyJsonOffThread(events),
        pool.sanitizeEventsOffThread(events),
        pool.clusterDuplicateFactsOffThread(facts),
      ]);
    } finally {
      pool.close();
    }
  }
  assert.deepEqual(await exercise(tasks), await exercise(old));
});
test('Space history is bidirectional, masks private values and rejects stale writes after clear', async (t) => {
  const old = await legacy<typeof history>('qzone-browse-history');
  const stateDir = temp(t),
    options = { stateDir, getSecrets: () => ['mock-only-value'] };
  const make = (api: typeof history) => api.createQzoneBrowseHistory(options);
  const record = {
    ts: 12123,
    summary: { inspected: 1 },
    items: [{ content: 'mock-only-value', llm: { rawOutput: '测试', decision: 'like' } }],
  };
  const a = make(old);
  const id = a.append(record)!;
  const b = make(history);
  assert.deepEqual(b.detail(id), a.detail(id));
  assert.deepEqual(b.list({ summaryOnly: true }), a.list({ summaryOnly: true }));
  const second = b.append(record)!;
  assert.deepEqual(make(old).detail(second), b.detail(second));
  assert.ok(
    !readFileSync(join(stateDir, 'qzone-browse-history.json'), 'utf8').includes('mock-only-value'),
  );
  const gen = b.generation;
  b.clear();
  assert.equal(b.append(record, gen), null);
  assert.equal(make(old).list().total, 0);
});
test('Tabletop IDs stay stable and JSON/YAML dictionaries work after upgrade and rollback', async (t) => {
  const oldBank = await legacy<typeof bank>('tabletop-builtin-bank');
  assert.deepEqual(bank.BUILTIN_UNDERCOVER_PAIRS, oldBank.BUILTIN_UNDERCOVER_PAIRS);
  assert.deepEqual(bank.BUILTIN_TURTLE_SOUPS, oldBank.BUILTIN_TURTLE_SOUPS);
  const old = await legacy<typeof docs>('trpg-helpdoc');
  assert.deepEqual(docs.BUILTIN_TRPG_HELPDOCS, old.BUILTIN_TRPG_HELPDOCS);
  const dir = temp(t);
  const a = old.createTrpgHelpDocManager(dir);
  a.savePackFile({ fileName: 'custom.yaml', content: '开锁: 检定说明\n' });
  const b = docs.createTrpgHelpDocManager(dir);
  assert.deepEqual(b.search('开锁'), a.search('开锁'));
  b.savePackFile({
    fileName: 'file.json',
    content: { entries: [{ title: '开锁', aliases: ['门锁'], content: '检查门锁' }] },
  });
  a.reload();
  assert.deepEqual(a.listPacks(), b.listPacks());
  for (const q of ['门锁', '开锁', 'coc7:理智', '--group=dnd5e 力量', '不存在']) {
    assert.deepEqual(b.search(q), a.search(q));
  }
});
test('Quota snapshots preserve both paths, reset timestamps and the old cache', async (t) => {
  const old = await legacy<typeof quota>('quota-sense-sync');
  const options = {
    stateDir: temp(t),
    endpoint: { address: 'mock' },
    nowFn: () => 1000000,
    callClientLsRpc: async () => ({
      groups: [
        {
          buckets: [
            { bucketId: 'gemini-5h', remaining_fraction: 0.012, reset_time: '2026-07-01T00:30:00Z' },
            { id: 'gemini-weekly', remainingFraction: 0.000001 },
          ],
        },
      ],
    }),
  };
  const before = await old.syncQuotaSenseSnapshots(options);
  assert.ok(before.ok);
  assert.equal(before.paths.length, 2);
  const after = await quota.syncQuotaSenseSnapshots(options);
  assert.ok(after.ok && after.cached);
  assert.deepEqual(after.snapshot, before.snapshot);
  assert.deepEqual(await quota.syncQuotaSenseSnapshots({ ...options, force: true }), before);
  assert.deepEqual(await old.syncQuotaSenseSnapshots(options), after);
});

test('JSON and XML cards, nested forwards, CQ parameters and UTF-16 previews match older messages', async () => {
  const cards = await import('../core/qq-card-parser.js');
  const forward = await import('../core/forward.js');
  const old = await legacy<typeof cards>('qq-card-parser');
  const previous = await legacy<typeof forward>('forward');
  const json = JSON.stringify({
    app: 'com.tencent.multimsg',
    view: 'contact',
    prompt: '[聊天记录]会话',
    meta: { detail: { resid: 'abc_123', source: '旧消息', news: [{ text: '内容' }] } },
  });
  const xml = '<msg action="viewMultiMsg" serviceID="35" m_resid="xyz_789"><title>老记录</title></msg>';
  for (const value of [
    null,
    '',
    json,
    { content: json },
    { json: '{' },
    { data: JSON.stringify({ meta: { news: { title: '测试', jumpUrl: 'https://example.org/abc' } } }) },
  ])
    assert.deepEqual(cards.parseQqJsonCard(value), old.parseQqJsonCard(value));
  for (const value of [xml, { xml }, '<msg/>', ''])
    assert.deepEqual(cards.parseQqXmlCard(value), old.parseQqXmlCard(value));
  const segments = [
    { type: 'json', data: { data: json } },
    { type: 'xml', data: { data: xml } },
    { type: 'image', data: { file: 'a.png' } },
    { type: 'forward', data: { id: 'abc_123' } },
  ];
  const data = {
    messages: [
      { data: { uin: 12345, content: segments } },
      { message: '😀[CQ:image,file=a&amp;b]附图' },
      { message: { type: 'text', data: { text: '你好' } } },
    ],
  };
  assert.deepEqual(forward.extractForwardIds(segments), previous.extractForwardIds(segments));
  for (const maxCharsPerMessage of [1, 2, 8, 256])
    assert.deepEqual(
      forward.formatForwardResponse(data, { maxCharsPerMessage }),
      previous.formatForwardResponse(data, { maxCharsPerMessage }),
    );
});

test('Slang and sticker embedding files retain hashes and vectors after both versions update them', async (t) => {
  const slang = await import('../core/slang-vector-index.js');
  const stickers = await import('../core/sticker-vector-index.js');
  const old = await legacy<typeof slang>('slang-vector-index');
  const prior = await legacy<typeof stickers>('sticker-vector-index');
  const options = {
    stateDir: temp(t),
    getCfg: () => ({ semanticAux: { embeddingEnabled: true, embeddingBackend: 'local-hash' } }),
    semanticAux: {
      async embedText(text: string) {
        return { vector: [text.length, 1, 2] };
      },
    },
  };
  const a = old.createSlangVectorIndex(options),
    b = slang.createSlangVectorIndex(options);
  const entries = [
    { id: '1', content: '好', meaning: '赞同', status: 'confirmed' },
    { id: '2', content: '跳过', status: 'pending' },
  ];
  assert.equal((await a.syncMissingSlangEmbeddings(entries)).embedded, 1);
  assert.equal((await b.syncMissingSlangEmbeddings(entries)).skipped, 1);
  assert.deepEqual(await b.querySlangVectorScores('赞同'), await a.querySlangVectorScores('赞同'));
  await b.syncMissingSlangEmbeddings([{ id: '3', content: '晚上好', status: 'confirmed' }]);
  assert.deepEqual(
    await old.createSlangVectorIndex(options).querySlangVectorScores('好'),
    await b.querySlangVectorScores('好'),
  );
  const c = stickers.createStickerVectorIndex(options),
    d = prior.createStickerVectorIndex(options);
  const row = { id: 's', tags: ['笑脸', '好'], desc: '表情包' };
  assert.equal((await c.syncMissingStickerEmbeddings([row])).embedded, 1);
  assert.equal((await d.syncMissingStickerEmbeddings([row])).skipped, 1);
  await d.syncMissingStickerEmbeddings([{ ...row, id: 't', localNote: '副本' }]);
  assert.deepEqual(
    await stickers.createStickerVectorIndex(options).queryStickerVectorScores('笑脸'),
    await d.queryStickerVectorScores('笑脸'),
  );
});
test('Media disk cache is reusable in either direction and concurrent requests share a result', async (t) => {
  const next = await import('../core/media/compact-preview-and-budget.js');
  const old = await legacy<typeof next>('media/compact-preview-and-budget');
  const opts = { stateDir: temp(t) };
  const a = old.createMediaAnalysisCache(opts),
    b = next.createMediaAnalysisCache(opts);
  const params = {
    kind: 'video',
    scope: 'qq:group:33',
    sourceDigest: 'mock',
    clipSpec: '2s',
    modelVersion: 'v',
  };
  const key = a.buildKey(params);
  assert.equal(key, b.buildKey(params));
  a.set(key, { ok: true, description: '视频' });
  assert.deepEqual(b.get(key), a.get(key));
  let calls = 0;
  const fetch = async () => ({ ok: true, result: ++calls });
  const fresh = { ...params, scope: 'qq:group:44' };
  await Promise.all([b.getOrCompute(fresh, fetch), b.getOrCompute(fresh, fetch)]);
  assert.equal(calls, 1);
  assert.deepEqual(a.get(a.buildKey(fresh)), b.get(b.buildKey(fresh)));
});

test('Slang packs keep import formats, duplicate policies and bidirectional SQLite wiki search', async (t) => {
  const slang = await import('../core/slang-packs.js');
  const wiki = await import('../core/meme-wiki-store.js');
  const old = await legacy<typeof slang>('slang-packs');
  const prior = await legacy<typeof wiki>('meme-wiki-store');
  assert.deepEqual(slang.BUILTIN_SLANG_PACKS, old.BUILTIN_SLANG_PACKS);
  for (const payload of [
    '词条,含义\n测试词,"甲,乙"',
    '测试词：示例释义',
    '词条\t含义\n测试\t例子',
    { 示例词: '词典含义' },
    [{ word: '示例词', meaning: '举例' }],
  ]) {
    const parsed = slang.parseImportedSlangPayload(payload);
    assert.deepEqual(parsed, old.parseImportedSlangPayload(payload));
    const entries: Parameters<typeof slang.mergeImportedSlangEntries>[0] = [];
    const first = old.mergeImportedSlangEntries(entries, parsed.items);
    const before = structuredClone(entries);
    assert.equal(slang.mergeImportedSlangEntries(entries, parsed.items).skippedDuplicate, first.added);
    assert.deepEqual(entries, before);
  }
  const stateDir = temp(t);
  const a = prior.createMemeWikiStore({ stateDir });
  a.importMemeWikiBatch({ 测试词: '第一版内容' });
  const result = a.lookupMemeWiki('测试词');
  a.close();
  const b = wiki.createMemeWikiStore({ stateDir });
  assert.deepEqual(b.lookupMemeWiki('测试词'), result);
  b.importMemeWikiBatch({ 测试词: '第二版内容' });
  const after = b.lookupMemeWiki('测试词');
  b.close();
  assert.equal(after[0]?.meaning, '第二版内容');
  const c = prior.createMemeWikiStore({ stateDir });
  assert.deepEqual(c.lookupMemeWiki('测试词'), after);
  c.close();
});
test('Kaomoji categories, probability gates and fallback message cleanup stay consistent', async () => {
  const kaomoji = await import('../core/kaomoji-lib.js');
  const old = await legacy<typeof kaomoji>('kaomoji-lib');
  assert.deepEqual(kaomoji.KAOMOJI_BANK, old.KAOMOJI_BANK);
  assert.deepEqual(kaomoji.KAOMOJI_SYNONYMS, old.KAOMOJI_SYNONYMS);
  for (const key of [
    ...Object.keys(old.KAOMOJI_BANK),
    ...Object.keys(old.KAOMOJI_SYNONYMS),
    'happy',
    '未知',
  ]) {
    const opts = { randFn: () => 0.45 };
    assert.equal(kaomoji.pickKaomojiSample(key, opts), old.pickKaomojiSample(key, opts));
  }
  for (const sendProbability of [0, 0.1, 0.5, 1]) {
    const cfg = { enabled: true, sendProbability };
    const sample = (api: typeof kaomoji) => {
      const state = {};
      return [0.2, 0.8].map((v) => api.evaluateKaomojiTurnGate(state, cfg, { randFn: () => v }));
    };
    assert.deepEqual(sample(kaomoji), sample(old));
  }
});
test('Speech truncation, cache identity and partial delivery reporting preserve legacy behavior', async () => {
  const voice = await import('../core/voice/tts-pool-and-safety.js');
  const old = await legacy<typeof voice>('voice/tts-pool-and-safety');
  for (const text of ['你好😀。测试', '看这里！'.repeat(100), '[CQ:at,qq=12345] hello']) {
    assert.deepEqual(voice.cleanAndBoundTtsText(text), old.cleanAndBoundTtsText(text));
    assert.equal(voice.buildIsolatedTtsCacheKey({ text }), old.buildIsolatedTtsCacheKey({ text }));
  }
  const events = [
    { type: 'turn_end', hasReply: true },
    { type: 'message_sent', count: 2 },
    { type: 'send_failed' },
  ];
  for (let n = 0; n <= events.length; n++)
    assert.deepEqual(
      voice.reduceTurnDeliveryState(events.slice(0, n)),
      old.reduceTurnDeliveryState(events.slice(0, n)),
    );
});
