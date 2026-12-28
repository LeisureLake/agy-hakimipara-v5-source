import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync, existsSync } from 'node:fs';
import { orderConsoleViews } from '../core/console-template-assembler.js';
import { createBasicChat } from '../lite/chat.js';
import { textModel } from '../lite/model.js';
import { stopPetServices, schedulePetTasks } from '../sidecars/pet/lib/monitor.mjs';

test('lite accepts the original flat endpoint and Gemini models/ syntax', async () => {
  const requests: [string, string][] = [];
  const fake: typeof fetch = async (url, init) => {
    requests.push([String(url), JSON.parse(String(init?.body)).model ?? '']);
    return Response.json({
      choices: [{ message: { content: 'ok' } }],
      candidates: [{ content: { parts: [{ text: 'ok' }] } }],
    });
  };
  for (const externalApi of [
    { provider: 'openai-compat', baseUrl: 'http://localhost:8080/v1', model: 'sample' },
    { provider: 'gemini-api', geminiBaseUrl: 'http://localhost:8081', geminiModel: 'models/sample' },
  ]) {
    const run = textModel({ agy: { backendMode: externalApi.provider, externalApi } }, '', fake, {});
    assert.equal(await run([{ role: 'user', content: 'hi' }], AbortSignal.timeout(500)), 'ok');
  }
  assert.deepEqual(requests, [
    ['http://localhost:8080/v1/chat/completions', 'sample'],
    ['http://localhost:8081/v1beta/models/sample:generateContent', ''],
  ]);
  assert.throws(() => textModel({
    agy: { backendMode: 'openai-compat', externalApi: { baseUrl: 'invalid' } },
  }, '', fake, {}), /模型地址无效/);
});

test('lite keeps group speakers distinct without forwarding numeric identifiers', async () => {
  const users: string[][] = [];
  const cfg = {
    agy: { backendMode: 'openai-compat', externalApi: { baseUrl: 'http://localhost:9000/v1' } },
    allow: { groups: ['20000'] },
  };
  const reply = textModel(cfg, '', async (_, init) => {
    const body = String(init?.body);
    assert.doesNotMatch(body, /12345|67890|20000|speaker/);
    const lines: { role: string; content: string }[] = JSON.parse(body).messages;
    users.push(lines.filter(line => line.role === 'user').map(line => line.content));
    return Response.json({ choices: [{ message: { content: 'ok' } }] });
  }, {});
  const chat = createBasicChat(cfg, { reply, async send() {}, fault: () => assert.fail() });
  const base = { post_type: 'message', message_type: 'group', group_id: 20000, self_id: 99 };
  for (const [i, user] of [12345, 67890, 12345].entries())
    await chat.receive({ ...base, user_id: user, message_id: i + 1, message: '[CQ:at,qq=99]你好' });
  assert.deepEqual(users[2], ['[群友1] 你好', '[群友2] 你好', '[群友1] 你好']);
  chat.close();
});

test('console restores dependency order while preserving extensions and inline boundaries', () => {
  const view = (name: string) => '<script src="/views/' + name + '.js" defer></script>';
  const barrier = '<script>start()</script>';
  const first = ['models', 'custom', 'external-reasoning'].map(view).join(' ');
  const last = ['sidebar-nav', 'sidebar-nav-logic'].map(view).join(' ');
  const sorted = orderConsoleViews(first + barrier + last);
  assert.equal(sorted,
    ['external-reasoning', 'custom', 'models'].map(view).join(' ') + barrier +
    ['sidebar-nav-logic', 'sidebar-nav'].map(view).join(' '));
  const file = '.runtime-ts/public/console.html';
  if (existsSync(file)) {
    const html = readFileSync(file, 'utf8');
    const tags = html.match(/<script src="\/views\/[^"]+" defer><\/script>/g)!;
    assert.equal(orderConsoleViews(html), html);
    const reverse = tags.slice().reverse().join(' ');
    assert.equal(orderConsoleViews(reverse), tags.join(' '));
  }
});

test('pet shutdown still closes the panel after a failed publisher', async () => {
  const events: string[] = [];
  await assert.rejects(stopPetServices([
    { stop() { throw Error('publisher'); } },
    { stop() { events.push('desktop'); } },
  ], { stop() { events.push('panel'); } }), AggregateError);
  assert.deepEqual(events, ['desktop', 'panel']);
});

test('pet shutdown cancels all periodic tasks and scheduled update', t => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] });
  const ticks: string[] = [];
  const stop = schedulePetTasks({
    pollQuota: () => ticks.push('quota'),
    pollModel: () => ticks.push('model'),
    ambient: () => ticks.push('ambient'),
    update: () => ticks.push('update'),
    updateIntervalMs: 3600000,
    syncMaster: () => ticks.push('sync'),
    checkInstalled: () => ticks.push('installed'),
  });
  t.mock.timers.tick(5000);
  assert.deepEqual(ticks, ['installed']);
  stop();
  t.mock.timers.tick(3600000);
  assert.deepEqual(ticks, ['installed']);
});
