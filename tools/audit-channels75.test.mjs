import test from 'node:test';
import assert from 'node:assert/strict';
import { once, EventEmitter } from 'node:events';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setImmediate as tick } from 'node:timers/promises';
import { HostClient } from '../.runtime-ts/sidecars/pet/lib/host-client.mjs';
import { LanguageServer } from '../.runtime-ts/sidecars/pet/lib/ls-client.mjs';
import { Monitor } from '../.runtime-ts/sidecars/pet/lib/monitor.mjs';
import { WeChatOneBotBridge } from '../.runtime-ts/sidecars/wechat-bridge/bridge.mjs';

const entry = new URL('../.runtime-ts/sidecars/wechat-bridge/bridge.mjs', import.meta.url);
const { WebSocketServer } = createRequire(entry)('ws');
const env = Object.fromEntries(['SystemRoot', 'WINDIR', 'PATH', 'TMP', 'TEMP']
  .filter(key => process.env[key]).map(key => [key, process.env[key]]));
function scratch(t) {
  const dir = mkdtempSync(join(tmpdir(), 'channels75-'));
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 3 }));
  return dir;
}

test('actual WeChat mock sidecar reconnects and retains group mapping and receipt order', { timeout: 15000 }, async t => {
  const dir = mkdtempSync(join(tmpdir(), 'channels75-'));
  const server = new WebSocketServer({ host: '127.0.0.1', port: 0 });
  await once(server, 'listening');
  const replies = [], deliveries = [], done = Promise.withResolvers();
  let opens = 0, group;
  server.on('connection', socket => {
    const epoch = ++opens;
    const send = () => socket.send(JSON.stringify({ action: 'send_group_msg', echo: epoch,
      params: { group_id: group, message: 'offline-' + epoch } }));
    socket.on('message', bytes => {
      const packet = JSON.parse(String(bytes));
      if (packet.post_type === 'message') {
        group = packet.group_id;
        deliveries.push(packet.raw_message);
        send();
      } else if (packet.sub_type === 'connect' && epoch === 2) send();
      else if (packet.echo) {
        replies.push([packet.echo, packet.status, packet.data?.message_id]);
        if (epoch === 1) socket.close();
        else done.resolve();
      }
    });
  });
  const child = spawn(process.execPath, [fileURLToPath(entry), '--mode', 'mock', '--ws-url',
    'ws://127.0.0.1:' + server.address().port, '--state-dir', dir], { env, cwd: dir, stdio: 'ignore', windowsHide: true });
  const exit = once(child, 'exit');
  t.after(async () => {
    child.kill();
    for (const socket of server.clients) socket.terminate();
    server.close();
    await exit;
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  });
  await Promise.race([done.promise, exit.then(() => { throw Error('mock exited early'); })]);
  assert.deepEqual(replies, [[1, 'ok', 10001], [2, 'ok', 10002]]);
  assert.deepEqual(deliveries, ['哈基米在微信吗']);
});

class Socket extends EventEmitter {
  readyState = 1;
  sent = [];
  send(value) { this.sent.push(JSON.parse(value)); }
  close() { this.readyState = 3; this.emit('close'); }
}
function bridgeFixture(t, driver) {
  const socket = new Socket();
  const bridge = new WeChatOneBotBridge({
    wsUrl: 'ws://127.0.0.1/unused', stateDir: scratch(t), log() {}, pollMs: 60000,
    socketFactory: () => socket, driver: { seedKnownChats: () => [['group', '群', true]], ...driver },
  });
  t.after(() => bridge.stop());
  bridge.start();
  return { socket, bridge };
}
const message = text => ({ isGroup: true, chatKey: 'group', chatName: '群', senderId: 'user', senderName: '人', text, ts: 1 });

test('a socket write failure keeps the undelivered suffix of the batch with its original IDs', async t => {
  const queue = ['a','b','c'].map(message);
  const { socket, bridge } = bridgeFixture(t, { pollIncoming: async () => queue.splice(0) });
  const original = bridge.ws.sendJson.bind(bridge.ws);
  let id;
  bridge.ws.sendJson = packet => {
    if (!id && packet.raw_message === 'b') { id = packet.message_id; return false; }
    return original(packet);
  };
  await bridge.flushOnce();
  assert.deepEqual(socket.sent.map(x => x.raw_message), ['a']);
  await bridge.flushOnce();
  await bridge.flushOnce();
  assert.deepEqual(socket.sent.map(x => x.raw_message), ['a', 'b', 'c']);
  assert.equal(socket.sent[1].message_id, id);
});

test('late poll from a stopped sidecar never enters a restarted session', async t => {
  const first = Promise.withResolvers();
  let n = 0;
  const { socket, bridge } = bridgeFixture(t, { pollIncoming: async () => ++n === 1 ? first.promise : [message('new')] });
  const forgotten = bridge.flushOnce();
  bridge.stop();
  socket.readyState = 1;
  bridge.start();
  await bridge.flushOnce();
  first.resolve([message('stale')]);
  await forgotten;
  assert.deepEqual(socket.sent.map(x => x.raw_message), ['new']);
});

test('negative driver receipts and partial delivery are not turned into successful sends', async t => {
  const partial = { partial: true, textSent: true, imageSent: false, message_id: 78 };
  const { socket, bridge } = bridgeFixture(t, { sendMessage: async (_, text) => {
    if (text === 'throw') throw Object.assign(Error('partial'), partial);
    return text === 'fail' ? { ok: false } : { ok: false, ...partial };
  } });
  const group_id = bridge.idMap.listGroups()[0].group_id;
  for (const text of ['throw', 'partial', 'fail']) {
    socket.emit('message', JSON.stringify({ action: 'send_group_msg', params: { group_id, message: text }, echo: text }), false);
    await tick();
    const reply = socket.sent.at(-1);
    assert.equal(reply.echo, text);
    assert.equal(reply.status, 'failed');
    assert.equal(reply.retcode, 1400);
    assert.deepEqual(reply.data, text === 'fail' ? null : partial);
  }
});

test('pet process reaches a synthetic loopback host, refreshes after a timeout and never replays', { timeout: 12000 }, async t => {
  const methods = [];
  const server = createServer((req, res) => {
    methods.push(req.url.split('/').at(-1));
    req.resume();
    if (methods.length === 1) return;
    res.end(JSON.stringify({ response: 'connected' }));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const client = new URL('../pet/lib/host-client.mjs', entry);
  const source = [
    'import { HostClient } from ' + JSON.stringify(client.href) + ';',
    'import assert from "node:assert/strict";',
    'let calls = 0;',
    'const ls = new HostClient(async () => { calls++; return { hostname:"127.0.0.1", port:' +
      server.address().port + ', csrf:"test-only" }; });',
    'await assert.rejects(ls.call("First", {}, 350), {code:"ETIMEDOUT"});',
    'assert.deepEqual(await ls.call("Second"), {response:"connected"});',
    'assert.equal(calls, 2);',
  ].join('\n');
  const child = spawn(process.execPath, ['--input-type=module', '-e', source], { env, windowsHide: true });
  let diagnostic = '';
  child.stderr.on('data', data => { diagnostic += data; });
  t.after(() => { child.kill(); server.close(); server.closeAllConnections(); });
  const [exit] = await once(child, 'exit');
  assert.equal(exit, 0, diagnostic);
  assert.deepEqual(methods, ['First', 'Second']);
});

test('explicit environment changes invalidate old replies, including stale failures', async () => {
  for (const fail of [false, true]) {
    const pending = Promise.withResolvers();
    const env = { ANTIGRAVITY_LS_ADDRESS: ':12123', ANTIGRAVITY_CSRF_TOKEN: 'sample' };
    const ls = new LanguageServer({ env, transport: () => pending.promise });
    const call = ls.call('Probe');
    await tick();
    env.ANTIGRAVITY_LS_ADDRESS = ':12124';
    if (fail) pending.reject(Error('old host'));
    else pending.resolve({});
    await assert.rejects(call, { code: 'client_ls_host_changed' });
  }
});

test('host change discards active task timestamps, text tails and ignored IDs', async () => {
  const monitor = new Monitor({ ls: { call: async () => ({ trajectorySummaries: {} }) },
    onEvent() {}, onFacts() {} });
  monitor.tails.set('old', { lastAgentText: 'old' });
  monitor.starts.set('old', Date.now());
  monitor.ignored.add('old');
  monitor.conversations = new Map();
  monitor.resetHost();
  assert.equal(monitor.conversations, null);
  assert.equal(monitor.starts.size + monitor.tails.size + monitor.ignored.size, 0);
  assert.equal(monitor.healthy, false);
});

test('a revoked provider endpoint is refreshed on the next explicit request', async () => {
  let resolved = 0;
  const ls = new HostClient(async () => ({ port: 3100 + ++resolved, hostname: 'localhost', csrf: 'fixture' }),
    async endpoint => {
      if (endpoint.port === 3101) throw Object.assign(Error('denied'), { status: 403 });
      return { response: 'ok' };
    });
  await assert.rejects(ls.call('Probe'), { status: 403 });
  assert.deepEqual(await ls.call('Probe'), { response: 'ok' });
  assert.equal(resolved, 2);
});

test('legacy void writes consume the full batch and thrown writes keep the same event ID', async t => {
  const queue = ['first', 'second', 'last'].map(message);
  const { bridge } = bridgeFixture(t, { pollIncoming: async () => queue.splice(0) });
  const delivered = [];
  let retryId;
  bridge.ws.sendJson = packet => {
    if (packet.raw_message === 'second' && !retryId) {
      retryId = packet.message_id;
      throw new Error('offline');
    }
    delivered.push(packet);
  };
  await bridge.flushOnce();
  assert.deepEqual(delivered.map(p => p.raw_message), ['first']);
  await bridge.flushOnce();
  assert.deepEqual(delivered.map(p => p.raw_message), ['first', 'second', 'last']);
  assert.equal(delivered[1].message_id, retryId);
});
