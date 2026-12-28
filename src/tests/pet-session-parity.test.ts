import test from 'node:test';
import assert from 'node:assert/strict';
import { resolve, join } from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import * as persona from '../sidecars/pet/lib/persona.mjs';
import * as bridge from '../sidecars/pet/lib/bridge-interop.mjs';
import * as stats from '../sidecars/pet/lib/stats.mjs';
import * as brain from '../sidecars/pet/lib/brain.mjs';
import * as lines from '../sidecars/pet/lib/lines.mjs';
import { sanitize } from '../sidecars/pet/lib/settings.mjs';
const legacy = <T,>(name: string): Promise<T> =>
  import(pathToFileURL(resolve('compat/sidecars/pet/lib', name + '.mjs')).href);
function temp(t: test.TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'pet-session-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}
test('Pet local role resolution keeps old override precedence, YAML, template and protocol filtering', async (t) => {
  const old = await legacy<typeof bridge>('bridge-interop');
  const before = await legacy<typeof persona>('persona');
  const dir = temp(t),
    state = join(dir, 'state');
  mkdirSync(state);
  mkdirSync(join(dir, 'roles'));
  writeFileSync(
    join(state, 'role.json'),
    JSON.stringify({ role: 'default', overrides: { 'desktop:pet': 'pet' } }),
  );
  writeFileSync(join(state, 'session-roles.json'), JSON.stringify({ 'desktop:pet': 'friend' }));
  const card = '---\nname: Test\n---\n# 简介\n{{char}}陪伴{{user}}\n# 工具协议\nqq_send_message\n';
  writeFileSync(join(dir, 'roles/friend.md'), card);
  writeFileSync(
    join(state, bridge.BRIDGE_CLIENT_LS_REGISTRY),
    '\uFEFF{"conversationIds":["one","two","one"]}',
  );
  assert.deepEqual(bridge.readBridgeConversationIds([state]), old.readBridgeConversationIds([state]));
  const found = bridge.readLocalBridgePersona([state]);
  assert.equal(found?.roleName, 'friend');
  assert.deepEqual(found, old.readLocalBridgePersona([state]));
  assert.equal(persona.cleanRoleCardForDesktopPet(card), before.cleanRoleCardForDesktopPet(card));
  assert.ok(!found?.roleCard.includes('qq_send_message'));
  for (const r of ['happy|我来啦!', 'thinking｜等等,让我想想', 'hello', ''])
    assert.deepEqual(persona.parseReply(r, 'zhs'), before.parseReply(r, 'zhs'));
});
test('All pet speech triggers and UI catalogs preserve both languages and non-repeat selection', async () => {
  const old = await legacy<typeof lines>('lines');
  assert.deepEqual(lines.UI, old.UI);
  assert.deepEqual(lines.LINES, old.LINES);
  for (const language of ['en', 'zhs'])
    for (const key of Object.keys(lines.LINES.en))
      for (let i = 0; i < 2; i++) {
        assert.deepEqual(
          lines.pickLine(language, key, { title: '测试' }, () => 0),
          old.pickLine(language, key, { title: '测试' }, () => 0),
        );
      }
});
test('Pet telemetry matches incremental metadata, rollback of steps and null stream timings', async () => {
  const old = await legacy<typeof stats>('stats');
  const entries = [
    {},
    ...Array.from({ length: 9 }, (_, i) => ({
      chatModel: {
        modelDisplayName: 'model',
        usage: { outputTokens: 12 * i },
        timeToFirstToken: i + 's',
        streamingDuration: i % 2 ? undefined : '2s',
      },
    })),
  ];
  async function exercise(api: typeof stats) {
    const offsets: number[] = [];
    const store = new api.SessionStats({
      ls: {
        async call(_m, { generatorMetadataOffset: n }) {
          offsets.push(n);
          return { generatorMetadata: entries.slice(n) };
        },
      },
      minIntervalMs: 0,
    });
    const results = [];
    for (const steps of [18, 19, 19, 1]) results.push(await store.refresh({ id: 'one', steps }));
    return { offsets, results };
  }
  assert.deepEqual(await exercise(stats), await exercise(old));
});
test('Pet usage budgets preserve rolling limits and cross-version updates', async (t) => {
  const old = await legacy<typeof brain>('brain');
  const file = join(temp(t), 'usage.json');
  let now = 1700000000000;
  const a = new old.Budget(file, () => now);
  a.record(15);
  const b = new brain.Budget(file, () => now);
  assert.deepEqual(b.usage, a.usage);
  const { ai } = sanitize();
  assert.equal(b.refuse(ai, 100), a.refuse(ai, 100));
  now += 3600001;
  b.record(40);
  assert.deepEqual(new old.Budget(file, () => now).usage, b.usage);
});

import * as chat from '../sidecars/pet/lib/chat.mjs';
import * as monitor from '../sidecars/pet/lib/monitor.mjs';
import * as panel from '../sidecars/pet/lib/panel.mjs';
test('Pet reply memories, bridge session filtering and panel queue match 4.9.10', async () => {
  const before = await legacy<typeof chat>('chat'),
    watch = await legacy<typeof monitor>('monitor'),
    oldPanel = await legacy<typeof panel>('panel');
  for (const body of [
    'happy|好呀【记住：喜欢猫咪】[memory:喜欢猫咪]',
    'sad｜哦[remember:alpha][memory:beta][memory:gamma][memory:delta]',
    '',
  ])
    assert.deepEqual(chat.parseChatReply(body, 'zhs'), before.parseChatReply(body, 'zhs'));
  const snapshot = {
    trajectorySummaries: {
      one: { summary: '开发', stepCount: 2 },
      two: { summary: '聊天', stepCount: 9, annotations: { tags: ['bridge'] } },
    },
  };
  assert.deepEqual(monitor.parseConversations(snapshot), watch.parseConversations(snapshot));
  for (const id of ['one', 'two'])
    assert.equal(
      monitor.isBridgeInternalTrajectory(id, {}, new Set(['two'])),
      watch.isBridgeInternalTrajectory(id, {}, new Set(['two'])),
    );
  const queue = (api: typeof panel) => {
    const server = new api.PanelServer({
      port: 0,
      now: () => 1000,
      files: { page: () => '', script: () => '', art: () => null },
      onMessage: () => {},
    });
    const client = server.client('demo-12345');
    server.post(client, { t: 'update', mood: 'happy' });
    server.remount(client);
    return client.queue;
  };
  assert.deepEqual(queue(panel), queue(oldPanel));
});
