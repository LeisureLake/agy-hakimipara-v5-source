import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
const commit = execFileSync('git', ['-C', '../agyhakimipara', 'rev-parse', 'v4.9.10^{commit}'], {
  encoding: 'utf8',
}).trim();
assert.equal(commit, '8b8878eab1ced5b8e4d557e9f41afa59c7604b84');

import type { IncomingMessage, ServerResponse } from 'node:http';
type Routes = typeof import('../src/core/routes/idiom-analyzer.js');
type Idioms = typeof import('../src/core/idiom-analyzer.js');
type Slang = typeof import('../src/core/slang-learner.js');
async function load(dir: string) {
  const get = (name: string) => import(pathToFileURL(path.join(dir, 'src', name + '.js')).href);
  const routes: Routes = await get('routes/idiom-analyzer');
  const idioms: Idioms = await get('idiom-analyzer');
  const slang: Slang = await get('slang-learner');
  const bank = await get('tabletop-builtin-bank');
  return { routes, idioms, slang, bank };
}
const root = fs.mkdtempSync(path.resolve('.runtime-ts/.dict-'));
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

  const old = await load(root);
  const current = await load(path.resolve('.runtime-ts'));
  assert.deepEqual({ ...current.bank }, { ...old.bank });
  for (const name of ['routes', 'idioms', 'slang'] as const)
    assert.deepEqual(Object.keys(current[name]).sort(), Object.keys(old[name]).sort());
  const baseline = await exercise(old, old);
  for (const [writer, reader] of [
    [old, current],
    [current, old],
    [current, current],
  ] as const)
    assert.deepEqual(await exercise(writer, reader), baseline);
  console.log(
    'Matched 50 soups, 120 pairs, slang scope, upload, cross-version dictionary reload, preview, records and reset',
  );
} finally {
  fs.rmSync(root, { recursive: true, force: true, maxRetries: 4 });
}
type Version = Awaited<ReturnType<typeof load>>;
async function exercise(writer: Version, reader: Version) {
  const dir = fs.mkdtempSync(path.join(root, 'state-'));
  const ctx = {
    ROOT: dir,
    STATE_DIR: dir,
    cfg: { socialV2: { idiomAnalyzer: { enableOnlineLookup: false } } },
    readConfigObject: () => ({}),
    atomicWriteJson: () => {},
  };
  function client(mod: Version) {
    const route = mod.routes.createIdiomAnalyzerRoutes(ctx);
    return async (endpoint: string, method = 'POST', body: Record<string, unknown> = {}) => {
      const replies: unknown[] = [];
      const url = new URL('/api/idiom-analyzer/' + endpoint, 'http://localhost');
      assert.equal(
        await route({ method, headers: {} } as IncomingMessage, {} as ServerResponse, url, {
          readBody: async () => body,
          sendJson: (json, status = 200) => replies.push([status, json]),
        }),
        true,
      );
      assert.equal(replies.length, 1);
      return replies[0];
    };
  }
  const put = client(writer);
  const bad = await put('dict/upload', 'POST', { data: '{' });
  const upload = await put('dict/upload', 'POST', {
    data: [{ word: '云窗试笔', explanation: '测试词条' }],
    fileName: 'custom.json',
  });
  const file = path.join(dir, 'idiom-custom-dict.json');
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  const call = client(reader);
  const entry = reader.idioms.lookupIdiomLocal('云窗试笔');
  assert.equal(entry?.explanation, '测试词条');
  const preview = await call('test', 'POST', { text: '云窗试笔' });
  const records = await call('records', 'GET');
  const clear = await call('records/clear');
  const reset = await call('dict/reset');
  assert.equal(fs.existsSync(file), false);
  assert.ok(!reader.idioms.lookupIdiomLocal('云窗试笔'));
  const slang = ['', 'group:1', 'group:2', 'private:3', '全局'].map((k) => [
    reader.slang.normalizeSlangScope(k),
    reader.slang.slangScopeVisible(k, 'group:1'),
    reader.slang.extractSlangQueryTerms('测试 ' + k),
  ]);
  return JSON.parse(
    JSON.stringify({ bad, upload, data, entry, preview, records, clear, reset, slang }, (key, value) =>
      ['updatedAt', 'customUpdatedAt'].includes(key) ? Boolean(value) : value,
    ),
  );
}
