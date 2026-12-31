import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { runInNewContext } from 'node:vm';

const runtime = new URL('../.runtime-ts/', import.meta.url);

test('#383 config GET and save report the local grant, never a web-supplied host', async t => {
  const ROOT = await mkdtemp(join(tmpdir(), 'host-115-'));
  const env = { ...process.env };
  t.after(async () => {
    process.env = env;
    await rm(ROOT, { recursive: true, force: true });
  });
  process.env.HOME = process.env.USERPROFILE = ROOT;
  delete process.env.ANTIGRAVITY_CSRF_TOKEN;
  delete process.env.ANTIGRAVITY_LS_ADDRESS;
  const runner = await import(new URL('src/client-ls-runner.js', runtime));
  const { createConsoleAdminTransportsAndRolesRoutes } = await import(new URL('src/routes/console-admin-transports-and-roles.js', runtime));
  const cfg = { agy: { backendMode: 'auto' } };
  let file = { agy: { keep: 'preserved' } };
  const api = {
    refreshClientLsStatus: async () => ({ connected: false }),
    setBackendMode: mode => { api.backendMode = mode; }
  };
  const handler = createConsoleAdminTransportsAndRolesRoutes({
    ROOT, cfg, api, onebotHealthSnapshot: () => ({}), log() {}, safeResolveAgyBinary: () => '',
    readConfigObject: () => structuredClone(file), atomicWriteJson: (_, v) => { file = v; }, checkDsh: async () => {}
  });
  async function read(mode) {
    let result;
    const path = mode ? '/api/agy/config' : '/api/onebot/config';
    const req = { method: mode ? 'POST' : 'GET', headers: {} };
    await handler(req, {}, new URL(path, 'http://localhost'), {
      readBody: async () => ({ backendMode: mode, hostStatus: { configured: true }, csrf: 'ignored-input' }),
      sendJson: body => { result = body; }
    });
    assert.equal(result.ok, true);
    assert.equal(file.agy.keep, 'preserved');
    assert.doesNotMatch(JSON.stringify([result, file]), /ignored-input|test-grant/);
    return (mode ? result : result.agy).hostStatus;
  }
  assert.equal((await read()).source, 'none');
  assert.match((await read('auto')).hint, /未配置授权宿主/);
  process.env.ANTIGRAVITY_LS_ADDRESS = '127.0.0.1:41115';
  runner.reloadClientLsHostFromEnvironment();
  assert.equal((await read('client-ls')).source, 'invalid');
  process.env.ANTIGRAVITY_CSRF_TOKEN = 'test-grant';
  runner.reloadClientLsHostFromEnvironment();
  assert.deepEqual(await read(), runner.getClientLsHostStatus());
  assert.equal((await read('client-ls')).configured, true);
  runner.setClientLsHost(null);
  assert.equal((await read()).source, 'none');
});

test('#383 engine settings distinguish configured, reachable and explicitly selected engines', async () => {
  const nodes = new Map();
  function getElementById(id) {
    if (!nodes.has(id)) nodes.set(id, { addEventListener(type, callback) { this[type] = callback; }, get classList() { return { toggle() {}, contains: key => this.className?.split(' ').includes(key) }; }, value: '' });
    return nodes.get(id);
  }
  const ctx = { window: {}, document: { getElementById, querySelectorAll: () => [] } };
  for (const id of ['obModelSelect','obModelInput','obBaseInput','obEffortChoices','obFormat','obBudget']) ctx[id] = getElementById(id);
  for (const name of ['v5-connection-guide', 'v5-external-models']) {
    runInNewContext(await readFile(new URL('public/views/' + name + '.js', runtime), 'utf8'), ctx);
  }
  const hint = '未配置授权宿主。';
  const status = getElementById('obAgyBinStatus');
  const form = { backendMode:'client-ls', binaryExists:true, hostStatus:{ configured:false, hint } };
  ctx.renderAgyEngineBadge(form);
  assert.match(status.textContent, /未配置授权宿主/);
  assert.equal(getElementById('obCheckAgy').open, true);
  ctx.renderAgyEngineBadge({ ...form, backendMode:'auto' });
  assert.match(status.textContent, /CLI/);
  assert.match(status.textContent, /未配置授权宿主/);
  assert.equal(getElementById('obCheckAgy').open, false);
  ctx.renderAgyEngineBadge({ ...form, backendMode:'agy-cli' });
  assert.doesNotMatch(status.textContent, /未配置授权宿主/);
  ctx.renderAgyEngineBadge({ ...form, hostStatus:{ configured:true, hint:'本地服务不可用' } });
  assert.match(status.textContent, /本地服务不可用/);
  ctx.renderAgyEngineBadge({ ...form, clientLsConnected:true });
  assert.match(status.textContent, /客户端内置引擎已就绪/);
  let toast;
  Object.assign(ctx, { api: async () => ({ ...form, ok:true }), collectExternalApiFormPayload: () => ({}),
    renderExternalApiPanel(){}, renderBotAgyHomePanel(){}, loadOnboardingConfig(){}, refresh(){}, showConsoleToast(msg){ toast = msg; } });
  await getElementById('obSaveAgyBinBtn').click();
  assert.match(toast,/未配置授权宿主/);
  assert.doesNotMatch(toast,/保存生效/);
});
