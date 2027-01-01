import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdtemp, rm, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { createConsoleAdminTransportsAndRolesRoutes } from '../.runtime-ts/src/routes/console-admin-transports-and-roles.js';
import { createDeliveryCursorManager } from '../.runtime-ts/src/bridge/delivery-cursors.js';
import fs from 'node:fs';
import { atomicWriteJson } from '../.runtime-ts/src/bridge/bootstrap-fs-and-lock.js';
import childProcess from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';

function live(embedded) {
  const events = [];
  const state = { AbortController, TextDecoder, currentConsolePage: 'live',
    document: { getElementById: id => id === 'liveSessionFilter' ? { addEventListener() {} } : null },
    window: { __CAT_MCP_APP__: embedded }, safeStorageGet: () => '',
    clearTimeout, clearInterval, setInterval: () => { events.push('poll'); return 1; },
    setTimeout: () => { events.push('reconnect'); return 2; },
  };
  for (const name of ['live', 'v5-live-stream']) {
    runInNewContext(readFileSync('.runtime-ts/public/views/' + name + '.js', 'utf8'), state);
  }
  state.dispatchLiveSseFrame = (...args) => events.push(args);
  runInNewContext('liveStreamStarted = true', state);
  return { state, events };
}

test('leaving embedded live during status refresh does not restart polling', async () => {
  const { state, events } = live(true);
  delete state.AbortController;
  const pending = Promise.withResolvers();
  state.refreshLiveStatus = () => pending.promise;
  const connection = state.connectLiveStream();
  state.teardownLiveStream();
  pending.resolve();
  await connection;
  assert.deepEqual(events, []);
});

test('live releases a pending reader and ignores late frames after teardown', async () => {
  const { state, events } = live(false);
  const pending = Promise.withResolvers();
  const started = Promise.withResolvers();
  let released = 0, cancelled = 0;
  state.window.fetch = async () => ({ ok: true, body: { getReader: () => ({
    read() { if (this.reading) return { done: true }; this.reading = true; started.resolve(); return pending.promise; },
    async cancel() { cancelled++; },
    releaseLock() { released++; },
  }) } });
  const connection = state.connectLiveStream();
  await started.promise;
  state.teardownLiveStream();
  pending.resolve({ value: new TextEncoder().encode('data: late\n\n'), done: false });
  await connection;
  assert.deepEqual(events, []);
  assert.equal(cancelled, 1);
  assert.equal(released, 1);
});

test('replay folds tool receipts once per turn and respects outer sequence numbers', () => {
  const manager = createDeliveryCursorManager({ stateDir: '.', readJsonSafe: () => null, isSendToolName: n => n === 'send' });
  const start = turn => ({ type: 'turn/start', data: { turn } });
  const end = turn => ({ type: 'turn/end', data: { turn, reason: { kind: 'completed' } } });
  const call = { type: 'tool/call', data: { name: 'send', callId: 'c' } };
  const result = isError => ({ type: 'tool/result', data: { message: { source: { callId: 'c' }, content: [{ isError }] } } });
  const turns = manager.completedTurnsFromRecords([start(1), call, result(true), result(false),
    { type: 'event', seq: 14, event: { ...end(1), seq: 1 } }, start(2), call, result(false), end(2),
    start(3), result(false), end(3), start(4)]);
  assert.deepEqual(turns.map(t => t.sendToolSucceeded), [false, true, false]);
  assert.equal(turns[0].endSeq, 14);
});

async function modeFixture(t, writer) {
  const root = await mkdtemp(join(tmpdir(), 'mode-policy-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const file = join(root, 'mode.json');
  const replies = [];
  const ctx = { STATE_DIR: root, cfg: {}, currentMode: 'chat', closedAgentPreset: 'original',
    normalizeModeInput: m => m, reconcileSessionPolicies() {}, log() {}, unwrap: x => x,
    api: { settings: { update: async () => ({}) } },
    atomicWriteJson: writer, readJsonSafe() { throw Error('unexpected sync read'); } };
  const route = createConsoleAdminTransportsAndRolesRoutes(ctx);
  const post = body => route({ method: 'POST', headers: {} }, {}, new URL('http://localhost/api/mode'), {
    readBody: async () => ({ mode: 'chat', ...body }), sendJson: data => replies.push(data),
  });
  return { ctx, post, file, replies };
}

test('mode updates serialize read-modify-write and publish only after commit', async t => {
  const gate = Promise.withResolvers();
  const writes = [];
  const writer = Object.assign(() => assert.fail('sync writer'), { async: async (file, data) => {
    writes.push(data.closedAgentPreset);
    await gate.promise;
    await writeFile(file, JSON.stringify(data));
  } });
  const { post, ctx, replies, file } = await modeFixture(t, writer);
  await writeFile(file, '\uFEFF{"closedAgentPreset":"prior"}');
  gate.resolve();
  await post({});
  assert.equal(replies[0].closedAgentPreset, 'prior');
  const pending = Promise.withResolvers();
  const saved = writer.async;
  writer.async = async (...args) => { await pending.promise; await saved(...args); };
  const a = post({ closedAgentPreset: 'new' });
  const b = post({});
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(ctx.closedAgentPreset, 'prior');
  assert.equal(replies.length, 1);
  pending.resolve();
  await Promise.all([a, b]);
  assert.deepEqual(writes, ['prior', 'new', 'new']);
  assert.equal(JSON.parse(await readFile(file, 'utf8')).closedAgentPreset, 'new');
});

test('mode write failure leaves runtime intact and releases the next update', async t => {
  const writer = Object.assign(() => assert.fail('sync writer'), { async: async () => { throw Error('disk full'); } });
  const { post, ctx, replies } = await modeFixture(t, writer);
  await assert.rejects(post({ closedAgentPreset: 'bad' }), /disk full/);
  assert.equal(ctx.closedAgentPreset, 'original');
  assert.deepEqual(replies, []);
  writer.async = async () => {};
  await post({ closedAgentPreset: 'good' });
  assert.equal(ctx.closedAgentPreset, 'good');
});

test('mode route retries a busy file asynchronously while the event loop continues', async t => {
  const { post, ctx, file, replies } = await modeFixture(t, atomicWriteJson);
  const rename = fs.promises.rename.bind(fs.promises);
  let attempts = 0;
  t.mock.method(fs.promises, 'rename', async (src, to) => {
    if (to === file && ++attempts % 4 !== 0) throw Object.assign(Error('busy'), { code: 'EBUSY' });
    return rename(src, to);
  });
  const ticks = [performance.now()];
  const timer = setInterval(() => ticks.push(performance.now()), 10);
  try {
    const pending = post({ closedAgentPreset: 'committed' });
    await new Promise(resolve => setTimeout(resolve, 55));
    assert.equal(ctx.closedAgentPreset, 'original');
    assert.equal(replies.length, 0);
    await pending;
    // Collect several retry cycles so a short Windows sample has a distinct p95 and maximum.
    for (let i = 0; i < 3; i++) await post({});
    ticks.push(performance.now());
    const gaps = ticks.slice(1).map((v,i) => v - ticks[i]).sort((a,b) => a-b);
    const pct = p => gaps[Math.ceil(p * gaps.length) - 1];
    t.diagnostic(JSON.stringify({ attempts, p95: pct(.95), p99: pct(.99), max: pct(1) }));
    assert.ok(pct(.95) <= 20 && pct(.99) <= 50 && pct(1) <= 100);
    assert.equal(attempts, 16);
    assert.equal(JSON.parse(await readFile(file, 'utf8')).closedAgentPreset, 'committed');
    assert.equal(replies[0].ok, true);
  } finally {
    clearInterval(timer);
  }
});

test('legacy mode writer keeps its injected storage and skips reads for explicit presets', async t => {
  const saved = [];
  const { post, ctx } = await modeFixture(t, (_, data) => saved.push(data.closedAgentPreset));
  await post({ closedAgentPreset: '' });
  ctx.readJsonSafe = () => ({ closedAgentPreset: 'legacy' });
  await post({});
  assert.deepEqual(saved, ['', 'legacy']);
});

test('WeChat environment probe is opt-in on status and guarded on both routes', async t => {
  const calls = [];
  const probe = t.mock.method(childProcess, 'execFile', (bin, args, opts, cb) => {
    assert.equal(args[1], '--check-env');
    assert.equal(opts.timeout, 7000);
    calls.push(bin);
    cb(null, '{"ok":true,"synthetic":true}');
  });
  syncBuiltinESMExports();
  t.after(() => { probe.mock.restore(); syncBuiltinESMExports(); });
  const route = createConsoleAdminTransportsAndRolesRoutes({ ROOT: tmpdir(), cfg: {} });
  async function get(path, headers = {}) {
    let result;
    await route({ method: 'GET', headers }, {}, new URL(path, 'http://localhost'), {
      sendJson: (data, status = 200) => { result = { data, status }; },
    });
    return result;
  }
  assert.equal((await get('/api/wechat/status')).data.env, null);
  const routes = ['/api/wechat/status?probeEnv=1', '/api/onebot/launcher/wechat-info'];
  for (const path of routes) assert.equal((await get(path, { 'x-agent-call': '1' })).status, 403);
  assert.equal(calls.length, 0);
  for (const path of routes) assert.equal((await get(path)).data.env.synthetic, true);
  assert.equal(calls.length, 2);
});

test('live joins split SSE frames, releases the reader on EOF and schedules one reconnect', async () => {
  const { state, events } = live(false);
  let released = 0;
  const chunks = ['event: row\r\ndata: fir', 'st\r\ndata: second\r\n\r\n'];
  state.window.fetch = async () => ({ ok: true, body: { getReader: () => ({
    async read() { return chunks.length ? { value: new TextEncoder().encode(chunks.shift()) } : { done: true }; },
    releaseLock() { released++; },
  }) } });
  await state.connectLiveStream();
  assert.equal(released, 1);
  assert.deepEqual(events, [['row', 'first\nsecond'], 'reconnect']);
});

test('WeChat launcher changes follow a committed configuration and retain disabled state', async () => {
  const calls = [];
  let running = true;
  const ctx = {
    ROOT: tmpdir(), cfg: { wechat: { enabled: true, watch: 'a' } }, log() {},
    readConfigObject: () => ({ keep: 1 }),
    atomicWriteJson: (_, value) => { assert.equal(value.keep, 1); calls.push('write'); },
    wechatLauncher: {
      getStatus: () => ({ running }), getLogs: () => [],
      restart: async () => { calls.push('restart'); },
      stop: async () => { calls.push('stop'); running = false; },
    },
  };
  const route = createConsoleAdminTransportsAndRolesRoutes(ctx);
  async function save(config) {
    let reply;
    await route({ method: 'POST', headers: {} }, {}, new URL('http://localhost/api/wechat/config'), {
      readBody: async () => ({ config }), sendJson: data => { reply = data; },
    });
    return reply;
  }
  assert.equal((await save({ watch: 'a' })).restarted, false);
  assert.equal((await save({ watch: 'b' })).restarted, true);
  assert.equal((await save({ enabled: false })).status.running, false);
  assert.equal((await save({ watch: 'c' })).restarted, false);
  ctx.atomicWriteJson = () => { throw Error('disk full'); };
  await assert.rejects(save({ enabled: true }), /disk full/);
  assert.equal(ctx.cfg.wechat.enabled, false);
  assert.deepEqual(calls, ['write', 'write', 'restart', 'write', 'stop', 'write']);
});

test('a delayed settings response cannot publish an older mode over a newer one', async t => {
  const { ctx, post, replies, file } = await modeFixture(t, atomicWriteJson);
  const entered = Promise.withResolvers(), release = Promise.withResolvers();
  const calls = [];
  ctx.api.settings.update = async ({patch}) => {
    calls.push(patch.mode);
    if (patch.mode === 'closed') { entered.resolve(); await release.promise; }
    return {};
  };
  const first = post({mode: 'closed', closedAgentPreset: 'night'});
  await entered.promise;
  const second = post({mode: 'chat', closedAgentPreset: 'day'});
  try {
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(calls, ['closed']);
    assert.equal(ctx.closedAgentPreset, 'original');
  } finally {
    release.resolve();
    await Promise.all([first, second]);
  }
  assert.deepEqual(replies.map(r => r.mode), ['closed', 'chat']);
  assert.equal(ctx.currentMode, 'chat');
  assert.equal(ctx.closedAgentPreset, 'day');
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), {mode:'chat', closedAgentPreset:'day'});
});

test('mode read failure protects malformed settings when inheriting a preset', async t => {
  const { ctx, post, replies, file } = await modeFixture(t, atomicWriteJson);
  await writeFile(file, '{"closedAgentPreset":');
  await assert.rejects(post({mode:'closed'}));
  assert.equal(await readFile(file, 'utf8'), '{"closedAgentPreset":');
  assert.equal(ctx.closedAgentPreset, 'original');
  assert.deepEqual(replies, []);
  await writeFile(file, '{"closedAgentPreset":"restored"}');
  await post({});
  assert.equal(ctx.closedAgentPreset, 'restored');
});
