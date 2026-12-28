import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import * as reminders from '../core/reminders.js';
import * as dispatch from '../core/events/onebot-dispatch.js';
const legacy = <T,>(name: string): Promise<T> =>
  import(pathToFileURL(resolve('compat/src', name + '.js')).href);
test('Overdue one-shot reminders across Beijing midnight survive deferred delivery and 4.9.10 rollback', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'reminder-compat-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const old = await legacy<typeof reminders>('reminders');
  const opts = { filePath: join(dir, 'reminders.json') };
  const a = old.createReminderStore(opts);
  const nowMs = Date.parse('2026-04-09T00:01:00+08:00');
  const saved = a.add({
    key: 'qq:group:123456',
    time: '23:59',
    date: '2026-04-08',
    scheduleType: 'once',
    speakVoice: true,
    message: '测试提醒',
    nowMs: nowMs - 600000,
  });
  assert.ok(saved.ok);
  const store = reminders.createReminderStore(opts);
  assert.deepEqual(store.list(), a.list());
  const queued = await reminders.dispatchDueReminders({
    store,
    nowMs,
    deliverFn: () => ({ queued: true, ok: true }),
  });
  assert.equal(queued[0]?.acked, false);
  assert.equal(store.get(saved.reminder.id)?.enabled, true);
  const sent = await reminders.dispatchDueReminders({ store, nowMs, deliverFn: () => ({ ok: true }) });
  assert.equal(sent[0]?.acked, true);
  assert.equal(store.get(saved.reminder.id)?.enabled, false);
  const back = old.createReminderStore(opts);
  assert.deepEqual(back.list(), store.list());
  assert.deepEqual(back.claimDue(nowMs), []);
  const extra = store.add({
    key: 'wechat:private:55555',
    time: '08：00',
    scheduleType: 'weekdays',
    message: '出发',
    nowMs,
  });
  assert.ok(extra.ok);
  assert.deepEqual(old.createReminderStore(opts).list(), store.list());
});
test('OneBot routing preserves self suppression, group/private provenance, recalls and heartbeat state', async () => {
  const old = await legacy<typeof dispatch>('events/onebot-dispatch');
  type Bot = Parameters<typeof dispatch.attachOneBotEventDispatch>[0];
  type Handler = Parameters<Bot['onEvent']>[0];
  async function run(api: typeof dispatch) {
    const events: unknown[] = [];
    const handlers = new Map<string, Handler>();
    const onebotHealth = {};
    const subscribe = (key: string) => (fn: Handler) => {
      handlers.set(key, fn);
    };
    const bot: Bot = {
      onPrivateMessage: subscribe('private'),
      onGroupMessage: subscribe('group'),
      onEvent: subscribe('event'),
      onNotice: (type, fn) => subscribe(type)(fn),
      onBotStatus: subscribe('status'),
      isEventPeerMatched: (peer) => peer !== 'other',
      on: () => {},
      async getLoginInfo() {
        return null;
      },
    };
    const capture: Handler = (e) => events.push(e);
    api.attachOneBotEventDispatch(bot, {
      getCfg: () => ({ onebot: {} }),
      handleIncoming: (kind, id, _ev, _cfg, opt) => events.push([kind, id, opt.liveOneBot]),
      handlePokeNotice: capture,
      handleGroupBanNotice: capture,
      handleGroupIncreaseNotice: capture,
      handleRecallNotice: capture,
      onebotHealth,
      noteReceiveHealth: (good, src) => events.push([good, src]),
    });
    const msg = {
      post_type: 'message',
      message_type: 'private',
      self_id: 1010,
      user_id: 2020,
      group_id: 3030,
    };
    for (const event of [
      msg,
      { ...msg, _peer: 'other' },
      { ...msg, user_id: 1010 },
      { ...msg, sender: { user_id: 1010 } },
    ]) {
      await handlers.get('private')!(event);
      await handlers.get('group')!(event);
    }
    await handlers.get('group_recall')!(msg);
    await handlers.get('event')!({
      post_type: 'meta_event',
      meta_event_type: 'heartbeat',
      status: { online: true, good: true },
    });
    return { events, onebotHealth };
  }
  const now = await run(dispatch);
  assert.deepEqual(now, await run(old));
  assert.equal(now.events.length, 5);
});

test('Turn counters, grouped p95, rolling windows, slow stages and late receipt updates match 4.9.10', async () => {
  const metrics = await import('../core/runtime-metrics.js');
  const perf = await import('../core/turn-performance.js');
  const old = await legacy<typeof perf>('turn-performance');
  const prev = await legacy<typeof metrics>('runtime-metrics');
  function exercise(api: typeof perf, pct: typeof metrics.percentileOfSorted) {
    const window = api.createPerformanceWindow(50, pct);
    const clocks: Parameters<typeof window.record>[0][] = [];
    for (let i = 0; i < 65; i++) {
      const clock = {
        receivedAt: 100,
        scheduledAt: 300,
        wakeAt: 400,
        sentAt: 800,
        textAt: 1000 + i,
        qqTextReadyAt: 1300,
        sendAt: 1400,
        ackAt: 1600 + i * 100,
        idle: 120,
        hitRatio: 0.5,
        model: 'gemini-pro',
        backend: 'client-ls',
        fresh: i % 2 === 0,
        chat: i % 3 ? 'group' : 'private',
      };
      window.record(clock, i % 12 === 0 ? 'silent' : 'acknowledged');
      clocks.push(clock);
    }
    const first = window.snapshot();
    assert.strictEqual(first, window.snapshot());
    const last = clocks.at(-1)!;
    last.ackAt = 9900;
    last.refreshStats?.();
    return [first, window.snapshot()];
  }
  assert.deepEqual(exercise(perf, metrics.percentileOfSorted), exercise(old, prev.percentileOfSorted));
  for (const p of [0, 10, 50, 95, 100])
    assert.equal(
      metrics.computePercentile([2, -1, NaN, 5, 10], p),
      prev.computePercentile([2, -1, NaN, 5, 10], p),
    );
});
