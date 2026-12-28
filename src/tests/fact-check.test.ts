import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import * as fc from '../core/fact-check.js';
const old: typeof fc = await import(pathToFileURL(resolve('compat/src/fact-check.js')).href);
test('fact check record replacement, expiry and clearing retain v4 behavior', () => {
  const root = mkdtempSync(join(tmpdir(), 'fact-check-'));
  const a = old.createFactCheckStore(root);
  const fingerprint = old.computeClaimFingerprint('临时测试消息用于兼容性测试');
  const row = a.saveRecord({ fingerprint, reply: '测试内容' });
  assert.ok(row && fingerprint);
  const b = fc.createFactCheckStore(root);
  assert.deepEqual(b.lookupCache(fingerprint), row);
  assert.equal(b.lookupCache(fingerprint, 1, row.ts + 3600001), null);
  const updated = b.saveRecord({ fingerprint, reply: '新回复' });
  const after = old.createFactCheckStore(root);
  assert.deepEqual(after.listRecords(), [updated]);
  b.clearRecords();
  assert.deepEqual(old.createFactCheckStore(root).listRecords(), []);
});
test('manual trigger, group scope and media matching are stable', () => {
  const config = fc.normalizeFactCheckConfig({
    enabled: true,
    allowGroups: ['qq:group:12345'],
    autoSniff: true,
  });
  for (const sessionKey of ['qq:group:12345', 'qq:group:12346', 'qq:private:12345']) {
    for (const plainContent of ['真的假的', '求真 测试文字', '普通聊天']) {
      const args = {
        config,
        sessionKey,
        plainContent,
        now: 1e9,
        hasMedia: true,
        mediaKeys: ['image-123456789'],
      };
      assert.deepEqual(fc.detectFactCheckTrigger(args), old.detectFactCheckTrigger(args));
    }
  }
});
test('all packaged idiom entries match after lazy loading', async () => {
  const load = (dir: string) => import(pathToFileURL(resolve(dir, 'src/idiom-data.mjs')).href);
  const [v4, v5] = await Promise.all([load('compat'), load('.runtime')]);
  assert.equal(v5.isIdiomMapLoaded(), false);
  const dict = v5.getIdiomMap();
  assert.equal(Object.keys(dict).length, v4.IDIOM_COUNT);
  assert.deepEqual(dict, v4.getIdiomMap());
});
