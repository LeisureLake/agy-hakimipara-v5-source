import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import * as media from '../.runtime-ts/src/social-video-extractor.js';
import * as tables from '../.runtime-ts/src/tabletop-games.js';
import * as group from '../.runtime-ts/src/group-enhancements.js';

async function original(name, oid) {
  const url = new URL('../compat/src/' + name + '.js', import.meta.url);
  const bytes = fs.readFileSync(url);
  assert.equal(createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex'), oid);
  return import(url);
}
const oldMedia = await original('social-video-extractor', 'c0d3d40db270436fca6959689e6b2d00c618d3ec');
const oldTables = await original('tabletop-games', 'd418756ee5bde658ed63405ae583cb1d2b65fb01');
const oldGroup = await original('group-enhancements', '11e1b245f70e7a406f7a27164520356f6147a4f9');

function sandbox(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'content75-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const page = 'https://example.org/watch';
const stream = 'https://cdn.example.org/clip.mp4';
const video = Buffer.concat([Buffer.from('0000ftypisom0000'), Buffer.alloc(520)]);
function fixture(t, html, status = 200) {
  const calls = [];
  const options = {
    stateDir: sandbox(t),
    lookupFn: async () => [{ address: '93.184.216.34', family: 4 }],
    fetchFn: async url => {
      calls.push(url);
      return url === page ? { statusCode: 200, buffer: Buffer.from(html) }
        : { statusCode: status, buffer: status === 200 ? video : Buffer.from('missing') };
    },
    ytDlpFallbackFn: async (url, file) => {
      calls.push('fallback');
      fs.writeFileSync(file, video);
      return true;
    },
    maxVideoBytes: 4096,
  };
  return { options, calls };
}

test('case-insensitive Open Graph and video attributes match Git v4.9.10', async t => {
  for (const fragment of ['<META PROPERTY="og:video" CONTENT="' + stream + '">', '<VIDEO SRC="' + stream + '">']) {
    for (const api of [oldMedia, media]) {
      const { options, calls } = fixture(t, '<META NAME="og:title" CONTENT="样例">' + fragment);
      const result = await api.extractVideoFromSocialUrl(page, options);
      assert.deepEqual(calls, [page, stream]);
      assert.equal(result.platform, 'web');
      assert.equal(result.title, '样例');
    }
  }
});

const preview = '<title>公开样片</title><video src="' + stream + '">';
test('expired links invoke the public hook once and retain v4 page metadata', async t => {
  for (const status of [404, 410]) {
    for (const api of [oldMedia, media]) {
      const { options, calls } = fixture(t, preview, status);
      const result = await api.extractVideoFromSocialUrl(page, options);
      assert.deepEqual(calls, [page, stream, 'fallback']);
      assert.equal(result.platform, 'web');
      assert.equal(result.title, '公开样片');
      assert.equal((await media.extractVideoFromSocialUrl(page, options)).cached, true);
      assert.equal(calls.length, 3);
    }
  }
});

test('denials, opaque responses and restricted pages never reach the public hook', async t => {
  for (const [status, markup] of [[401, preview], [403, preview], [429, preview],
    [404, preview + ' login required'], [500, preview]]) {
    const { options, calls } = fixture(t, markup, status);
    await assert.rejects(media.extractVideoFromSocialUrl(page, options));
    assert.equal(calls.includes('fallback'), false);
  }
});

test('concurrent cold reads publish one validated, reusable file', async t => {
  const { options, calls } = fixture(t, preview, 410);
  const rows = await Promise.all(Array.from({ length: 16 }, () => media.extractVideoFromSocialUrl(page, options)));
  assert.equal(rows.filter(row => !row.cached).length, 1);
  assert.equal(new Set(rows.map(row => row.filePath)).size, 1);
  assert.deepEqual(fs.readFileSync(rows[0].filePath), video);
  assert.deepEqual(calls, [page, stream, 'fallback']);
});

function table(sessionKey, votes) {
  return { sessionKey, gameType: 'undercover', phase: 'voting', expiresAt: Date.now() + 600000,
    seatedPlayers: [{ userId: 3, name: 'A', seatNo: 1 }, { userId: '4', name: 'B', seatNo: 2 }], votes };
}
function snapshot(dir, records) {
  const file = path.join(dir, 'tabletop-active.json');
  fs.writeFileSync(file, JSON.stringify({ version: 1, savedAt: Date.now(), tables: records }));
  return file;
}

test('4.9.10 table votes and bilingual question packs survive a restart in both directions', t => {
  const dir = sandbox(t);
  const file = snapshot(dir, [table('group:1', [[3, 2]]), table('group:2', [])]);
  const original = oldTables.createTabletopGameManager(dir);
  const pack = original.savePackFile({ fileName: '样例.yaml', content: '题包名: 测试\n谁是卧底:\n  - [茶, 咖啡]' });
  const before = original.getStatusSnapshot().bank;
  original.close();
  const current = tables.createTabletopGameManager(dir);
  assert.deepEqual(current.getStatusSnapshot().bank, before);
  assert.equal(current.getTable('group:1').players[0].userId, '3');
  current.disbandTable('group:2');
  current.close();
  assert.deepEqual(JSON.parse(fs.readFileSync(file)).tables[0].votes, [['3', 2]]);
  const restored = oldTables.createTabletopGameManager(dir);
  assert.equal(restored.getTable('group:1').playerCount, 2);
  assert.equal(restored.getTable('group:2'), null);
  assert.ok(restored.deletePackFile(pack.id));
  restored.close();
});

test('a malformed ballot cannot suppress subsequent sessions or valid votes', t => {
  const dir = sandbox(t);
  const file = snapshot(dir, [table('group:1', [null, [3, 2], {}, [4, '1']]), table('group:2', [])]);
  const manager = tables.createTabletopGameManager(dir);
  assert.equal(manager.getTable('group:2')?.playerCount, 2);
  manager.disbandTable('group:2');
  manager.close();
  assert.deepEqual(JSON.parse(fs.readFileSync(file)).tables[0].votes, [['3', 2], ['4', 1]]);
});

test('a failed pack removal cannot silently change the live pack catalog', t => {
  const dir = sandbox(t);
  const manager = tables.createTabletopGameManager(dir);
  const pack = manager.savePackFile({ fileName: 'sample.json', content: { undercover: [['tea', 'coffee']] } });
  const file = path.join(dir, 'tabletop-packs', pack.id);
  fs.renameSync(file, file + '.bak');
  fs.mkdirSync(file);
  assert.throws(() => manager.deletePackFile(pack.id));
  assert.ok(manager.listPacks().some(row => row.id === pack.id));
  fs.rmdirSync(file);
  fs.renameSync(file + '.bak', file);
  assert.equal(manager.deletePackFile(pack.id), true);
  manager.close();
});

test('repeat chain state, cooldown, sender deduplication and mixed segments match v4.9.10', () => {
  const before = oldGroup.createRepeatChainTracker(), after = group.createRepeatChainTracker();
  for (const key of ['group:1', 'qq:group:1', 'wechat:group:1', 'private:1']) {
    for (const threshold of [2, 3, 4]) {
      for (let i = 0; i < 20; i++) {
        const text = i === 10 ? '[图片]' : '收到';
        const segments = i < 10 ? null : [{ type: 'text', data: { text } }, { type: 'face', data: { id: 1 } }];
        const args = [key, String(i % 3), text, { threshold, cooldownMs: 10000 }, 100000 * threshold + i * 2000, segments];
        assert.deepEqual(after.observe(...args), before.observe(...args));
      }
    }
  }
});
