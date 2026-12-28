import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import * as homes from '../core/v5/agy-home-runtime.js';
import * as speech from '../core/v5/tts-core.js';
import { HostClient, fromHost, PetRpcError } from '../sidecars/pet/lib/host-client.mjs';

test('AGY isolated launch environments preserve desktop settings, data paths and platform overrides', async (t) => {
  const baseline: typeof homes = await import(
    pathToFileURL(resolve('compat/src/agy/bot-home-isolation.js')).href
  );
  const dir = mkdtempSync(join(tmpdir(), 'hp-home-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const dataDir = join(dir, 'data');
  const home = join(dir, '独立 home');
  for (const platform of ['linux', 'darwin', 'win32'] as const) {
    for (const botAgyHome of [
      home,
      { enabled: false, effectiveHome: home },
      { enabled: true, effectiveHome: home },
    ]) {
      const baseEnv = { HOME: dir, QQ_CAT_CODE_DIR: 'example-code', agy_cli_disable_auto_update: '0' };
      const options = {
        baseEnv,
        botAgyHome,
        dataDir,
        platform,
        boundKey: 'qq:private:42',
        mcpProfile: 'full',
        injectSystemProxy: false,
      };
      const expected = baseline.buildAgyCliEnv(options);
      const actual = homes.buildAgyCliEnv(options);
      assert.deepEqual(actual, expected);
      assert.equal(baseEnv.HOME, dir);
      assert.ok(!('BOT_AGY_HOME' in baseEnv));
      assert.notEqual(actual, baseEnv);
    }
    const login = { platform, binaryPath: join(dir, 'app install', 'agy'), botAgyHome: home };
    const command = homes.buildIsolatedAgyLoginCommand(login);
    assert.equal(command, baseline.buildIsolatedAgyLoginCommand(login));
    if (platform === 'win32')
      assert.deepEqual(
        homes.buildWindowsDetachedLoginSpawnSpec(command),
        baseline.buildWindowsDetachedLoginSpawnSpec(command),
      );
  }
});
test('pet host transport sends UTF-8 requests, supports Connect errors, malformed JSON and timeouts', async (t) => {
  const requests: unknown[] = [];
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const raw of req) chunks.push(raw);
    const body = Buffer.concat(chunks);
    requests.push([
      req.method,
      req.headers['connect-protocol-version'],
      Number(req.headers['content-length']) === body.length,
      JSON.parse(body.toString()),
    ]);
    switch (req.url?.split('/').at(-1)) {
      case 'Reject':
        res.writeHead(429).end(JSON.stringify({ code: 'resource_exhausted', message: 'sample quota' }));
        return;
      case 'Broken':
        res.end('{invalid');
        return;
      case 'Wait':
        return;
      case 'Empty':
        res.end();
        return;
      default:
        res.end(JSON.stringify({ response: '收到' }));
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  assert.equal(fromHost({}), null);
  const ls = fromHost({
    ANTIGRAVITY_LS_ADDRESS: '127.0.0.1:' + address.port,
    ANTIGRAVITY_CSRF_TOKEN: 'test-fixture',
  });
  assert.ok(ls);
  assert.equal((await ls.call('GetModelResponse', { prompt: '你好 😺' })).response, '收到');
  assert.deepEqual(requests[0], ['POST', '1', true, { prompt: '你好 😺' }]);
  assert.deepEqual(await ls.call('Empty'), {});
  await assert.rejects(
    ls.call('Reject'),
    (error) =>
      error instanceof PetRpcError &&
      error.status === 429 &&
      error.code === 'resource_exhausted' &&
      error.detail === 'sample quota',
  );
  await assert.rejects(ls.call('Broken'), /malformed JSON/);
  await assert.rejects(ls.call('Wait', {}, 100), /timed out/);
  assert.equal(JSON.stringify(ls).includes('test-fixture'), false);
});

test('concurrent pet requests share a connection refresh and never replay a failed call', async () => {
  let resolutions = 0,
    calls = 0;
  const ls = new HostClient(
    async () => ({ hostname: '127.0.0.1', port: ++resolutions, csrf: 'fixture' }),
    async (endpoint) => {
      calls++;
      if (endpoint.port === 1) throw Object.assign(new Error('reset'), { code: 'ECONNRESET' });
      return { response: 'ok' };
    },
  );
  const failures = await Promise.allSettled([
    ls.call('GetModelResponse'),
    ls.call('RetrieveUserQuotaSummary'),
  ]);
  assert.ok(failures.every((f) => f.status === 'rejected'));
  assert.equal(resolutions, 1);
  assert.equal((await ls.call('GetModelResponse')).response, 'ok');
  assert.equal(resolutions, 2);
  assert.equal(calls, 3);
});

test('speech transport preserves role options, shares work and isolates audio by provider', async (t) => {
  const cacheDir = mkdtempSync(join(tmpdir(), 'hp-edge-'));
  t.after(() => rmSync(cacheDir, { recursive: true, force: true }));
  const cfg = {
    engine: 'edge',
    voice: 'zh-CN-XiaoxiaoNeural',
    rate: '+5%',
    pitch: '+3Hz',
    fallbackToSystem: false,
  };
  const audio = Buffer.from('RIFF\x04\x00\x00\x00WAVE');
  let calls = 0;
  const edgeProvider: speech.EdgeSpeechProvider = async ({ text, voice, signal, rate, pitch }) => {
    calls++;
    assert.equal(text, '好呀');
    assert.equal(voice, cfg.voice);
    assert.equal(rate, cfg.rate);
    assert.equal(pitch, cfg.pitch);
    assert.equal(signal.aborted, false);
    return audio;
  };
  const request = { text: '好呀', cacheDir, config: cfg, edgeProvider };
  const pair = await Promise.all([speech.synthesizeSpeech(request), speech.synthesizeSpeech(request)]);
  for (const item of pair) assert.deepEqual(readFileSync(item.filePath), audio);
  await speech.synthesizeSpeech(request);
  assert.equal(calls, 1);
  await assert.rejects(
    speech.synthesizeSpeech({
      ...request,
      edgeProvider: async () => Buffer.from('<html>invalid</html>'),
    }),
    /音频/,
  );
  const stop = new AbortController();
  const pending = speech.synthesizeSpeech({
    ...request,
    signal: stop.signal,
    edgeProvider: async () => {
      queueMicrotask(() => stop.abort(new Error('sample stop')));
      return new Promise<Uint8Array>(() => {});
    },
  });
  await assert.rejects(pending, /sample stop/);
});

test('pet entry accepts only host-supplied connections and stays offline without them', async () => {
  const { LanguageServer, discoverFromHub } = await import('../sidecars/pet/lib/ls-client.mjs');
  assert.equal(await discoverFromHub('unused', []), null);
  const offline = new LanguageServer({ env: {} });
  await assert.rejects(offline.call('RetrieveUserQuotaSummary'), { code: 'client_ls_host_unavailable' });
  let opened = 0;
  const online = new LanguageServer({
    env: {},
    discoverFn: async () => {
      opened++;
      return { hostname: '127.0.0.1', port: 3030, csrf: 'fixture' };
    },
    transport: async (ep, method, body, ms) => ({ response: [ep.port, method, body, ms] }),
  });
  const [a, b] = await Promise.all([
    online.call('FakeLocal', { detail: true }, 543),
    online.call('FakeLocal'),
  ]);
  assert.equal(opened, 1);
  assert.deepEqual(a.response, [3030, 'FakeLocal', { detail: true }, 543]);
  assert.deepEqual(b.response, [3030, 'FakeLocal', {}, 12000]);
});

test('isolated AGY status supports host attestation, rejects invalid targets and never writes on failure', async (t) => {
  const api = await import('../core/agy/bot-home-isolation.js');
  const { readdirSync } = await import('node:fs');
  const home = mkdtempSync(join(tmpdir(), 'hp-isolated-status-'));
  t.after(() => {
    api.setAgyLoginStatusProvider(null);
    rmSync(home, { recursive: true, force: true });
  });
  const inspect = () => api.inspectBotAgyHomeCredentials(home);
  assert.equal(inspect().hasCredentials, false);
  api.setAgyLoginStatusProvider((path) => path === home);
  assert.equal(inspect().requiresInteractiveLogin, false);
  assert.equal(inspect().hasCredentials, true);
  assert.deepEqual(inspect().credentialFiles, []);
  api.setAgyLoginStatusProvider(() => {
    throw Error('unavailable');
  });
  assert.equal(inspect().requiresInteractiveLogin, true);
  assert.equal(inspect().hasCredentials, false);
  const result = api.syncBotAgyHomeCredentials({ targetHomeDir: '' });
  assert.equal(result.ok, false);
  assert.deepEqual(readdirSync(home), []);
});


test('isolated home warns about existing extensions independently from login', async t => {
  const { inspectBotAgyHomeCredentials } = await import('../core/agy/bot-home-isolation.js');
  const { mkdirSync, writeFileSync } = await import('node:fs');
  const dir = mkdtempSync(join(tmpdir(), 'hp-extensions-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const plugins = join(dir, '.gemini', 'config', 'plugins');
  mkdirSync(plugins, {recursive:true});
  const status = () => inspectBotAgyHomeCredentials(dir);
  assert.equal(status().hasThirdPartyPluginsOrHooks, false);
  mkdirSync(join(plugins,'example'));
  assert.equal(status().hasThirdPartyPluginsOrHooks, true);
  rmSync(join(plugins, 'example'), {recursive:true});
  writeFileSync(join(dir, '.gemini','hooks.json'),'{}');
  assert.equal(status().hasThirdPartyPluginsOrHooks, true);
  assert.equal(status().hasCredentials, false);
});
