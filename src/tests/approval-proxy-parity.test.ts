import test from 'node:test';
import assert from 'node:assert/strict';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as requests from '../core/join-requests.js';
import * as transport from '../core/system-proxy.js';
import * as media from '../core/safe-fetch.js';
const previous = <T,>(name: string): Promise<T> =>
  import(pathToFileURL(resolve('compat/src', name + '.js')).href);
test('Group approvals upgrade from SQLite, deduplicate delivery and remain readable after downgrade', async (t) => {
  const old = await previous<typeof requests>('join-requests');
  const dir = mkdtempSync(join(tmpdir(), 'agy-requests-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const dbPath = join(dir, 'requests.db');
  const request = { groupId: '1024', userId: '2048', flag: 'sample-1', comment: '申请加入', qqLevel: 13 };
  const record = (api: typeof requests) => {
    const manager = api.createJoinRequestManager({ dbPath });
    try {
      return manager.upsertRequestRecord(request);
    } finally {
      manager.close();
    }
  };
  const initial = record(old);
  assert.equal(initial.isNew, true);
  const after = record(requests);
  assert.equal(after.isNew, false);
  assert.equal(after.item.shortCode, initial.item.shortCode);
  let enabled = false;
  const changed = requests.createJoinRequestManager({
    dbPath,
    getCfg: () => ({ joinRequests: { enabled } }),
  });
  try {
    assert.equal(changed.markExternalGroupIncrease('1024', '2048', '909'), 0);
    enabled = true;
    assert.equal(changed.markExternalGroupIncrease('1024', '2048', '909'), 1);
    assert.equal(changed.markExternalGroupIncrease('1024', '2048', '909'), 0);
  } finally {
    changed.close();
  }
  const downgraded = old.createJoinRequestManager({ dbPath });
  try {
    const result = downgraded.listRequests();
    assert.equal(result.counts.approved, 1);
    assert.equal(result.items[0]?.comment, request.comment);
    assert.equal(result.items[0]?.shortCode, initial.item.shortCode);
  } finally {
    downgraded.close();
  }
});
test('Owner commands, per-group override and precedence match 4.9.10', async () => {
  const old = await previous<typeof requests>('join-requests');
  for (const s of [
    '#禁言 12345678 2h',
    '/待审',
    '#批准 J7 备注',
    '#踢 12345678',
    '#改名片 12345678 测试',
    '你好',
  ]) {
    assert.deepEqual(requests.parseOwnerModerationCommand(s), old.parseOwnerModerationCommand(s));
  }
  const policy = {
    enabled: true,
    groupMode: 'manual',
    groupOverrides: { 1024: { mode: 'keyword', approveKeywords: ['朋友'], rejectKeywords: ['广告'] } },
  };
  for (const comment of ['朋友', '广告', '朋友 广告', '']) {
    const entry = { groupId: '1024', comment, policy };
    assert.deepEqual(requests.evaluateJoinRequestPolicy(entry), old.evaluateJoinRequestPolicy(entry));
  }
});
test('Proxy config and media body conversions preserve local routing and binary data', async () => {
  const old = await previous<typeof transport>('system-proxy');
  for (const raw of ['http=127.0.0.1:9000;https=localhost:8080', 'http://localhost:10400', '']) {
    assert.equal(transport.parseWindowsProxyServer(raw), old.parseWindowsProxyServer(raw));
  }
  const env = { HTTPS_PROXY: 'http://localhost:8888', NO_PROXY: 'example.org,localhost' };
  assert.deepEqual(transport.detectSystemProxy({ env }), old.detectSystemProxy({ env }));
  for (const body of [
    new URLSearchParams({ name: '猫' }),
    new Uint8Array([11, 20, 30]).subarray(1),
    new Blob(['中文'], { type: 'text/plain' }),
  ]) {
    assert.deepEqual(
      await transport.normalizeBodyWithContentType(body),
      await old.normalizeBodyWithContentType(body),
    );
  }
  const oldMedia = await previous<typeof media>('safe-fetch');
  for (const buf of [Buffer.alloc(0), Buffer.from('GIF89a000000000'), Buffer.from('not an image')])
    assert.equal(media.looksLikeImageBuffer(buf), oldMedia.looksLikeImageBuffer(buf));
});
