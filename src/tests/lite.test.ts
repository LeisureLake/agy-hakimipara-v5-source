import { textModel } from '../lite/model.js';
import { mkdirSync } from 'node:fs';
import { loadRoles } from '../lite/roles.js';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createBasicChat, type Event } from '../lite/chat.js';
import { startLite } from '../lite/server.js';
import { once } from 'node:events';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const event: Event = {
  post_type: 'message',
  message_type: 'group',
  group_id: 20,
  user_id: 11,
  self_id: 99,
  message_id: 1,
  message: [
    { type: 'at', data: { qq: '99' } },
    { type: 'text', data: { text: '你好' } },
  ],
};
const allow = { groups: ['20'], private: ['11'] };
test('lite: only mentions and direct messages, scoped deduplication and recall', async () => {
  const sent: string[] = [];
  const chat = createBasicChat(
    { allow },
    {
      async reply(lines) {
        return lines.at(-1)!.content;
      },
      async send(t, s) {
        sent.push(t.kind + s);
      },
      fault() {
        assert.fail();
      },
    },
  );
  for (const patch of [
    { message: '未点名' },
    { group_id: 21 },
    { user_id: 99 },
    { post_type: 'message_sent' },
  ])
    await chat.receive({ ...event, ...patch });
  assert.equal(sent.length, 0);
  await Promise.all([chat.receive(event), chat.receive(event)]);
  await chat.receive({ ...event, message_type: 'private', message: '私聊' });
  const task = chat.receive({ ...event, message_id: 2 });
  await chat.receive({ ...event, message_id: 2, post_type: 'notice', notice_type: 'group_recall' });
  await task;
  assert.deepEqual(sent, ['group你好', 'private私聊']);
  chat.close();
});
test('lite: local WebSocket OneBot v11 to mock model and back', { timeout: 8000 }, async () => {
  const root = mkdtempSync(join(tmpdir(), 'v5-lite-'));
  writeFileSync(
    join(root, 'config.json'),
    JSON.stringify({
      allow: {},
      onebot: { mode: 'ws-reverse' },
    }),
  );
  const before = readFileSync(join(root, 'config.json'), 'utf8');
  writeFileSync(
    join(root, 'lite.json'),
    JSON.stringify({
      allow,
      agy: { backendMode: 'openai-compat', externalApi: { openaiBaseUrl: 'http://127.0.0.1:1/v1' } },
    }),
  );
  let requestBody = '';
  const app = await startLite(root, {
    env: {},
    port: 0,
    request: async (_, init) => {
      requestBody = String(init?.body);
      return Response.json({ choices: [{ message: { content: '测试回复' } }] });
    },
  });
  const ws = new WebSocket('ws://127.0.0.1:' + app.port + '/onebot/v11/ws');
  try {
    await once(ws, 'open');
    const pending = new Promise<MessageEvent>((resolve) => {
      ws.onmessage = (e) => {
        const { action, echo } = JSON.parse(e.data);
        if (action.startsWith('get_'))
          ws.send(
            JSON.stringify({ echo, status: 'ok', retcode: 0, data: { user_id: 99, nickname: 'mock' } }),
          );
        else resolve(e);
      };
    });
    ws.send(JSON.stringify(event));
    const answer = await pending;
    const { action, params, echo } = JSON.parse(answer.data);
    ws.send(JSON.stringify({ echo, status: 'ok', retcode: 0, data: { message_id: 42 } }));
    assert.equal(action, 'send_group_msg');
    assert.equal(params.group_id, 20);
    assert.deepEqual(params.message, [{ type: 'text', data: { text: '测试回复' } }]);
    assert.ok(requestBody.includes('你好'));
    assert.equal('tools' in JSON.parse(requestBody), false);
  } finally {
    assert.equal(readFileSync(join(root, 'config.json'), 'utf8'), before);
    ws.close();
    app.close();
  }
});

test('lite starts unconfigured without connecting, rewriting settings or exposing configuration', async () => {
  const root = mkdtempSync(join(tmpdir(), 'lite-settings-'));
  const file = join(root, 'config.json');
  const original = JSON.stringify({
    onebot: { accessToken: 'fake-test-value' },
    allow: { groups: [], private: [] },
  });
  writeFileSync(file, original);
  const app = await startLite(root, { env: {}, port: 0 });
  try {
    const html = await (await fetch('http://127.0.0.1:' + app.port + '/')).text();
    assert.match(html, /未启用回复/);
    assert.doesNotMatch(html, /fake-test-value/);
    assert.equal(readFileSync(file, 'utf8'), original);
  } finally {
    app.close();
  }
});
test('lite queued recall and duplicate deliveries do not contaminate another chat', async () => {
  const seen: string[] = [];
  const pause = Promise.withResolvers<void>();
  const chat = createBasicChat(
    { allow },
    {
      async reply(lines) {
        const text = lines.at(-1)!.content;
        if (text === 'hold') await pause.promise;
        return text;
      },
      async send(_, text) {
        seen.push(text);
      },
      fault() {
        assert.fail();
      },
    },
  );
  const dm = { ...event, message_type: 'private', message: 'hold' };
  const slow = chat.receive(dm);
  const queued = chat.receive({ ...dm, message_id: 2, message: 'cancel' });
  await chat.receive({ ...dm, message_id: 2, post_type: 'notice', notice_type: 'friend_recall' });
  await chat.receive({ ...event, message: '[CQ:at,qq=99]fast' });
  assert.deepEqual(seen, ['fast']);
  pause.resolve();
  await Promise.all([slow, queued]);
  assert.deepEqual(seen, ['fast', 'hold']);
  chat.close();
});

test('recall drops the completed turn and blocks late replays', async () => {
  const contexts: string[][] = [];
  const chat = createBasicChat(
    { allow },
    {
      async reply(lines) {
        contexts.push(lines.map((l) => l.content));
        return 'ok';
      },
      async send() {},
      fault() {
        assert.fail();
      },
    },
  );
  await chat.receive(event);
  await chat.receive({ ...event, post_type: 'notice', notice_type: 'group_recall' });
  await chat.receive({ ...event, message_id: 2, post_type: 'notice', notice_type: 'group_recall' });
  await chat.receive({ ...event, message_id: 2 });
  await chat.receive({ ...event, message_id: 3, message: '[CQ:at,qq=99]next' });
  assert.deepEqual(contexts, [['你好'], ['next']]);
  chat.close();
});

test('QQ role overrides take priority over bare IDs, keeping groups and WeChat separate', () => {
  const root = mkdtempSync(join(tmpdir(), 'v5-roles-'));
  for (const dir of ['state', 'roles']) mkdirSync(join(root, dir));
  for (const name of ['base', 'dm', 'legacy', 'wc'])
    writeFileSync(join(root, 'roles', name + '.md'), 'role-' + name);
  const file = join(root, 'state', 'current-role.json');
  writeFileSync(
    file,
    JSON.stringify({
      role: 'base',
      overrides: {
        'qq:private:11': 'dm',
        'private:11': 'legacy',
        'wechat:group:11': 'wc',
        'group:12': 'legacy',
      },
    }),
  );
  const role = loadRoles(root);
  assert.equal(role('group', '11'), 'role-base');
  assert.equal(role('private', '11'), 'role-dm');
  assert.equal(role('group', '12'), 'role-legacy');
  writeFileSync(file, JSON.stringify({ mode: 'silent' }));
  assert.throws(() => loadRoles(root), /静默/);
});

test('Gemini sends text and public replies only, with no tools or internal reasoning', async () => {
  const run = textModel(
    {
      agy: {
        backendMode: 'gemini-api',
        externalApi: {
          geminiApiKey: 'test-only',
          geminiBaseUrl: 'https://example.invalid/v1beta',
          geminiModel: 'test',
        },
      },
    },
    '小猫',
    async (url, opts) => {
      assert.equal(String(url), 'https://example.invalid/v1beta/models/test:generateContent');
      assert.equal(new Headers(opts?.headers).get('x-goog-api-key'), 'test-only');
      const payload = JSON.parse(String(opts?.body));
      assert.equal(payload.tools, undefined);
      assert.match(payload.systemInstruction.parts[0].text, /小猫/);
      assert.equal(payload.contents[1].role, 'model');
      return Response.json({
        candidates: [{ content: { parts: [{ thought: true, text: 'hidden' }, { text: 'reply' }] } }],
      });
    },
    {},
  );
  assert.equal(
    await run(
      [
        { role: 'user', content: 'hello' },
        { role: 'assistant', content: 'hi' },
        { role: 'user', content: 'test' },
      ],
      new AbortController().signal,
    ),
    'reply',
  );
});
test('blocked users and groups never reach the model', async () => {
  let count = 0;
  const c = createBasicChat(
    { allow, deny: { private: ['11'], groups: ['20'] } },
    {
      async reply() {
        count++;
        return 'no';
      },
      async send() {
        assert.fail();
      },
      fault() {
        assert.fail();
      },
    },
  );
  await c.receive({ ...event, message_type: 'private', message: 'test' });
  await c.receive({ ...event, user_id: 12 });
  assert.equal(count, 0);
  c.close();
});

test('six turns per session, independent across QQ accounts and erased on stop', async () => {
  const seen: string[][] = [];
  const chat = createBasicChat(
    { allow },
    {
      async reply(lines) {
        seen.push(lines.map((l) => l.content));
        return 'ok';
      },
      async send() {},
      fault() {
        assert.fail();
      },
    },
  );
  const dm = { ...event, message_type: 'private' };
  for (let i = 1; i <= 8; i++) await chat.receive({ ...dm, message_id: i, message: String(i) });
  assert.equal(seen.at(-1)?.length, 13);
  assert.equal(seen.at(-1)?.[0], '2');
  await chat.receive({ ...dm, self_id: 101, message_id: 8, message: 'other' });
  assert.deepEqual(seen.at(-1), ['other']);
  chat.close();
  await chat.receive({ ...dm, message_id: 9, message: 'stopped' });
  assert.equal(seen.length, 9);
});
test('a recall while the model is working aborts and prevents delivery', async () => {
  const started = Promise.withResolvers<AbortSignal>();
  const output = Promise.withResolvers<string>();
  let sends = 0;
  const chat = createBasicChat(
    { allow },
    {
      async reply(_, signal) {
        started.resolve(signal);
        return output.promise;
      },
      async send() {
        sends++;
      },
      fault() {
        assert.fail();
      },
    },
  );
  const task = chat.receive(event);
  const signal = await started.promise;
  await chat.receive({ ...event, post_type: 'notice', notice_type: 'group_recall' });
  assert.equal(signal.aborted, true);
  output.resolve('late');
  await task;
  assert.equal(sends, 0);
  assert.equal(chat.pending(), 0);
  chat.close();
});

test('lite truncation preserves complete emoji in both directions', async () => {
  const sent: string[] = [];
  const inputs: string[] = [];
  const chat = createBasicChat(
    { allow },
    {
      async reply(lines) {
        inputs.push(lines.at(-1)!.content);
        return 'a'.repeat(1999) + '🐱';
      },
      async send(_, text) {
        sent.push(text);
      },
      fault() {
        assert.fail();
      },
    },
  );
  await chat.receive({ ...event, message_type: 'private', message: 'b'.repeat(3999) + '🐱' });
  assert.deepEqual(inputs, ['b'.repeat(3999)]);
  assert.deepEqual(sent, ['a'.repeat(1999)]);
  chat.close();
});
