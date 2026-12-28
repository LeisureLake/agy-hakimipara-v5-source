import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { snapshot } from '../snapshot.js';
import * as current from '../core/platform-key.js';
import { createMessageIntake, type Ticket } from '../core/bridge/message-intake.js';

test('v4/v5 legacy, explicit and malformed routing parity', async () => {
  const original: typeof current = await import(
    pathToFileURL(resolve('compat/src/platform-key.js')).href
  );
  for (const prefix of ['', 'qq:', 'WECHAT:', 'invalid:'])
    for (const kind of ['private', 'group', 'other'])
      for (const id of ['0001', '0', '-1', 'hello', '9007199254740992', '700001']) {
        const key = prefix + kind + ':' + id;
        for (const requested of [undefined, 'qq', 'wechat', 'bad']) {
          assert.deepEqual(
            current.validateRouteSessionTarget(key, requested),
            original.validateRouteSessionTarget(key, requested),
          );
        }
      }
  const ids = new Set(['1']);
  assert.equal(
    current.resolveLegacyBareKey('group:1', {
      qqGroups: ids,
      wechatGroups: ids,
    }).status,
    'ambiguous',
  );
});
test('recall removes a middle ticket without opening the next gate', async () => {
  let active = 0;
  const queue = createMessageIntake({
    convKey: current.makePlatformKey.bind(null, 'qq'),
    loadMonitor: {
      sample() {},
      change(_, n) {
        active += n;
      },
    },
  });
  const a: Ticket = {},
    b: Ticket = {},
    c: Ticket = {};
  const key = 'qq:group:1';
  [a, b, c].forEach((t, i) => queue.reserve(t, key, { message_id: i + 1 }));
  let entered = false;
  const waiting = queue.waitForTurn(c, true).then(() => {
    entered = true;
  });
  queue.recallIncoming({ group_id: 1, message_id: 2 });
  await new Promise((resolve) => setImmediate(resolve));
  assert.ok(b.recalled);
  assert.equal(entered, false);
  a.release?.();
  a.release?.();
  await waiting;
  c.release?.();
  assert.equal(active, 0);
  assert.ok(queue.isClear(key));
});
test('offline import preserves unknown config, roles and WAL data, refuses overwrite', async () => {
  const root = mkdtempSync(join(tmpdir(), 'hakimi-v5-'));
  const src = join(root, 'old'),
    dst = join(root, 'new');
  mkdirSync(join(src, 'state'), { recursive: true });
  mkdirSync(join(src, 'roles'));
  const config = '{"legacy":{"unknown":true}}';
  writeFileSync(join(src, 'config.json'), config);
  writeFileSync(join(src, 'roles', '猫.md'), '原始角色');
  const db = new DatabaseSync(join(src, 'state', 'memory.sqlite'));
  try {
    db.exec("PRAGMA journal_mode=WAL; CREATE TABLE events(text); INSERT INTO events VALUES ('原始记忆')");
    assert.equal(snapshot(src, dst).databases, 1);
    assert.throws(() => snapshot(src, dst), /拒绝覆盖/);
    assert.equal(readFileSync(join(dst, 'config.json'), 'utf8'), config);
    const runtime = await import(pathToFileURL(resolve('.runtime/src/runtime-paths.js')).href);
    runtime.ensureRuntimeInitialized(dst);
    assert.equal(readFileSync(join(dst, 'roles', '猫.md'), 'utf8'), '原始角色');
    const copy = new DatabaseSync(join(dst, 'state', 'memory.sqlite'));
    try {
      assert.equal(copy.prepare('SELECT text FROM events').get()?.text, '原始记忆');
      copy.exec('DELETE FROM events');
    } finally {
      copy.close();
    }
    assert.equal(db.prepare('SELECT text FROM events').get()?.text, '原始记忆');
  } finally {
    db.close();
  }
});

test('merge scheduling matches the previous engine across priority and deadline boundaries', async () => {
  const v5 = await import('../core/message-merge.js');
  const v4: typeof v5 = await import(pathToFileURL(resolve('compat/src/message-merge.js')).href);
  for (const curReason of ['admin', 'question', 'anyMessage', 'timeout']) {
    for (const nextReason of ['direct:followup', 'admin', 'private', 'question']) {
      for (const deadlineAt of [0, 1000, 1020, 1200, 9000]) {
        for (const mergeEnabled of [true, false]) {
          const input = {
            curReason,
            nextReason,
            deadlineAt,
            mergeEnabled,
            nowMs: 1000,
            firstMessageAt: 500,
            curPriority: 60,
            nextPriority: 85,
            nextIsDirect: nextReason === 'direct:followup',
          };
          assert.deepEqual(v5.resolveExistingWakeUpdate(input), v4.resolveExistingWakeUpdate(input));
        }
      }
    }
  }
});
test('identity snapshots separate matching numbers and retain pinned deletion epochs', async () => {
  const { createIdentityLinkHelpers, createDeleteEpochTracker } =
    await import('../core/memory/sqlite-identity-and-epochs.js');
  const h = createIdentityLinkHelpers({
    resolveOwnerQq: () => '',
    resolveOwnerWechatId: () => '',
    getIdentityLinks: [
      { qq: '11', wechat: '22' },
      { qq: '22', wechat: '33' },
    ],
    sanitizeDisplayName: (s) => s,
    getAffCfg: () => ({}),
  });
  const lookup = h.createIdentitySnapshot();
  assert.equal(lookup('22', true)?.qq, '11');
  assert.equal(lookup('22')?.wechat, '33');
  const tracker = createDeleteEpochTracker((s) => s, 1);
  tracker.pinProfileDeleteEpoch('private', '11');
  tracker.markProfileDeleted('private', '11');
  tracker.markProfileDeleted('private', '22');
  assert.equal(tracker.getProfileDeleteEpoch('private', '11'), 1);
  tracker.unpinProfileDeleteEpoch('private', '11');
  tracker.markProfileDeleted('private', '33');
  assert.equal(tracker.getProfileDeleteEpoch('private', '11'), 0);
});

test('v4 SQLite engine writes real group and private facts, v5 recalls from the copy only', async () => {
  const base = mkdtempSync(join(tmpdir(), 'hakimi-compat-'));
  const src = join(base, 'v4'),
    dst = join(base, 'v5');
  mkdirSync(join(src, 'state'), { recursive: true });
  writeFileSync(join(src, 'config.json'), '{}');
  interface Memory {
    addFact(fact: {
      scope: string;
      ownerUid: string;
      visibility: 'dm' | 'public';
      factKey: string;
      content: string;
      importance: number;
    }): { id: number };
    recall(req: { scope: string; query: string }): Array<{ id: number; content: string }>;
    close(): void;
  }
  async function engine(code: string, data: string): Promise<Memory> {
    const mod = await import(pathToFileURL(resolve(code, 'src/memory-sqlite.js')).href);
    return mod.createSqliteMemoryEngine({ stateDir: join(data, 'state') });
  }
  const old = await engine('compat', src);
  let pub, dm;
  try {
    pub = old.addFact({
      scope: 'group:10001',
      ownerUid: '10001',
      visibility: 'public',
      factKey: 'hobby',
      content: '上周在河边拍摄夜景相机照片',
      importance: 5,
    });
    dm = old.addFact({
      scope: 'qq:private:10001',
      ownerUid: '10001',
      visibility: 'dm',
      factKey: 'dm.plan',
      content: '私聊计划购买夜景相机',
      importance: 5,
    });
    assert.ok(pub.id && dm.id);
  } finally {
    old.close();
  }
  snapshot(src, dst);
  const fresh = await engine('.runtime', dst);
  try {
    const hits = fresh.recall({ scope: 'group:10001', query: '夜景相机照片' });
    assert.ok(hits.some((row) => row.id === pub.id));
    assert.ok(hits.every((row) => row.id !== dm.id));
  } finally {
    fresh.close();
  }
});
