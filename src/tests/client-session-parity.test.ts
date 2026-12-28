import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { QuotaResponse, Endpoint } from '../core/client-ls/model-catalog-and-bootstrap.js';
type SessionModule = typeof import('../core/v5/client-session.js');
type Api = ReturnType<SessionModule['createClientSessionApi']>;
type Fields = Record<string, unknown>;
const session: SessionModule = await import(
  pathToFileURL(resolve('.runtime/src/v5/client-session.js')).href
);
const old: Api = await import(
  pathToFileURL(resolve('compat/src/client-ls/model-catalog-and-bootstrap.js')).href
);
const noFetch: typeof fetch = async () => {
  throw Error('test must not reach an external service');
};
type Reply = (method: string, args: Fields) => QuotaResponse;
function fixture(reply: Reply, ep: Endpoint | null = { address: 'offline' }) {
  const calls: Array<{ method: string; args: Fields }> = [];
  const host = session.createClientSessionApi({
    discoverClientLanguageServer: async () => ep,
    ensureClientLsSlimMcpConfigSynced: () => ({ patchedPaths: [] }),
    callClientLsRpc: async (_, path, args) => {
      const method = path.split('/').at(-1)!;
      calls.push({ method, args });
      return reply(method, args);
    },
  });
  return { host, calls };
}
const catalogReply: Reply = (method) => {
  if (method === 'GetMcpServerStates')
    return {
      states: [
        {
          spec: { serverName: 'fixture_onebot', originalServerName: 'onebot' },
          status: 'MCP_SERVER_STATUS_READY',
          tools: [{}],
        },
      ],
    };
  if (method === 'GetUserStatus')
    return { userStatus: { planStatus: { planInfo: { teamsTier: 'included' } } } };
  if (method === 'GetCascadeModelConfigData')
    return {
      clientModelConfigs: [
        {
          modelId: 'flash',
          label: 'Flash',
          modelOrAlias: { model: 'gemini-flash' },
          quotaInfo: { remainingFraction: 0.78 },
        },
        {
          modelId: 'disabled',
          label: 'Disabled',
          disabled: true,
          modelOrAlias: { model: 'disabled' },
          quotaInfo: { remainingFraction: 1 },
        },
        {
          label: 'Gemini Pro (High)',
          modelOrAlias: { model: 'gemini-high' },
          allowedTiers: ['included'],
          quotaInfo: { remainingFraction: 0.21 },
        },
        {
          modelId: 'different-tier',
          label: 'Other',
          allowedTiers: ['other'],
          quotaInfo: { remainingFraction: 1 },
        },
      ],
      defaultOverrideModelConfig: { modelOrAlias: { alias: 'default' } },
    };
  if (method === 'RetrieveUserQuotaSummary')
    return {
      response: {
        groups: [
          {
            displayName: 'Gemini',
            buckets: [
              { bucketId: 'gemini-5h', remainingFraction: 0.78 },
              { bucketId: 'gemini-weekly', remainingFraction: 0.34 },
            ],
          },
          { displayName: 'Claude', buckets: [{ bucketId: 'claude', remainingFraction: 0.22 }] },
          { displayName: 'Argon', buckets: [{ bucketId: 'argon', remainingFraction: 0.12 }] },
        ],
      },
    };
  return {};
};
test('client session model catalog, family quotas and MCP state agree with 4.9.10 using an offline transport', async () => {
  const ep = { address: '127.0.0.1:49139' };
  const fetchImpl: typeof fetch = async (url) =>
    new Response(JSON.stringify(catalogReply(String(url).split('/').at(-1)!, {})));
  const { host, calls } = fixture(catalogReply, ep);
  const [catalog, matching] = await Promise.all([
    host.fetchClientCascadeModelCatalog(ep),
    host.fetchClientCascadeModelCatalog(ep),
  ]);
  assert.deepEqual(catalog, matching);
  assert.equal(calls.filter((c) => c.method === 'GetCascadeModelConfigData').length, 1);
  assert.deepEqual(catalog, await old.fetchClientCascadeModelCatalog(ep, { fetchImpl }));
  assert.deepEqual(
    catalog.models.map((m) => m.id),
    ['flash', 'gemini-pro-high'],
  );
  assert.deepEqual(
    await host.buildCascadeConfigForModel(ep, 'gemini-pro-high'),
    await old.buildCascadeConfigForModel(ep, 'gemini-pro-high', { fetchImpl }),
  );
  assert.deepEqual(
    await host.ensureOnebotMcpReady(ep),
    await old.ensureOnebotMcpReady(ep, { fetchImpl }),
  );
  for (const modelLabel of ['flash', 'claude', 'argon']) {
    const actual = await host.fetchClientLsQuotaSummary(ep, { modelLabel });
    assert.equal(actual.ok, true);
    assert.deepEqual(actual, await old.fetchClientLsQuotaSummary(ep, { modelLabel, fetchImpl }));
  }
  const { host: fallback } = fixture((m, p) =>
    m === 'RetrieveUserQuotaSummary' ? {} : catalogReply(m, p),
  );
  const budget = await fallback.fetchClientLsQuotaSummary(ep, { modelLabel: 'flash' });
  assert.equal(budget.remainingPercent, 78);
  assert.equal(budget.source, 'GetCascadeModelConfigData');
});
test('client session prewarm shares probes, records standby ownership and leaves unrelated endpoints alone', async () => {
  const { host, calls } = fixture((m, p) =>
    m === 'StartCascade'
      ? { cascadeId: 'prebuilt' }
      : m === 'UpdateConversation'
        ? { ok: true }
        : catalogReply(m, p),
  );
  const registered: string[] = [];
  host.bindSandboxRegistrationHandlers({
    registerCatClientConversation: (dir, id) => registered.push(dir + '/' + id),
  });
  const warm = await Promise.all([host.prewarmClientLsSessionEnv(), host.prewarmClientLsSessionEnv()]);
  assert.ok(warm.every((r) => r.ok && r.mcpReady));
  assert.equal(calls.filter((c) => c.method === 'GetMcpServerStates').length, 1);
  const started = await host.createStandbyClientLsCascade({
    stateDir: 'in-memory',
    sessionKey: 'private:2',
  });
  assert.equal(started.cascadeId, 'prebuilt');
  assert.deepEqual(registered, ['in-memory/prebuilt']);
  assert.equal(calls.filter((c) => c.method === 'GetCascadeModelConfigData').length, 1);
  const health = await host.probeClientLsSpeedupHealth({ refreshMcp: true });
  assert.equal(health.mcpReady, true);
  assert.equal(health.refreshed, true);
  const unavailable = fixture(catalogReply, null);
  assert.equal((await unavailable.host.prewarmClientLsSessionEnv()).ok, false);
  assert.equal((await unavailable.host.createStandbyClientLsCascade()).reason, 'ls_not_found');
  assert.deepEqual(unavailable.calls, []);
});
const init = {
  endpoint: { address: 'offline-init' },
  title: 'test',
  requestedModel: 'flash',
  knownModels: ['flash'],
  firstTurnText: 'hello',
  stateDir: 'memory',
  homeDir: 'memory',
  fetchImpl: noFetch,
};
test('conversation creation dispatches once and respects cancellation and permission failures', async () => {
  const { host, calls } = fixture(() => ({ conversationId: 'new-id' }));
  const cancelled = await host.createClientConversationWithFallback({
    ...init,
    turnState: { aborted: true },
  });
  assert.equal(cancelled.aborted, true);
  assert.equal(calls.length, 0);
  const sent = await host.createClientConversationWithFallback(init);
  assert.equal(sent.convId, 'new-id');
  assert.equal(calls.length, 1);
  const denied = fixture(() => {
    throw Object.assign(Error('Access denied'), { status: 403 });
  });
  await assert.rejects(denied.host.createClientConversationWithFallback(init), /Access denied/);
  assert.equal(denied.calls.length, 1);
  const fallback = fixture((m, p) => {
    if (m === 'CreateConversation') throw Object.assign(Error('unimplemented'), { status: 501 });
    if (m === 'StartCascade') return { cascadeId: 'fallback-id' };
    return catalogReply(m, p);
  });
  const result = await fallback.host.createClientConversationWithFallback({
    ...init,
    endpoint: { address: 'offline-older-api' },
  });
  assert.equal(result.convId, 'fallback-id');
  assert.equal(result.usedStartCascade, true);
  assert.equal(fallback.calls.filter((c) => c.method === 'SendUserCascadeMessage').length, 1);
});
test('MCP configuration upgrades are idempotent and preserve explicit settings and unrelated services', (t) => {
  const root = mkdtempSync(resolve(tmpdir(), 'hakimi-session-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const path = resolve(root, 'mcp_config.json');
  const original = {
    mcpServers: {
      onebot: { args: ['mcp-onebot-safe.js'], env: { KEEP: 'value' } },
      other_onebot: { args: ['mcp-onebot-safe.js'], env: { QQ_MCP_HOST: 'custom' } },
      unrelated: { args: ['test'] },
    },
  };
  writeFileSync(path, JSON.stringify(original));
  const sync = () =>
    session.ensureClientLsSlimMcpConfigSynced({
      homeDir: '',
      pluginDirs: [root],
      extraMcpConfigPaths: [path],
    });
  assert.deepEqual(sync(), { checkedCount: 1, patchedPaths: [path] });
  const saved = readFileSync(path, 'utf8');
  assert.deepEqual(JSON.parse(saved), {
    mcpServers: {
      ...original.mcpServers,
      onebot: { args: ['mcp-onebot-safe.js'], env: { KEEP: 'value', QQ_MCP_HOST: 'client-ls' } },
    },
  });
  assert.deepEqual(sync(), { checkedCount: 1, patchedPaths: [] });
  assert.equal(readFileSync(path, 'utf8'), saved);
});

const { loadMonitor }: typeof import('../core/load-monitor.js') = await import(
  pathToFileURL(resolve('.runtime/src/load-monitor.js')).href
);
function trajectoryFixture() {
  return session.createClientSessionApi({
    discoverClientLanguageServer: async () => null,
    ensureClientLsSlimMcpConfigSynced: () => ({ patchedPaths: [] }),
    async callClientLsRpc(endpoint, method, payload, timeout, fetchImpl) {
      assert.equal(endpoint.address, 'offline');
      assert.equal(method.split('/').at(-1), 'GetCascadeTrajectory');
      assert.equal(typeof payload.cascadeId, 'string');
      assert.equal(timeout, 6000);
      const res = await fetchImpl('http://localhost/mock');
      const text = await res.text();
      if (!res.ok) throw Error('offline failure');
      const parsed: QuotaResponse = JSON.parse(text);
      loadMonitor.trajectory(false);
      return parsed;
    },
  });
}
test('trajectory reuse preserves byte equality, checks errors, releases on close and counts one read per RPC', async () => {
  const api = trajectoryFixture();
  const endpoint = { address: 'offline' };
  const json = JSON.stringify({ trajectory: { steps: [{ type: 'status', status: 'GENERATING' }] } });
  let text = json.padEnd(65536);
  let status = 200;
  const read = async () => new Response(text, { status });
  const before = loadMonitor.snapshot()!;
  const probe = api.createTrajectoryProbe(endpoint, 'test', read);
  const disabled = api.createTrajectoryProbe(endpoint, 'test', read, false);
  try {
    const initial = await probe.read();
    assert.equal(initial, await probe.read());
    const after = loadMonitor.snapshot()!;
    assert.equal(after.trajectoryReads - before.trajectoryReads, 2);
    assert.equal(after.trajectoryHits - before.trajectoryHits, 1);
    assert.notEqual(await disabled.read(), await disabled.read());
    text += ' ';
    assert.notEqual(await probe.read(), initial);
    text = text.replace('GENERATING', 'WAITING_FOR_APPROVAL');
    const changed = await probe.read();
    assert.equal(changed.trajectory?.steps?.[0]?.status, 'WAITING_FOR_APPROVAL');
    status = 503;
    await assert.rejects(probe.read(), /offline failure/);
    status = 200;
    assert.notEqual(await probe.read(), changed);
    for (const invalid of ['{', 'not-json']) {
      text = invalid;
      await assert.rejects(probe.read(), SyntaxError);
    }
    for (const size of [65535, 4 * 1024 * 1024 + 1]) {
      text = json.padEnd(size);
      assert.notEqual(await probe.read(), await probe.read());
    }
    assert.equal(probe.hits, 1);
    text = json.padEnd(65536);
    await probe.read();
    probe.close();
    probe.close();
    assert.notEqual(await probe.read(), await probe.read());
    assert.equal(probe.hits, 1);
  } finally {
    probe.close();
    disabled.close();
  }
});
test('trajectory retention has a shared 16 MiB cap and close releases its reservation', async () => {
  const host = trajectoryFixture();
  const text = JSON.stringify({ trajectory: { steps: [] } }).padEnd(4 * 1024 * 1024);
  const probes = Array.from({ length: 5 }, (_, idx) =>
    host.createTrajectoryProbe({ address: 'offline' }, String(idx), async () => new Response(text)),
  );
  try {
    for (const p of probes) await p.read();
    const last = probes.at(-1)!;
    await last.read();
    assert.equal(last.hits, 0);
    probes[0]!.close();
    const admitted = await last.read();
    assert.equal(await last.read(), admitted);
    assert.equal(last.hits, 1);
  } finally {
    for (const p of probes) p.close();
  }
});
test('closing an in-flight trajectory read cannot retain a late response', async () => {
  const host = trajectoryFixture();
  const text = JSON.stringify({ trajectory: { steps: [] } }).padEnd(65536);
  const pending = Promise.withResolvers<void>();
  const probe = host.createTrajectoryProbe({ address: 'offline' }, 'test', async () => {
    await pending.promise;
    return new Response(text);
  });
  const first = probe.read();
  probe.close();
  pending.resolve();
  assert.notEqual(await first, await probe.read());
  assert.equal(probe.hits, 0);
});

test('the packaged desktop transport decodes consecutive identical trajectory responses only once', async () => {
  const runtime: typeof import('../core/client-ls-runner.js') = await import(
    pathToFileURL(resolve('.runtime/src/client-ls-runner.js')).href
  );
  const data = JSON.stringify({ trajectory: { steps: [] } }).padEnd(70 * 1024);
  let requests = 0;
  const probe = runtime.createTrajectoryProbe({ address: 'offline' }, 'test', async () => {
    requests++;
    return new Response(data, { headers: { 'content-type': 'application/json' } });
  });
  const parseCount = () => loadMonitor.snapshot()?.stages.trajectoryParseMs?.n ?? 0;
  try {
    const start = parseCount();
    const first = await probe.read();
    assert.equal(first, await probe.read());
    assert.equal(requests, 2);
    assert.equal(probe.hits, 1);
    assert.equal(parseCount() - start, 1);
  } finally {
    probe.close();
  }
});
