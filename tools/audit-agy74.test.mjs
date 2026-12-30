// Local synthetic profiles only. No real client or account access.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, mkdirSync, writeFileSync, utimesSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as runner from '../.runtime-ts/src/client-ls-runner.js';
import { createHostRpc } from '../.runtime-ts/src/v5/host-rpc.js';

function profile(t, ...windows) {
  const home = mkdtempSync(join(tmpdir(), 'agy74-'));
  const dir = join(home, '.gemini', 'antigravity', 'daemon');
  t.after(() => rmSync(home, { recursive: true, force: true }));
  mkdirSync(dir, { recursive: true });
  windows.forEach((payload, i) => {
    const file = join(dir, 'hub_' + (7100 + i) + '.json');
    writeFileSync(file, JSON.stringify(payload));
    utimesSync(file, 1000 - i, 1000 - i);
  });
  return home;
}

for (const first of [404, {}, { conversations: 'bad' }, { conversations: [] }]) {
  test(
    'prefer valid conversation service by timestamp, first returns ' + JSON.stringify(first),
    async (t) => {
      const homeDir = profile(t, {}, { lsVersion: '2.38.3', privateMarker: 'hidden' });
      const host = createHostRpc(),
        listed = [];
      const fetchImpl = async (url) => {
        const { protocol, port, pathname } = new URL(url);
        assert.equal(protocol, 'client-ls:');
        if (pathname.endsWith('/GetWorkspaceInfos')) return Response.json({ workspaceInfos: [] });
        listed.push(port);
        if (port === '7101') return Response.json({ conversations: [] });
        return first === 404 ? new Response(null, { status: 404 }) : Response.json(first);
      };
      const eps = await Promise.all(
        Array.from({ length: 6 }, () => host.discoverClientLanguageServer({ homeDir, fetchImpl })),
      );
      assert.ok(eps.every((ep) => ep && ep === eps[0]));
      const newestValid = Array.isArray(first.conversations);
      assert.deepEqual(listed, newestValid ? ['7100'] : ['7100', '7101']);
      assert.deepEqual(
        eps[0],
        newestValid
          ? { address: '127.0.0.1:7100', source: 'injected-transport' }
          : { address: '127.0.0.1:7101', source: 'injected-transport', lsVersion: '2.38.3' },
      );
      assert.equal(runner.shouldDeferArchiveUntilIdle(eps[0]), newestValid);
    },
  );
}

test('one reachable workspace stops after the newest batch, no listing needed', async (t) => {
  const homeDir = profile(t, ...Array.from({ length: 9 }, () => ({})));
  const host = createHostRpc();
  const calls = [];
  const fetchImpl = async (url) => {
    const { port, pathname } = new URL(url);
    calls.push([port, pathname.split('/').at(-1)]);
    if (port !== '7100') throw Error('offline');
    return Response.json({ workspaceInfos: [] });
  };
  const ep = await host.discoverClientLanguageServer({ homeDir, fetchImpl });
  assert.equal(ep?.address, '127.0.0.1:7100');
  assert.deepEqual(calls, ['7100', '7101', '7102', '7103'].map(port => [port, 'GetWorkspaceInfos']));
});

test('keep the first valid workspace within the active batch when all listings fail', async (t) => {
  const homeDir = profile(t, {}, { lsVersion: '2.39oops' }, {}, {});
  const host = createHostRpc(),
    listed = [];
  const fetchImpl = async (url) => {
    const { port, pathname } = new URL(url);
    if (pathname.endsWith('/GetWorkspaceInfos'))
      return Response.json(port === '7100' ? {} : { workspaceInfos: [] });
    listed.push(port);
    throw Error('offline');
  };
  const ep = await host.discoverClientLanguageServer({ homeDir, fetchImpl });
  assert.equal(ep?.address, '127.0.0.1:7101');
  assert.equal(runner.shouldDeferArchiveUntilIdle(ep), true);
  assert.deepEqual(listed, ['7101', '7102', '7103']);
});

test('revoking a transport during listing invalidates the selected candidate', async (t) => {
  const homeDir = profile(t, {}, {}),
    host = createHostRpc();
  const fetchImpl = async (url) => {
    if (url.endsWith('/GetWorkspaceInfos')) return Response.json({ workspaceInfos: [] });
    host.setClientLsHost(null);
    return Response.json({ conversations: [] });
  };
  assert.equal(await host.discoverClientLanguageServer({ homeDir, fetchImpl }), null);
});

for (const mode of ['fresh', 'follow-up', 'cancel', 'timeout']) {
  test('unknown injected version prevents cancellation during ' + mode, async (t) => {
    const interrupted = mode === 'cancel' || mode === 'timeout';
    const homeDir = profile(t, ...(interrupted ? [{}] : []));
    runner.setClientLsHost(null);
    t.after(() => runner.setClientLsHost(null));
    const id = randomUUID(),
      turnState = {},
      events = [];
    let sent = false,
      idle = false,
      canceled = false,
      polls = 0;
    if (mode === 'timeout') t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
    const fetchImpl = async (url, init) => {
      const method = url.split('/').at(-1);
      if (method === 'GetWorkspaceInfos') return Response.json({ workspaceInfos: [] });
      if (method === 'GetCascadeModelConfigData')
        return Response.json({
          clientModelConfigs: [{ label: 'Flash', modelOrAlias: { model: 'flash' } }],
        });
      if (['CreateConversation', 'SendUserCascadeMessage'].includes(method)) {
        sent = true;
        events.push('sent');
        return Response.json({ conversationId: id });
      }
      if (method === 'GetConversation') {
        if (sent) {
          idle = ++polls > 1 && !interrupted;
          events.push(idle ? 'idle' : 'running');
          if (mode === 'cancel') turnState.aborted = true;
          if (mode === 'timeout') t.mock.timers.tick(20000);
        }
        return Response.json({ state: { runState: idle ? 'RUN_STATE_IDLE' : 'RUN_STATE_RUNNING' } });
      }
      if (method === 'GetCascadeTrajectory') {
        const steps =
          sent && !canceled && !interrupted
            ? [
                { type: 'CORTEX_STEP_TYPE_USER_INPUT' },
                {
                  type: 'CORTEX_STEP_TYPE_PLANNER_RESPONSE',
                  status: 'CORTEX_STEP_STATUS_DONE',
                  plannerResponse: { response: 'ok' },
                },
              ]
            : [];
        return Response.json({ trajectory: { steps, cascadeId: id } });
      }
      if (method.startsWith('UpdateConversation') && JSON.parse(init.body).annotations?.archived) {
        events.push('archive');
        if (!idle) canceled = true;
        return Response.json({ conversationId: id });
      }
      return Response.json({});
    };
    const turn = runner.executeClientLsTurn({
      homeDir,
      workspaceDir: homeDir,
      stateDir: join(homeDir, 'state'),
      conversationId: mode === 'fresh' ? '' : id,
      fetchImpl,
      promptText: 'offline',
      model: 'flash',
      rawEnvelope: true,
      registerSandbox: false,
      turnState,
      pollIntervalMs: 10,
      timeoutMs: 15000,
      archiveConversation: true,
    });
    if (mode === 'timeout') await assert.rejects(turn, { timedOut: true });
    else if (mode === 'cancel') assert.equal((await turn).aborted, true);
    else assert.equal((await turn).response, 'ok');
    assert.equal(canceled, false);
    assert.deepEqual(
      events.filter((e, i) => e !== events[i - 1]),
      interrupted ? ['sent', 'running'] : ['sent', 'running', 'idle', 'archive'],
    );
  });
}

test('501 is remembered, trajectory must confirm IDLE before annotations fallback', async (t) => {
  const homeDir = profile(t);
  runner.setClientLsHost(null);
  t.after(() => runner.setClientLsHost(null));
  const calls = [];
  let trajectory = {};
  const fetchImpl = async (url) => {
    const method = url.split('/').at(-1);
    calls.push(method);
    if (method === 'GetWorkspaceInfos') return Response.json({ workspaceInfos: [] });
    if (method === 'GetConversation') return Response.json({}, { status: 501 });
    if (method === 'GetCascadeTrajectory') return Response.json(trajectory);
    return Response.json({});
  };
  const ep = await runner.discoverClientLanguageServer({ homeDir, fetchImpl, force: true });
  const idle = 'CASCADE_RUN_STATUS_IDLE';
  const running = 'CASCADE_RUN_STATUS_RUNNING';
  for (const state of [{}, { status: running }, { status: idle, trajectory: { status: running } }, { status: idle }]) {
    trajectory = state;
    const result = await runner.setClientConversationArchived(ep, randomUUID(), true, { fetchImpl });
    assert.equal(result.ok, state.status === idle && !state.trajectory);
  }
  assert.deepEqual(calls, [
    'GetWorkspaceInfos', 'GetConversation', ...Array(4).fill('GetCascadeTrajectory'), 'UpdateConversationAnnotations',
  ]);
});
