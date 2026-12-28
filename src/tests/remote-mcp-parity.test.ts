import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { z } from 'zod';
const { createRemoteTaskRunner }: typeof import('../core/remote-task-runner.js') = await import(
  pathToFileURL(resolve('.runtime/src/remote-task-runner.js')).href
);
import { selectReusableCandidates } from '../core/remote-task-routing.js';
import { registerBiliAndDouyinMcpTools } from '../core/onebot-mcp/read-and-history-tools.js';
import { createMcpRuntimeHttp, errorText } from '../core/onebot-mcp/runtime-config-and-http.js';
import { serializeModelData } from '../core/qq-model-view.js';
import type { Fields, Output, ToolServer } from '../core/onebot-mcp/contracts.js';

test('remote task history survives 4.9.10 → 5 → 4.9.10 without restoring active tasks or transient authorizations', async (t) => {
  const old: typeof import('../core/remote-task-runner.js') = await import(
    pathToFileURL(resolve('compat/src/remote-task-runner.js')).href
  );
  const dir = mkdtempSync(join(tmpdir(), 'hp-remote-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'remote-tasks.json');
  const shared = {
    originKey: 'qq:private:42',
    userId: '42',
    createdAt: Date.now(),
    taskText: '历史记录',
    taintReasons: ['group_origin'],
    taskToken: 'discard-fixture',
    status: 'completed',
  };
  const tasks = [
    { ...shared, taskId: 'T1', status: 'running' },
    { ...shared, taskId: 'T2', conversationId: 'conversation-2' },
    { ...shared, taskId: 'T3', createdAt: 1 },
  ];
  writeFileSync(file, JSON.stringify({ version: 1, taskSeq: 3, tasks }));
  const read = () => JSON.parse(readFileSync(file, 'utf8')) as { tasks: Fields[]; taskSeq: number };
  const opts = { stateDir: dir, homeDir: dir };
  const first = createRemoteTaskRunner(opts);
  assert.deepEqual(first.listTasks(), [
    { taskId: 'T1', status: 'interrupted' },
    { taskId: 'T2', status: 'completed' },
  ]);
  first.flushState();
  assert.equal(readFileSync(file, 'utf8').includes('discard-fixture'), false);
  const before = read();
  old.createRemoteTaskRunner(opts).flushState();
  assert.deepEqual(read().tasks, before.tasks);
  assert.equal(read().taskSeq, 3);
  const next = createRemoteTaskRunner(opts);
  assert.deepEqual(next.listTasks(), first.listTasks());
  next.flushState();
  assert.deepEqual(read().tasks, before.tasks);
});
test('remote task continuation is scoped to the same channel, administrator and active thread', () => {
  const base = {
    originKey: 'qq:private:42',
    userId: '42',
    taskId: 'T1',
    conversationId: 'a',
    createdAt: Date.now(),
    status: 'completed',
  };
  const records = [
    base,
    { ...base, taskId: 'T2', conversationId: 'b', originKey: 'wechat:private:42' },
    { ...base, taskId: 'T3', conversationId: 'c', userId: '43' },
    { ...base, taskId: 'T4', conversationId: 'd', archiveConversation: true },
  ];
  const scope = { originKey: 'private:42', userId: '42' };
  assert.deepEqual(
    selectReusableCandidates(records, scope).map((t) => t.taskId),
    ['T1'],
  );
  for (const refTaskId of ['T2', 'T3', 'T4'])
    assert.deepEqual(selectReusableCandidates(records, { ...scope, refTaskId }), []);
});
test('MCP validates structured inputs and serializes the full JSON body including zero-valued fields', async () => {
  let call: ((args: Fields) => Promise<Output>) | undefined;
  const server: ToolServer = {
    tool(name, _description, schema, handler) {
      if (name === 'qq_compose_music')
        call = async (args) =>
          (handler as (input: unknown) => Promise<Output>)(z.object(schema).parse(args));
    },
  };
  const sent: Fields[] = [];
  const api: ReturnType<typeof createMcpRuntimeHttp>['agentApi'] = async (path, init) => {
    assert.equal(path, '/api/socialV2/compose-music');
    sent.push(JSON.parse(String(init?.body)));
    return { ok: true };
  };
  registerBiliAndDouyinMcpTools({
    server,
    agentApi: api,
    agentApiLongPoll: api,
    serializeModelData,
    errorText,
  });
  assert.ok(call);
  const request = { key: 'private:42', token: 'fixture', score: { tracks: [] }, throughSeq: 0 };
  await call(request);
  assert.deepEqual(sent, [request]);
  await assert.rejects(call({ ...request, score: 42 }));
  assert.equal(sent.length, 1);
});
