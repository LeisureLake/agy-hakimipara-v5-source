import test from 'node:test';
import assert from 'node:assert/strict';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as scheduler from '../core/extensions/scheduler.js';
import * as budget from '../core/extensions/hook-budget.js';
import * as subs from '../core/extensions/reply-subscriptions.js';
import * as history from '../core/bot-history.js';
import * as menus from '../core/extensions/menu-metadata.js';
import * as manifest from '../core/extensions/manifest-utils.js';

const baseline = (name: string) => import(pathToFileURL(resolve('compat/src', name + '.js')).href);

test('scheduler respects cancellation between hook and delivery and rolling limits', async () => {
  async function run(api: typeof scheduler) {
    const cfg = {
      ownerQQ: '11111',
      extensions: { scheduler: { enabled: true, allowedExtensions: ['sample'] } },
    };
    const sent: string[] = [];
    let now = 100000;
    let duringHook = () => {};
    const service = api.createExtensionScheduler({
      getCfg: () => cfg,
      getSocialV2: () => ({ paused: false }),
      allowed: () => true,
      isOwnerQqSessionKey: () => true,
      isSessionAllowedInCurrentMode: () => true,
      hasKnownTokenFragment: () => false,
      nowFn: () => now,
      extensionManager: {
        hasHook: () => true,
        canRunTick: () => true,
        async runHook() {
          duringHook();
          return {
            deliveries: [
              { extensionId: 'sample', text: 'hello' },
              { extensionId: 'sample', text: 'duplicate' },
            ],
          };
        },
      },
      async sendToQQ(owner, _, opts) {
        assert.ok(opts.checkCurrentTarget());
        sent.push(owner + ' ' + opts.segments[0]!.data.text);
        return true;
      },
    });
    duringHook = () => service.stop();
    assert.equal(await service.runTick(), 0);
    duringHook = () => {
      cfg.extensions.scheduler.enabled = false;
    };
    assert.equal(await service.runTick(), 0);
    cfg.extensions.scheduler.enabled = true;
    duringHook = () => {};
    for (let i = 0; i < 3; i++) {
      assert.equal(await service.runTick(), 1);
      assert.equal(await service.runTick(), 1);
      assert.equal(await service.runTick(), 0);
      now += 3600000;
    }
    assert.equal(await service.runTick(), 0);
    now += 86400000;
    assert.equal(await service.runTick(), 1);
    service.stop();
    return sent;
  }
  assert.deepEqual(await run(scheduler), await run(await baseline('extensions/scheduler')));
});

test('reply callbacks are single-use and never dispatch after reset or disable', async () => {
  async function run(api: typeof subs) {
    const calls: string[] = [];
    const disabledIds = new Set<string>();
    const registry = new Map([
      [
        'sample',
        {
          id: 'sample',
          enabled: true,
          hooks: { onMessage: true, onBeforeWake: true, onAfterReply: true, onReplyDelivered: true },
        },
      ],
    ]);
    const s = api.createReplySubscriptions({
      registry,
      disabledIds,
      async dispatch(_, payload) {
        calls.push(payload.messages.join(','));
      },
    });
    const ctx = {
      kind: 'private',
      isOwner: true,
      id: 12345,
      userId: 12345,
      sessionKey: 'qq:private:12345',
    };
    const src = { receivedAt: Date.now(), messageId: 42, current: () => true };
    for (const action of ['reset', 'disable', 'normal']) {
      s.incoming(ctx, src);
      const sub = s.wake({ ...ctx, isOwnerSession: true, reason: 'private', unreadCount: 1 }, src)!;
      sub.request('sample', '11111111-1111-1111-1111-111111111111');
      const send = sub.deliver!;
      if (action === 'reset') s.reset();
      if (action === 'disable') disabledIds.add('sample');
      await send([action]);
      await send(['duplicate']);
      disabledIds.clear();
    }
    return calls;
  }
  const calls = await run(subs);
  assert.deepEqual(calls, ['normal']);
  assert.deepEqual(calls, await run(await baseline('extensions/reply-subscriptions')));
});

test('slow hooks and errors retain independent cooldown counters and percentiles', async () => {
  function run(api: typeof budget) {
    const rec = { id: 'a', hooks: ['onTick', 'onMessage'] };
    const map = new Map([['a', rec]]);
    for (let i = 1; i <= 150; i++)
      api.recordHookExecution(rec, 'onTick', i * 10, { now: i, failed: i > 140 });
    const eligible = (name: string, now: number) => [...api.filterEligibleHookIds(map, name, ['a'], now)];
    return [
      eligible('onTick', 151),
      eligible('onMessage', 151),
      api.hookBudgetHealth(rec, 151),
      eligible('onTick', 130000),
    ];
  }
  assert.deepEqual(run(budget), run(await baseline('extensions/hook-budget')));
});

test('legacy plugin settings and builtin menu output remain stable', async () => {
  const old: typeof manifest = await baseline('extensions/manifest-utils');
  const before: typeof menus = await baseline('extensions/menu-metadata');
  for (const raw of [
    null,
    {},
    true,
    { key: ' count ', default: 1, min: 0, step: 0.25 },
    { key: 'theme', options: ['a', 1, { value: 2, label: 'b' }] },
    { key: 'secret', type: 'password' },
  ])
    assert.deepEqual(manifest.normalizeSettingField(raw), old.normalizeSettingField(raw));
  const enabled = { enabled: true };
  const cfg = {
    socialV2: { tabletop: enabled, trpg: enabled, factCheck: enabled, idiomAnalyzer: enabled },
  };
  assert.deepEqual(menus.buildBuiltinMenuCatalogEntries(cfg), before.buildBuiltinMenuCatalogEntries(cfg));
});

test('bot history round trips across versions with scope and unknown fields intact', async () => {
  const root = mkdtempSync(join(tmpdir(), 'chat-store-'));
  const writer = (file: string, data: unknown) => writeFileSync(file, JSON.stringify(data));
  const prev: typeof history = await baseline('bot-history');
  const a = prev.botHistoryStore(root, writer),
    b = history.botHistoryStore(root, writer);
  const scope = { groups: ['22'], dm: true },
    rows = [{ text: '中文', extra: { nested: [1, 2] } }];
  a.write('sample', scope, rows);
  const read = () => readFileSync(join(root, 'sample-chat-history.json'), 'utf8');
  const before = read();
  assert.deepEqual(b.read('sample', scope), rows);
  b.write('sample', scope, rows);
  assert.equal(read(), before);
  assert.deepEqual(a.read('sample', scope), rows);
  assert.deepEqual(b.read('sample', { dm: false }), []);
  assert.deepEqual(a.read('sample', scope), []);
});
