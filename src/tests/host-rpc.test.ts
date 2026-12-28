import test from 'node:test';
import assert from 'node:assert/strict';
import { createHostRpc, fromHostEnvironment } from '../core/v5/host-rpc.js';
import { loadMonitor } from '../core/load-monitor.js';

const service = 'exa.language_server_pb.LanguageServerService/';
const quota = service + 'RetrieveUserQuotaSummary';
const mockAddress = '127.0.0.1:3101';
function fixture(reply: () => Response | Promise<Response>) {
  const requests: string[] = [];
  const api = createHostRpc({
    address: mockAddress,
    lsVersion: '2.41.1',
    fetchImpl: async (url, init) => {
      assert.equal(init?.method, 'POST');
      assert.equal(init?.redirect, 'error');
      assert.equal(new Headers(init?.headers).get('Connect-Protocol-Version'), '1');
      assert.ok(init?.signal);
      requests.push(String(url));
      if (String(url).endsWith('/GetWorkspaceInfos')) return Response.json({ workspaceInfos: [] });
      return reply();
    },
  });
  return { requests, api };
}
test('host RPC requires an explicit local endpoint and never probes the machine', async () => {
  const host = createHostRpc();
  assert.equal(await host.discoverClientLanguageServer({ force: true }), null);
  await assert.rejects(host.callClientLsRpc({ address: mockAddress }, quota), {
    code: 'client_ls_host_unavailable',
  });
  assert.equal(fromHostEnvironment({}), null);
  assert.equal(fromHostEnvironment({ ANTIGRAVITY_LS_ADDRESS: mockAddress }), null);
  for (const address of ['example.invalid:1', '127.0.0.1:0', '127.0.0.1:65536', '127.0.0.1:1234/path']) {
    assert.throws(() => createHostRpc({ address, fetchImpl: async () => Response.json({}) }), {
      code: 'invalid_client_ls_address',
    });
  }
  const malformed = createHostRpc({
    address: mockAddress,
    fetchImpl: async () => Response.json({ unrelated: true }),
  });
  assert.equal(await malformed.discoverClientLanguageServer(), null);
});
test('host RPC confines requests to the designated adapter and clears stale endpoint handles', async () => {
  const { api, requests } = fixture(() => Response.json({ groups: [] }));
  const ep = await api.discoverClientLanguageServer();
  assert.ok(ep);
  assert.equal(ep.lsVersion, '2.41.1');
  assert.ok(Object.isFrozen(ep));
  assert.deepEqual(await api.callClientLsRpc(ep, quota), { groups: [] });
  await assert.rejects(api.callClientLsRpc(ep, 'OtherService/Unknown'), {
    code: 'invalid_client_ls_method',
  });
  assert.deepEqual(requests, [
    'http://' + mockAddress + '/' + service + 'GetWorkspaceInfos',
    'http://' + mockAddress + '/' + quota,
  ]);
  api.setClientLsHost({
    address: mockAddress,
    fetchImpl: async () => Response.json({ workspaceInfos: [] }),
  });
  await assert.rejects(api.callClientLsRpc(ep, quota), { code: 'client_ls_host_changed' });
  api.setClientLsHost(null);
  assert.equal(await api.discoverClientLanguageServer(), null);
});
test('host RPC validates status and content before one-pass trajectory reuse', async () => {
  const text = JSON.stringify({
    trajectory: { steps: [{ type: 'status', status: 'GENERATING', detail: 'x'.repeat(70000) }] },
  });
  let reply = () => new Response(text);
  const { api } = fixture(() => reply());
  const ep = await api.discoverClientLanguageServer();
  assert.ok(ep);
  const probe = api.createTrajectoryProbe(ep, 'mock', async () =>
    assert.fail('only host adapter should run'),
  );
  const before = loadMonitor.snapshot()!;
  try {
    const initial = await probe.read();
    assert.equal(await probe.read(), initial);
    const after = loadMonitor.snapshot()!;
    assert.equal(after.trajectoryReads - before.trajectoryReads, 2);
    assert.equal(after.trajectoryHits - before.trajectoryHits, 1);
    assert.equal(after.stages.trajectoryParseMs!.n - (before.stages.trajectoryParseMs?.n || 0), 1);
    assert.equal(probe.hits, 1);
    reply = () => new Response(text, { headers: { 'Content-Type': 'text/html' } });
    await assert.rejects(probe.read(), { code: 'invalid_ls_payload' });
    reply = () => new Response(text, { status: 403 });
    await assert.rejects(probe.read(), { status: 403 });
    reply = () => new Response(text);
    assert.notEqual(await probe.read(), initial);
    assert.equal(probe.hits, 1);
    probe.close();
    assert.notEqual(await probe.read(), await probe.read());
  } finally {
    probe.close();
  }
});
test('host RPC rejects a delayed reply after host revocation', async () => {
  const pending = Promise.withResolvers<Response>();
  const { api } = fixture(() => pending.promise);
  const ep = await api.discoverClientLanguageServer();
  assert.ok(ep);
  const read = api.callClientLsRpc(ep, quota);
  api.setClientLsHost(null);
  pending.resolve(Response.json({ groups: [] }));
  await assert.rejects(read, { code: 'client_ls_host_unavailable' });
});

test('authorized window probes are shared, ordered and detached on host reset', async () => {
  const blocked = Promise.withResolvers<Response>();
  const first = Promise.withResolvers<Response>();
  const calls: number[] = [];
  const api = createHostRpc(
    [first.promise, Promise.resolve(Response.json({ workspaceInfos: [] })), blocked.promise].map(
      (response, index) => ({
        address: '127.0.0.1:' + (3200 + index),
        fetchImpl: async (url) => {
          calls.push(index);
          assert.ok(String(url).endsWith('/GetWorkspaceInfos'));
          return response;
        },
      }),
    ),
  );
  const pending = Promise.all(Array.from({ length: 8 }, () => api.discoverClientLanguageServer()));
  assert.deepEqual(calls, [0, 1, 2]);
  first.resolve(Response.json({ unrelated: true }));
  const chosen = await pending;
  assert.ok(chosen.every((ep) => ep?.address === '127.0.0.1:3201'));
  assert.equal(chosen[0], chosen[7]);
  api.setClientLsHost(null);
  blocked.resolve(Response.json({ workspaceInfos: [] }));
  assert.equal(await api.discoverClientLanguageServer(), null);
  await assert.rejects(api.callClientLsRpc(chosen[0]!, quota), {
    code: 'client_ls_host_unavailable',
  });
});

test('injected client transport is confined to its own handle and a non-network protocol', async () => {
  const api = createHostRpc();
  const calls: string[] = [];
  const fetchImpl: typeof fetch = async (url) => {
    assert.equal(new URL(String(url)).protocol, 'client-ls:');
    calls.push(String(url));
    return Response.json(
      String(url).endsWith('/GetWorkspaceInfos') ? { workspaceInfos: [] } : { groups: [] },
    );
  };
  const ep = await api.discoverClientLanguageServer({ fetchImpl });
  assert.ok(ep);
  assert.deepEqual(await api.callClientLsRpc(ep, quota, {}, 500, fetchImpl), { groups: [] });
  await assert.rejects(
    api.callClientLsRpc(ep, quota, {}, 500, async () => assert.fail('different provider')),
    { code: 'client_ls_host_changed' },
  );
  await assert.rejects(api.callClientLsRpc(ep, quota), { code: 'client_ls_host_unavailable' });
  await assert.rejects(api.callClientLsRpc({ address: 'remote.example:9000' }, quota, {}, 500, fetchImpl), {
    code: 'invalid_client_ls_address',
  });
  api.setClientLsHost(null);
  await assert.rejects(api.callClientLsRpc(ep, quota, {}, 500, fetchImpl), {
    code: 'client_ls_host_changed',
  });
  assert.equal(calls.length, 2);
});

test('standalone client shares catalog probes and resets them when the host at the same address changes', async (t) => {
  const { readFileSync } = await import('node:fs');
  const { resolve } = await import('node:path');
  const { pathToFileURL } = await import('node:url');
  // The regular package ships the desktop entry. Link the standalone compiled entry
  // against the exact same runtime dependencies without disturbing either build tree.
  const file = new URL('../core/client-ls/model-catalog-and-bootstrap.js', import.meta.url);
  const runtime = pathToFileURL(resolve('.runtime/src/v5')).href;
  const source = readFileSync(file, 'utf8').replaceAll('../v5/', runtime + '/');
  const client: typeof import('../core/client-ls/model-catalog-and-bootstrap.js') = await import(
    'data:text/javascript;base64,' + Buffer.from(source).toString('base64')
  );
  t.after(() => client.setClientLsHost(null));
  let probes = 0;
  function select(modelId: string) {
    client.setClientLsHost({
      address: mockAddress,
      fetchImpl: async (input) => {
        const method = String(input).split('/').at(-1);
        if (method === 'GetWorkspaceInfos') return Response.json({ workspaceInfos: [] });
        if (method === 'GetCascadeModelConfigData') {
          probes++;
          return Response.json({
            clientModelConfigs: [{ modelId, label: modelId, modelOrAlias: { model: modelId } }],
          });
        }
        return Response.json({});
      },
    });
  }
  const { probeClientLsAvailableModels, fetchClientCascadeModelCatalog } = client;
  select('alpha');
  const old = await client.discoverClientLanguageServer();
  assert.ok(old);
  const [catalog, models] = await Promise.all([
    fetchClientCascadeModelCatalog(old),
    probeClientLsAvailableModels(),
  ]);
  assert.equal(catalog.models[0]?.id, 'alpha');
  assert.equal(models[0]?.id, 'alpha');
  assert.equal(probes, 1);
  select('beta');
  await assert.rejects(client.callClientLsRpc(old, quota), { code: 'client_ls_host_changed' });
  assert.equal((await probeClientLsAvailableModels())[0]?.id, 'beta');
  assert.equal(probes, 2);
  client.setClientLsHost(null);
  assert.deepEqual(await probeClientLsAvailableModels(), []);
});

test('host discovery merges simultaneous misses, supports forced retry and invalidates on replacement', async () => {
  let calls = 0;
  const fetchImpl: typeof fetch = async () => {
    calls++;
    throw Error('offline');
  };
  const client = createHostRpc();
  const probe = () => client.discoverClientLanguageServer({ fetchImpl });
  assert.deepEqual(await Promise.all([probe(), probe()]), [null, null]);
  assert.equal(await probe(), null);
  assert.equal(calls, 1);
  await client.discoverClientLanguageServer({ fetchImpl, force: true });
  assert.equal(calls, 2);
  client.setClientLsHost({ address: mockAddress, fetchImpl });
  assert.equal(await probe(), null);
  assert.equal(calls, 3);
});

test('custom transports keep window identities local to the profile and discard stale handles', async (t) => {
  const { join } = await import('node:path');
  const { tmpdir } = await import('node:os');
  const { mkdirSync, mkdtempSync, writeFileSync, rmSync, utimesSync } = await import('node:fs');
  const homeDir = mkdtempSync(join(tmpdir(), 'profile-'));
  t.after(() => rmSync(homeDir, { recursive: true, force: true }));
  const dir = join(homeDir, '.gemini', 'antigravity', 'daemon');
  mkdirSync(dir, { recursive: true });
  for (const n of [3101, 3102, 3103, 3104, 65536]) {
    const file = join(dir, 'hub_' + n + '.json');
    writeFileSync(file, 'not a JSON file');
    utimesSync(file, n, n);
  }
  const calls: string[] = [];
  const fetchImpl: typeof fetch = async (url, init) => {
    const target = new URL(String(url));
    assert.equal(target.protocol, 'client-ls:');
    const names: string[] = [];
    new Headers(init?.headers).forEach((_, name) => names.push(name));
    assert.deepEqual(names.sort(), ['connect-protocol-version', 'content-type']);
    calls.push(target.port);
    return Response.json(
      target.pathname.endsWith('GetWorkspaceInfos') ? { workspaceInfos: [] } : { conversations: [] },
    );
  };
  const api = createHostRpc();
  assert.equal(await api.discoverClientLanguageServer({ homeDir }), null);
  const [ep, duplicate] = await Promise.all(
    [1, 2].map(() => api.discoverClientLanguageServer({ homeDir, fetchImpl })),
  );
  assert.ok(ep);
  assert.equal(ep, duplicate);
  assert.equal(ep.address, '127.0.0.1:3104');
  assert.deepEqual(calls, ['3104', '3103', '3102', '3104']);
  api.setClientLsHost(null);
  await assert.rejects(api.callClientLsRpc(ep, quota, {}, 1000, fetchImpl), {
    code: 'client_ls_host_changed',
  });
});
test('RPC preserves emoji and repairs unpaired surrogate values in nested message bodies', async () => {
  const api = createHostRpc();
  const text = '🪐\ud83ehello';
  let received = '';
  const fetchImpl: typeof fetch = async (_url, init) => {
    received = JSON.parse(String(init?.body)).items[0].text;
    return Response.json({});
  };
  await api.callClientLsRpc(
    { address: mockAddress },
    service + 'SendUserCascadeMessage',
    { items: [{ text }] },
    1000,
    fetchImpl,
  );
  assert.equal(received, '🪐�hello');
});
