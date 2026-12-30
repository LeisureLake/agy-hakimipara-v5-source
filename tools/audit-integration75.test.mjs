import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { createConfigSnapshotManager } from '../.runtime-ts/src/config-snapshots.js';
import { createConsoleOpsHubRoutes } from '../.runtime-ts/src/routes/console-ops-hub.js';
import { OneBotClient } from '../.runtime-ts/src/onebot-client.js';
import { createExtensionManager } from '../.runtime-ts/src/extensions-loader.js';

function profile(t) {
  const dir = mkdtempSync(join(tmpdir(), 'hakimi75-'));
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 4 }));
  return dir;
}

function consoleApi(ctx) {
  const route = createConsoleOpsHubRoutes(ctx);
  return async (name, body, headers = {}) => {
    let response;
    const handled = await route({ method: body ? 'POST' : 'GET', headers }, {},
      new URL('http://localhost/api/ops/' + name), {
        readBody: async () => body,
        sendJson: (data, status = 200) => { response = { data, status }; },
      });
    assert.equal(handled, true);
    return response;
  };
}

test('console export, import, snapshot and in-place refresh target the same custom file', async t => {
  const root = profile(t);
  const alt = join(root, 'alternate.json');
  const primary = join(root, 'config.json');
  writeFileSync(primary, '{"name":"untouched"}');
  writeFileSync(alt, '{"name":"custom"}');
  const cfg = { name: 'custom' };
  const mgr = createConfigSnapshotManager({ dataDir: root, configPath: alt });
  const api = consoleApi({ ROOT: root, cfg, configSnapshots: mgr });
  const saved = mgr.captureBeforeWrite();
  assert.ok(saved.id);
  const { data: { bundle } } = await api('migration/export', {});
  assert.equal(bundle.config.name, 'custom');
  bundle.config.name = 'new';
  const result = await api('migration/import', { bundle });
  assert.equal(result.status, 200, result.data.error);
  assert.equal(cfg.name, 'new');
  assert.equal(JSON.parse(readFileSync(alt)).name, 'new');
  const restored = await api('config-snapshots/restore', { id: saved.id });
  assert.equal(restored.status, 200, restored.data.error);
  assert.equal(cfg.name, 'custom');
  assert.equal(JSON.parse(readFileSync(alt)).name, 'custom');
  assert.equal(readFileSync(primary, 'utf8'), '{"name":"untouched"}');
});

test('two console profiles have independent fallback managers and snapshot histories', async t => {
  const [a, b] = ['alpha', 'beta'].map(name => {
    const root = profile(t);
    writeFileSync(join(root, 'config.json'), JSON.stringify({ name }));
    const manager = createConfigSnapshotManager({ dataDir: root });
    const saved = manager.captureBeforeWrite();
    return { api: consoleApi({ ROOT: root }), id: saved.id };
  });
  for (const entry of [a, b, a]) {
    const { data } = await entry.api('config-snapshots');
    assert.deepEqual(data.snapshots.map(s => s.id), [entry.id]);
  }
  assert.equal((await b.api('config-snapshots/restore', { id: a.id })).status, 400);
  assert.equal((await b.api('migration/export', {}, { 'x-agent-call': '1' })).status, 403);
});

for (const sandbox of [false, true]) {
  test('extension upgrade keeps preferences and closing fences queued reloads, sandbox=' + sandbox, async t => {
    const stateDir = profile(t);
    const extensionsDir = join(stateDir, 'extensions');
    mkdirSync(extensionsDir);
    const install = version => writeFileSync(join(extensionsDir, 'greeting.mjs'),
      'export default { id: "greeting", name: "Greeting", version:' + JSON.stringify(version) +
      ',settings:[{key:"word",type:"text",default:"hello"}],commands:{"/hi":({config})=>({handled:true,reply:config.word})}}');
    install('1.0.0');
    writeFileSync(join(extensionsDir, 'second.mjs'),
      'export default {id:"second",name:"Second",commands:{"/two":()=>({handled:true,reply:"2"})}}');
    const manager = createExtensionManager({ stateDir, extensionsDir, sandbox });
    try {
      await manager.init();
      assert.equal((await manager.updateConfig('greeting', { word: '你好' })).ok, true);
      assert.equal(manager.setEnabled('second', false).ok, true);
      install('2.0.0');
      await manager.reload();
      assert.equal(manager.list().find(x => x.id === 'greeting').version, '2.0.0');
      assert.equal(manager.getConfig('greeting').word, '你好');
      assert.equal((await manager.runCommand('/hi')).handled, true);
      assert.equal(manager.list().find(x => x.id === 'second').enabled, false);
      const queued = manager.reload();
      await manager.close();
      await queued;
      assert.deepEqual(await manager.reload(), []);
      assert.equal((await manager.runCommand('/hi')).handled, false);
    } finally {
      await manager.close();
    }
  });
}

test('stdio MCP host queries an isolated HTTP gateway and reloads profile changes between calls', { timeout: 20000 }, async t => {
  const dir = profile(t);
  let packet = {};
  const calls = [];
  const http = createServer((req, res) => {
    calls.push(req.method + ' ' + req.url);
    req.resume();
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(packet));
  });
  http.listen(0, '127.0.0.1');
  await once(http, 'listening');
  const config = join(dir, 'config.json');
  const url = 'http://127.0.0.1:' + http.address().port;
  const transport = new StdioClientTransport({
    command: process.execPath, args: [resolve('.runtime-ts/src/mcp-host-server.js')],
    env: { QQ_CAT_DATA_DIR: dir }, stderr: 'ignore',
  });
  const client = new Client({ name: 'integration', version: '1.0' });
  try {
    writeFileSync(config, 'null');
    await client.connect(transport);
    const query = async () => {
      const reply = await client.callTool({ name: 'onebot_status', arguments: {} });
      assert.ok(!reply.isError, reply.content[0].text);
      return JSON.parse(reply.content[0].text);
    };
    assert.equal((await query()).reachable, false);
    writeFileSync(config, '\uFEFF' + JSON.stringify({ onebot: { httpUrl: url + '/' } }));
    for (const retcode of [0, '0']) {
      packet = { status: 'ok', retcode, data: { user_id: '12345', nickname: '测试' } };
      const reply = await query();
      assert.equal(reply.online, true);
      assert.equal(reply.nickname, '测试');
    }
    packet = { status: 'ok', retcode: 0, data: {} };
    assert.equal((await query()).online, false);
    assert.deepEqual(calls, Array(3).fill('POST /get_login_info'));
  } finally {
    await client.close();
    http.close();
    http.closeAllConnections();
  }
});

test('OneBot HTTP accepts numeric legacy adapters and does not report contradictory replies as delivered', async () => {
  const bot = new OneBotClient({ httpUrl: 'http://127.0.0.1:1', reconnect: false });
  const call = (packet) => bot.call('get_login_info', {}, {
    fetchImpl: async () => Response.json({ ...packet, data: { user_id: '10001' } }),
  });
  try {
    for (const packet of [{ retcode: '0' }, { status: 'ok', retcode: 0 }, { status: 'async', retcode: '1' }])
      assert.equal(String((await call(packet)).user_id), '10001');
    for (const packet of [{ status: 'failed', retcode: 0 }, { status: 'ok', retcode: '1404' }])
      await assert.rejects(call(packet), /OneBot/);
  } finally {
    bot.close();
  }
});
