import fs, { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createSharedMemoryStore as oldLedger } from '../compat/src/shared-memory.js';
import { createSharedMemoryStore as newLedger } from '../.runtime-ts/src/shared-memory.js';
import { createConfigSnapshotManager as oldConfig } from '../compat/src/config-snapshots.js';
import { createConfigSnapshotManager as newConfig } from '../.runtime-ts/src/config-snapshots.js';

import assert from 'node:assert/strict';
import test from 'node:test';
import * as previousIdentity from '../compat/src/identity-links.js';
import * as currentIdentity from '../.runtime-ts/src/identity-links.js';
import * as previousGroups from '../compat/src/memory/linked-groups.js';
import * as currentGroups from '../.runtime-ts/src/memory/linked-groups.js';
import * as previousMemory from '../compat/src/bm25-search.js';
import * as currentMemory from '../.runtime-ts/src/bm25-search.js';

test('identity link aliases preserve explicit blanks, unknown fields and old-reader fallback', () => {
  for (const qq of ['qq', 'qqUid', 'qqId']) {
    for (const wx of ['wechat', 'wechatId', 'wx', 'wxId']) {
      const raw = Object.freeze({
        [qq]: 'qq:private:00123',
        [wx]: 'wechat:private:alice',
        remark: '历史',
        future: Object.freeze({ revision: 7 }),
        enabled: false,
      });
      const old = previousIdentity.normalizeIdentityLinkItem(raw, 2);
      const next = currentIdentity.normalizeIdentityLinkItem(raw, 2);
      assert.deepEqual(next, old);
      assert.equal(next.qq, '00123');
      assert.equal(next.wechat, 'alice');
      assert.equal(next.enabled, false);
      assert.deepEqual(previousIdentity.normalizeIdentityLinkItem(next), old);
      assert.equal(raw.future.revision, 7);
    }
  }
  for (const qq of [null, '', false, 'bad', '88888']) {
    const item = { qq, qqUid: '12345', wechatId: 'alice' };
    assert.deepEqual(
      currentIdentity.normalizeIdentityLinkItem(item),
      previousIdentity.normalizeIdentityLinkItem(item),
    );
  }
});

test('contact aliases and grouped WeChat IDs retain source-specific precedence', () => {
  for (const id of [null, '', 0, ' 50123 ']) {
    for (const alias of ['wechatId', 'alias', 'account', 'wxid']) {
      const friends = [
        { platform: 'qq', user_id: 90001, nickname: 'Alicia', [alias]: 'NoMatch' },
        { platform: 'wechat', id, user_id: '50000', [alias]: 'Alice', nickname: 'Alicia' },
      ];
      const sources = { friends, idMapEntries: { 'g:alice': { name: 'alice', id: 99887 } } };
      const original = structuredClone(sources);
      for (const input of ['alice', 'Alice', 'NoMatch', 'wechat:private:Alice']) {
        const got = currentIdentity.resolveWechatUidFromSources(input, sources);
        assert.equal(got, previousIdentity.resolveWechatUidFromSources(input, sources));
        assert.notEqual(got, '99887');
      }
      assert.deepEqual(
        currentGroups.inspectLinkedGroupDiagnostics({ friends }),
        previousGroups.inspectLinkedGroupDiagnostics({ friends }),
      );
      assert.deepEqual(sources, original);
    }
  }
});

test('history accepts senderId fallback without authorizing a different platform or collapsing padded IDs', () => {
  for (const userId of [undefined, null, '00123', '123', 123, '', 0]) {
    for (const key of ['group:5555', 'qq:group:5555', 'WECHAT:group:5555', ' group:5555', 'group:bad']) {
      const recentMessages = [{ userId, senderId: '00123', sender: 'A', time: 19000, plain: '旧消息' }];
      const opts = {
        privateKey: 'private:00123',
        nowMs: 20000,
        groupEntries: [{ key, state: { recentMessages } }],
      };
      const before = structuredClone(opts);
      const got = currentMemory.buildPrivateCrossGroupMemory(opts);
      assert.equal(got, previousMemory.buildPrivateCrossGroupMemory(opts));
      assert.equal(
        Boolean(got),
        (userId == null || userId === '00123') && ['group:5555', 'qq:group:5555'].includes(key),
      );
      assert.deepEqual(before, opts);
    }
  }
});

test('unresolved friend falls back to a historical directory without treating a group as a person', () => {
  for (const alias of ['wechatId', 'alias', 'account', 'wxid']) {
    const idMapEntries = {
      'g:someone': { id: '90000', [alias]: 'Alice' },
      'p:team': { id: '99999', is_group: true, [alias]: 'Alice' },
      'p:friend': { id: ' 00421 ', [alias]: 'Alice', custom: { preserved: true } },
    };
    const sources = { friends: [{ id: 'bad', rawId: 'alice' }], idMapEntries };
    const before = structuredClone(sources);
    assert.equal(currentIdentity.resolveWechatUidFromSources('alice', sources), '00421');
    assert.equal(previousIdentity.resolveWechatUidFromSources('alice', sources), '00421');
    assert.deepEqual(sources, before);
  }
});

function storageDir(t) {
  const root = mkdtempSync(join(tmpdir(), 'compat80-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

test('ledger preserves opaque metadata on edit and deduplication without exposing it to queries', (t) => {
  const filePath = join(storageDir(t), 'shared-memory.json');
  const entry = {
    id: 'sm_000001',
    visibility: 'public',
    content: '合成记录',
    source: 'sample',
    category: 'note',
    createdAt: 1,
    updatedAt: 2,
    future: { internal: 'opaque' },
  };
  for (const raw of [[entry], { version: 1, entries: [entry], custom: { dialect: 3 } }]) {
    writeFileSync(filePath, '\uFEFF' + JSON.stringify(raw));
    const ledger = newLedger({ filePath });
    assert.deepEqual(ledger.query(), oldLedger({ filePath }).query());
    assert.equal(Object.hasOwn(ledger.updateById(entry.id, { content: '更新' }).entry, 'future'), false);
    const deduped = ledger.upsert({
      content: '更新',
      visibility: 'public',
      source: 'sample',
      canWriteOwner: true,
    });
    assert.equal(deduped.updatedExisting, true);
    const disk = JSON.parse(readFileSync(filePath, 'utf8'));
    assert.deepEqual(disk.entries[0].future, entry.future);
    assert.deepEqual(disk.custom, raw.custom);
    assert.deepEqual(ledger.query(), oldLedger({ filePath }).query());
    assert.equal(JSON.stringify(ledger.query()).includes('opaque'), false);
  }
});

test('configuration round-trip keeps historical model aliases, group settings and opaque fields', (t) => {
  const dataDir = storageDir(t);
  const configPath = join(dataDir, 'config.json');
  const before = {
    whitelist: { groups: ['11111', '22222'] },
    agy: { mode: 'auto' },
    dsh: { model: 'legacy' },
    addon: { nested: [0, false, null] },
  };
  const opts = { dataDir, configPath, stateDir: join(dataDir, 'state') };
  writeFileSync(configPath, JSON.stringify(before));
  const oldManager = oldConfig(opts);
  const manager = newConfig(opts);
  const options = { includeRoles: false, includeSlang: false };
  const oldBundle = oldManager.exportMigrationBundle(options);
  writeFileSync(configPath, JSON.stringify({ role: 'pre-import' }));
  const result = manager.importMigrationBundle(oldBundle);
  assert.equal(result.summary.allowGroupsCount, 2);
  assert.equal(result.summary.model, 'legacy');
  assert.deepEqual(JSON.parse(readFileSync(configPath, 'utf8')), before);
  const nextBundle = manager.exportMigrationBundle(options);
  manager.restoreSnapshot(result.backupId);
  assert.deepEqual(JSON.parse(readFileSync(configPath, 'utf8')), { role: 'pre-import' });
  oldManager.importMigrationBundle(nextBundle);
  assert.deepEqual(JSON.parse(readFileSync(configPath, 'utf8')), before);
});

test('duplicate memory IDs never transfer metadata and failed publication leaves the original intact', (t) => {
  const filePath = join(storageDir(t), 'shared-memory.json');
  const id = 'sm_123456';
  const rows = [
    { id, visibility: 'public', content: '公开', extra: 'public-only' },
    { id, visibility: 'owner', content: '个人', extra: 'owner-only' },
  ];
  const raw = JSON.stringify({ entries: rows });
  writeFileSync(filePath, raw);
  const store = newLedger({ filePath });
  const rename = t.mock.method(fs, 'renameSync', () => {
    throw new Error('synthetic busy target');
  });
  try {
    assert.throws(() => store.updateById(id, { content: '失败' }), /synthetic busy target/);
    assert.equal(readFileSync(filePath, 'utf8'), raw);
    assert.equal(store.query().items[0].content, '公开');
  } finally {
    rename.mock.restore();
  }
  store.updateById(id, { content: '成功' });
  const saved = JSON.parse(readFileSync(filePath, 'utf8')).entries;
  assert.deepEqual(
    saved.map((x) => [x.visibility, x.extra]),
    rows.map((x) => [x.visibility, x.extra]),
  );
  assert.equal(store.query().items.length, 1);
  assert.equal(JSON.stringify(store.query()).includes('owner-only'), false);
});
