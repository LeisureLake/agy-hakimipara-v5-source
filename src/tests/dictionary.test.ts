import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
type Analyzer = typeof import('../core/idiom-analyzer.js');
const load = (dir: string): Promise<Analyzer> =>
  import(pathToFileURL(resolve(dir, 'src/idiom-analyzer.js')).href);

test('custom dictionary merge, replacement and history survive downgrade', async () => {
  const [old, next] = await Promise.all([load('compat'), load('.runtime')]);
  const dir = mkdtempSync(join(tmpdir(), 'dict-'));
  const filePath = join(dir, 'idiom-custom-dict.json');
  const rawData = {
    items: [
      { word: '画蛇添足', explanation: '自定义解释' },
      { word: '一心一意', pinyin: 'test', explanation: '演示' },
    ],
  };
  const previous = old.saveCustomIdiomDict({ filePath, rawData });
  assert.equal(previous.ok, true);
  assert.deepEqual(next.initCustomIdiomDict(filePath), old.getIdiomDictMeta());
  assert.deepEqual(next.lookupIdiomLocal('画蛇添足'), old.lookupIdiomLocal('画蛇添足'));
  assert.equal(next.lookupIdiomLocal('画蛇添足')?.explanation, '自定义解释');
  const updated = next.saveCustomIdiomDict({ filePath, rawData, mode: 'replace' });
  assert.equal(updated.ok, true);
  assert.deepEqual(old.initCustomIdiomDict(filePath), next.getIdiomDictMeta());
  assert.equal(old.lookupIdiomLocal('守株待兔'), null);
  const history = join(dir, 'idiom-history.json');
  old.createIdiomHistoryStore(history).addRecord({ word: '画蛇添足', preview: '旧版' });
  const current = next.createIdiomHistoryStore(history);
  current.addRecord({ word: '一心一意', preview: '新版' });
  assert.deepEqual(old.createIdiomHistoryStore(history).listRecords(), current.listRecords());
});
