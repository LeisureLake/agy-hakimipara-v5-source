import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
const commit = execFileSync('git', ['-C', '../agyhakimipara', 'rev-parse', 'v4.9.10^{commit}'], {
  encoding: 'utf8',
}).trim();
assert.equal(commit, '8b8878eab1ced5b8e4d557e9f41afa59c7604b84');

type Sticker = typeof import('../src/core/sticker-vector-index.js');
type Slang = typeof import('../src/core/slang-vector-index.js');
async function load(dir: string) {
  const get = (key: string) => import(pathToFileURL(path.join(dir, 'src', key + '-vector-index.js')).href);
  const sticker: Sticker = await get('sticker');
  const slang: Slang = await get('slang');
  return { ...sticker, ...slang };
}
type Version = Awaited<ReturnType<typeof load>>;
const root = fs.mkdtempSync(path.resolve('.runtime-ts/.vectors-'));
try {
  const archive = path.join(root, 'reference.tar');
  execFileSync('git', [
    '-C',
    '../agyhakimipara',
    'archive',
    '--format=tar',
    '--output=' + archive,
    commit,
    'src',
    'hooks',
    'public/views',
    'cat-workspace/.agents/plugins/qq-cat-runtime',
    'package.json',
  ]);
  execFileSync('tar', ['-xf', archive, '-C', root]);

  const old = await load(root),
    current = await load(path.resolve('.runtime-ts'));
  for (const kind of ['sticker', 'slang'] as const) {
    const baseline = await exercise(kind, old, old);
    for (const [writer, reader] of [
      [old, current],
      [current, old],
      [current, current],
    ] as const)
      assert.deepEqual(await exercise(kind, writer, reader), baseline);
    console.log(
      kind,
      'matched cross-version files, incremental writes, request coalescing, sync cache, model changes and legacy formats',
    );
  }
} finally {
  fs.rmSync(root, { recursive: true, force: true, maxRetries: 4 });
}

async function exercise(kind: 'sticker' | 'slang', writer: Version, reader: Version) {
  const indexFile = path.join(fs.mkdtempSync(path.join(root, 'state-')), 'index.json');
  const calls: string[] = [];
  let model = 'test';
  const options = {
    indexFile,
    getCfg: () => ({ semanticAux: { embeddingEnabled: true, embeddingModel: model } }),
    semanticAux: {
      async embedText(text: string) {
        calls.push(text);
        if (text === 'broken') throw Error('expected');
        return text === 'other' ? [0, 1] : [1, 0];
      },
    },
  };
  const entries = ['first', 'other', 'broken', 'disabled'].map((value, i) => ({
    id: String(i + 1),
    content: value,
    desc: value,
    disabled: i === 3,
    status: i === 3 ? 'pending' : 'confirmed',
  }));
  function open(version: Version) {
    if (kind === 'sticker') {
      const m = version.createStickerVectorIndex(options);
      return {
        sync: m.syncMissingStickerEmbeddings,
        query: m.queryStickerVectorScores,
        get: m.getStickerVectorScoresSync,
        clear: m.clearCache,
      };
    }
    const m = version.createSlangVectorIndex(options);
    return {
      sync: m.syncMissingSlangEmbeddings,
      query: m.querySlangVectorScores,
      get: m.getSlangVectorScoresSync,
      clear: m.clearCache,
    };
  }
  const written = await open(writer).sync(entries);
  assert.equal(written.embedded, 2);
  const snapshot = () => ({ ...JSON.parse(fs.readFileSync(indexFile, 'utf8')), updatedAt: 0 });
  const initial = snapshot();
  const api = open(reader);
  const repeat = await api.sync(entries);
  assert.equal(repeat.embedded, 0);
  const count = calls.length;
  assert.equal(api.get('look'), null);
  const scores = await Promise.all([api.query('look'), api.query('LOOK')]);
  assert.equal(calls.length, count + 1);
  assert.deepEqual(api.get('Look'), new Map([['1', 1]]));
  model = 'next';
  assert.equal(await api.query('look'), null);
  const upgraded = await api.sync(entries, { maxPerRun: 1 });
  const after = snapshot();
  const legacy = [];
  for (const raw of [
    { items: [{ id: 'one', embedding: [1, 0] }] },
    { vectors: { two: [1, 0] } },
    { items: { three: [1, 0], wrong: [1] } },
  ]) {
    fs.writeFileSync(indexFile, JSON.stringify(raw));
    api.clear();
    legacy.push(await api.query('look'));
  }
  return { written, initial, repeat, scores, upgraded, after, legacy, calls };
}
