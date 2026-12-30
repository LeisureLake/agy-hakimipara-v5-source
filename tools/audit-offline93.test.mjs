import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { Socket } from 'node:net';

// Run all module initialization under an empty home. No real bridge, SDK transport or web request.
async function exerciseOffline(root) {
  assert.equal(resolve(homedir()), root);
  assert.equal(process.env.QQ_CAT_DATA_DIR, root);
  assert.equal(process.env.DSH_HOME, root);
  let attempted = 0;
  const offline = () => { attempted++; throw Error('unexpected network request'); };
  globalThis.fetch = offline;
  Socket.prototype.connect = offline;
  const load = name => import(new URL('../.runtime-ts/src/' + name + '.js', import.meta.url));
  const { resolveDataDir } = await load('runtime-paths');
  assert.equal(resolveDataDir(), root);
  const { buildDefaultExternalChatToolset } = await load('external-chat-tools');
  const tools = buildDefaultExternalChatToolset({
    sessionKey: 'private:42', boundToken: 'synthetic-only', workspaceDir: root,
    stateDir: join(root, 'state'), fetchImpl: offline,
  });
  const empty = await tools.executeToolCall('cat_memory_lookup', {query: 'synthetic'});
  assert.deepEqual(empty.facts, []);
  assert.match(empty.note, /尚未初始化/);

  const {loadSearchConfig, resolveSearchApiKey} = await load('web-search');
  const search = loadSearchConfig(root);
  assert.equal(search.provider, 'auto');
  assert.deepEqual(resolveSearchApiKey(search), {key:'',source:'none'});

  const {detectDefaultNcmActive} = await load('mcp-onebot-safe');
  const {detectDefaultBiliAuthActive} = await load('onebot-mcp/runtime-config-and-http');
  assert.equal(detectDefaultNcmActive({}, root), false);
  assert.equal(detectDefaultBiliAuthActive({}, root), false);

  const {createConsoleMcpServer} = await load('mcp-console-app');
  const consoleServer = createConsoleMcpServer();
  assert.equal(typeof consoleServer.connect, 'function');
  await consoleServer.close();

  const McpServer = consoleServer.constructor;
  const {Client} = await import('@modelcontextprotocol/sdk/client/index.js');
  const {InMemoryTransport} = await import('@modelcontextprotocol/sdk/inMemory.js');
  const [left, right] = InMemoryTransport.createLinkedPair();
  const connect = McpServer.prototype.connect;
  const client = new Client({name:'offline-test',version:'1.0.0'});
  let server;
  McpServer.prototype.connect = function () { server = this; return connect.call(this, right); };
  try {
    await load('mcp-host-server');
    assert.ok(server, 'isolated MCP transport');
    await client.connect(left);
    const response = await client.callTool({name:'onebot_status',arguments:{}});
    const status = JSON.parse(response.content[0].text);
    assert.equal(status.reachable, false);
    assert.match(status.hint, /尚未连接/);
  } finally {
    McpServer.prototype.connect = connect;
    await client.close();
    await server?.close();
  }
  assert.equal(attempted, 0);
  console.log('offline checks completed');
}

if (process.argv[2] === '--check-imports' && process.env.OFFLINE_TEST93 === '1') {
  await exerciseOffline(process.cwd());
} else {
  const { test } = await import('node:test');
  test('offline external memory, search and MCP entry points use clean defaults without networking', async t => {
    const root = await mkdtemp(join(tmpdir(), 'offline93-'));
    t.after(() => rm(root, {recursive:true,force:true,maxRetries:4}));
    await mkdir(join(root, 'state'));
    await writeFile(join(root, 'config.json'), '{}');
    await writeFile(join(root, '.credentials.yaml'), 'refs: {}');
    await writeFile(join(root, 'state', 'ncm-together.json'), '{}');
    const profile = process.env.HAKIMI_IO_PROFILE;
    const args = profile ? ['--import',new URL('./profile-io86.mjs',import.meta.url).href] : [];
    args.push(import.meta.filename, '--check-imports');
    const { stdout } = await promisify(execFile)(process.execPath, args, {
      cwd:root, timeout:30000, windowsHide:true,
      env:{
        SystemRoot:process.env.SystemRoot, HOME:root, USERPROFILE:root, APPDATA:root,
        LOCALAPPDATA:root, TEMP:root, TMP:root, PATH:root, QQ_CAT_DATA_DIR:root,
        DSH_HOME:root, OFFLINE_TEST93:'1',
        ...(profile ? { HAKIMI_IO_PROFILE:resolve(profile), NODE_TEST_CONTEXT:process.env.NODE_TEST_CONTEXT } : {}),
      },
    });
    assert.match(stdout, /offline checks completed/);
  });
}
