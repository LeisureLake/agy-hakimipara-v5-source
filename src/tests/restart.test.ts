import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { setTimeout as wait } from 'node:timers/promises';
import * as registry from '../core/client-ls/conversation-registry.js';
import * as baseline from '../core/client-ls/trajectory-baselines.js';
import * as recovery from '../core/startup-recovery.js';
import { snapshot } from '../snapshot.js';
const legacy = (name: string) => import(pathToFileURL(resolve('compat/src', name + '.js')).href);

test('client registry and trajectory files can move to v5, be written and reopened by 4.9.10', async () => {
  const old: typeof registry = await legacy('client-ls/conversation-registry');
  const v4: typeof baseline = await legacy('client-ls/trajectory-baselines');
  const dir = mkdtempSync(join(tmpdir(), 'client-persist-'));
  const source = join(dir, 'old'),
    target = join(dir, 'new'),
    a = join(source, 'state'),
    b = join(target, 'state');
  mkdirSync(a, { recursive: true });
  writeFileSync(join(source, 'config.json'), '{}');
  old.registerCatClientConversation(a, 'c1');
  v4.rememberTrajectoryBaseline('local', 'c1', 41, a);
  await wait(350);
  snapshot(source, target);
  assert.equal(baseline.lookupCachedTrajectoryBaseline('other', 'c1', Date.now(), b), 41);
  registry.registerCatClientConversation(b, 'c2');
  baseline.rememberTrajectoryBaseline('local', 'c1', 43, b);
  await wait(350);
  assert.equal(v4.lookupCachedTrajectoryBaseline('other', 'c1', Date.now(), b), 43);
  assert.equal(v4.lookupCachedTrajectoryBaseline('local', 'c1', Date.now(), a), 41);
  assert.equal(old.unregisterCatClientConversation(b, 'c1'), true);
  const ids = (root: string) =>
    JSON.parse(readFileSync(join(root, 'client-ls-registry.json'), 'utf8')).conversationIds;
  assert.deepEqual(ids(a), ['c1']);
  assert.deepEqual(ids(b), ['c2']);
});
test('restart recovers missed reminders and interrupted jobs just as v4 does', async () => {
  const old: typeof recovery = await legacy('startup-recovery');
  const run = (api: typeof recovery) => {
    const removed: string[] = [];
    const tasks = ['running', 'queued', 'in_progress', 'done'].map((status) => ({ id: status, status }));
    const nowMs = 1e9;
    const result = api.runStartupRecoveryAudit({
      nowMs,
      reminderStore: {
        list: () => [
          { id: 'recent', fireAt: nowMs - 1000 },
          { id: 'future', fireAt: nowMs + 1 },
          { id: 'expired', scheduleType: 'once', fireAt: 1 },
          { id: 'daily', scheduleType: 'daily', fireAt: 1 },
        ],
        remove: (id) => removed.push(id),
      },
      remoteTaskRunner: { tasks },
      sqliteMemory: {
        runMaintenance() {
          throw Error('offline');
        },
      },
    });
    return { removed, tasks, result };
  };
  const result = run(recovery);
  assert.deepEqual(result, run(old));
  assert.deepEqual(result.removed, ['expired']);
  assert.equal(result.result.recoveredMissedReminders.length, 1);
  assert.equal(result.result.interruptedTasks.length, 3);
});
