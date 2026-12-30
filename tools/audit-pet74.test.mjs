import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate as tick } from 'node:timers/promises';
import { LanguageServer, discoverFromHub } from '../.runtime-ts/sidecars/pet/lib/ls-client.mjs';
import { Monitor } from '../.runtime-ts/sidecars/pet/lib/monitor.mjs';

const offline = { code: 'client_ls_host_unavailable' };
test('standalone pet waits for an explicit local host, handles malformed updates and revocation', async () => {
  const env = {};
  const calls = [];
  const ls = new LanguageServer({
    env,
    transport: async (endpoint, method) => { calls.push([endpoint.port, method]); return {}; },
  });
  assert.equal(await discoverFromHub('unused'), null);
  assert.equal(ls.status(false), 'awaiting_host');
  await assert.rejects(ls.call('Mock'), offline);
  env.ANTIGRAVITY_LS_ADDRESS = 'example.invalid:1234';
  env.ANTIGRAVITY_CSRF_TOKEN = 'synthetic-fixture';
  assert.equal(ls.status(false), 'invalid_host');
  await assert.rejects(ls.call('Mock'), /Invalid local/);
  env.ANTIGRAVITY_LS_ADDRESS = '127.0.0.1:1234';
  assert.equal(ls.status(false), 'reconnecting');
  await ls.call('Mock');
  env.ANTIGRAVITY_LS_ADDRESS = '[::1]:4321';
  await ls.call('Mock');
  delete env.ANTIGRAVITY_CSRF_TOKEN;
  await assert.rejects(ls.call('Mock'), offline);
  assert.deepEqual(calls, [[1234, 'Mock'], [4321, 'Mock']]);
});

test('explicit attachment keeps existing references and rejects stale results without replay', async () => {
  const ls = new LanguageServer({ env: {} });
  const first = Promise.withResolvers();
  let calls = 0;
  ls.attach({ call: () => first.promise });
  const pending = ls.call('Mock');
  ls.attach({ call: async () => ++calls });
  first.resolve('late');
  await assert.rejects(pending, { code: 'client_ls_host_changed' });
  assert.equal(calls, 0);
  assert.equal(await ls.call('Mock'), 1);
  ls.attach(null);
  await assert.rejects(ls.call('Mock'), offline);
  assert.equal(ls.status(true), 'awaiting_host');
});

test('monitor reconnects immediately after resume and ignores pre-stop polls', async t => {
  const ls = new LanguageServer({ env: {} });
  const events = [];
  const monitor = new Monitor({ ls, onEvent: () => {}, onFacts: facts => events.push(facts.connected) });
  monitor.onError = err => events.push(err.code);
  t.after(() => monitor.stop());
  monitor.start();
  await tick();
  assert.deepEqual(events, [offline.code]);
  const first = Promise.withResolvers();
  ls.attach({ call: () => first.promise });
  monitor.start();
  monitor.stop();
  ls.attach({ call: async () => ({ trajectorySummaries: {} }) });
  monitor.start();
  await tick();
  assert.equal(ls.status(monitor.healthy), 'connected');
  const timer = monitor.timer;
  assert.ok(timer);
  first.resolve({});
  await tick();
  assert.equal(monitor.timer, timer);
  assert.deepEqual(events, [offline.code, true]);
  monitor.stop();
  assert.equal(monitor.timer, null);
});
