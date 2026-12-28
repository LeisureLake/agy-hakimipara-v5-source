import { runInNewContext } from 'node:vm';
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, existsSync, utimesSync, mkdtempSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { EventEmitter, once } from 'node:events';
import type { IncomingMessage } from 'node:http';
import { createRequire } from 'node:module';
import { setImmediate as nextTurn } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import {
  WinUiaDriver,
  MacAxDriver,
  WeChatIdMap,
  WeChatOneBotBridge,
  MockWeChatDriver,
  checkNativeEnvironment,
  parseOneBotMessage,
  readPlainImage,
  parseCliArgs,
  type BridgeSocket,
  type Chat,
  type Incoming,
  type Driver,
} from '../core/v5/wechat-bridge.js';

function scratch(t: TestContext) {
  const dir = mkdtempSync(resolve('.wx5-unit-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

type Receipt = { message_id: number };
type Event = {
  meta_event_type?: string;
  message_type?: string;
  raw_message?: string;
  group_id?: number;
  user_id?: number;
  data?: Receipt;
  status?: string;
  echo?: unknown;
  retcode?: number;
  message?: Array<{ type: string; data: Record<string, string> }>;
};
class MockSocket extends EventEmitter implements BridgeSocket {
  readyState = 0;
  events: Event[] = [];
  send(raw: string) {
    this.events.push(JSON.parse(raw));
  }
  open() {
    this.readyState = 1;
    this.emit('open');
  }
  receive(body: object) {
    this.emit('message', JSON.stringify(body), false);
  }
  close() {
    this.readyState = 3;
    this.emit('close');
  }
}
test('WeChat 5.0 preserves old ID mappings, user-specific fields and separate group/private scopes', async (t) => {
  const dir = scratch(t),
    file = resolve(dir, 'wechat-id-map.json');
  const old: { WeChatIdMap: typeof WeChatIdMap; parseOneBotMessage: typeof parseOneBotMessage } =
    await import(pathToFileURL(resolve('compat', 'sidecars/wechat-bridge/bridge.mjs')).href);
  const oldIds = new old.WeChatIdMap(file);
  const g = oldIds.toNumeric('room', '群聊', { isGroup: true }),
    p = oldIds.toNumeric('room', '朋友');
  const current = new WeChatIdMap(file);
  assert.deepEqual(current.listGroups(), oldIds.listGroups());
  assert.deepEqual(current.listFriends(), oldIds.listFriends());
  assert.equal(current.toNumeric('room', '群聊新名称', { isGroup: true }), g);
  assert.equal(current.toNumeric('room', '朋友'), p);
  assert.equal(new old.WeChatIdMap(file).fromNumeric(g)?.name, '群聊新名称');
  writeFileSync(
    file,
    JSON.stringify({
      entries: { 'p:member': { id: p, key: 'member', name: '成员', remark: '别名', is_group: false } },
      custom: 'keep',
    }),
  );
  const custom = new WeChatIdMap(file);
  assert.ok(custom.toNumeric('sample', '新增') > p);
  const raw = readFileSync(file, 'utf8');
  assert.match(raw, /别名/);
  assert.match(raw, /keep/);
  writeFileSync(file, '{invalid');
  assert.throws(() => new WeChatIdMap(file), /未覆盖/);
  assert.equal(readFileSync(file, 'utf8'), '{invalid');
  const messages = [
    '[CQ:at,qq=all]大家好',
    '[CQ:at,qq=22,name=小李]&#91;提醒&#93;',
    [
      { type: 'record', data: { text: '继续' } },
      { type: 'at', data: { name: 'Alex' } },
    ],
    [{ type: 'image', data: { file: 'base64://R0lGODlh' } }],
  ];
  for (const input of messages)
    assert.deepEqual(parseOneBotMessage(input, dir), old.parseOneBotMessage(input, dir));
});

test('WeChat 5.0 exchanges lifecycle, text, mention, acknowledgment and failure frames entirely in memory', async (t) => {
  const stateDir = scratch(t);
  const socket = new MockSocket();
  const driver = new MockWeChatDriver();
  const bridge = new WeChatOneBotBridge({
    driver,
    stateDir,
    wsUrl: 'ws://localhost/unused',
    pollMs: 60000,
    log: () => {},
    socketFactory: (_url, opts) => {
      assert.equal(opts.headers['X-Client-Role'], 'Universal');
      assert.equal(opts.headers['X-Self-ID'], '990000001');
      return socket;
    },
  });
  t.after(() => bridge.stop());
  bridge.start();
  bridge.start();
  socket.open();
  await nextTurn();
  assert.equal(socket.events[0]?.meta_event_type, 'lifecycle');
  const group = socket.events[1]!;
  assert.equal(group.message_type, 'group');
  assert.equal(group.raw_message, '哈基米在微信吗');
  assert.equal(group.group_id, bridge.idMap.listGroups()[0]?.group_id);
  socket.receive({
    action: 'send_group_msg',
    params: { group_id: group.group_id, message: '已读' },
    echo: { id: 3 },
  });
  await nextTurn();
  assert.deepEqual(socket.events.at(-1), {
    status: 'ok',
    retcode: 0,
    data: { message_id: 10001 },
    echo: { id: 3 },
  });
  socket.receive({
    action: 'send_private_msg',
    params: { user_id: 1, message: '无映射' },
    echo: 'error',
  });
  await nextTurn();
  assert.equal(socket.events.at(-1)?.retcode, 1400);
  assert.equal(socket.events.at(-1)?.echo, 'error');
  driver.queue.push({
    chatKey: 'wx_group_demo',
    chatName: '测试微信群',
    senderId: 'wxid_alice',
    senderName: 'Alice',
    text: '@微信哈基米 明天见',
    ts: 20,
    isGroup: true,
  });
  await Promise.all([bridge.flushOnce(), bridge.flushOnce()]);
  assert.equal(socket.events.length, 5);
  assert.equal(socket.events.at(-1)?.message?.[0]?.type, 'at');
  bridge.stop();
  assert.equal(bridge.ws.connected, false);
});

test('WeChat 5.0 only exposes incoming media through an authorized reader, retaining text on a miss', async (t) => {
  const stateDir = scratch(t),
    socket = new MockSocket();
  const base: Incoming = {
    chatKey: 'room',
    chatName: '测试',
    isGroup: false,
    senderId: 'alice',
    senderName: 'Alice',
    text: '[图片]',
    isImageLike: true,
    ts: 1,
  };
  const pending = [base, { ...base, text: '说明 [图片]', ts: 2 }];
  const driver: Driver = {
    pollIncoming: async () => pending.splice(0),
    sendMessage: async () => {
      throw Error('unexpected send');
    },
  };
  const bridge = new WeChatOneBotBridge({
    stateDir,
    driver,
    log: () => {},
    wsUrl: 'ws://localhost/unused',
    socketFactory: () => socket,
    readMedia: async (msg) => (msg.ts === 2 ? Buffer.from('sample') : null),
  });
  t.after(() => bridge.stop());
  bridge.start();
  socket.open();
  await nextTurn();
  assert.equal(socket.events[1]?.message?.[0]?.data.text, '[图片]');
  assert.equal(socket.events[2]?.message?.[0]?.data.text, '说明');
  const file = socket.events[2]?.message?.[1]?.data.file;
  assert.ok(file);
  assert.deepEqual(await bridge.handleAction({ action: 'get_image', params: { file } }), {
    file,
    base64: 'base64://c2FtcGxl',
  });
  bridge.stop();
  await assert.rejects(bridge.handleAction({ action: 'get_image', params: { file } }), /缓存/);
});

test('Windows mock ignores startup history and own echoes, keeping the next identical reply', async () => {
  const seen: Chat[] = [];
  const sent: string[] = [];
  const row = {
    source: 'session',
    chatName: '好友',
    chatKey: 'main:22|好友',
    senderName: '好友',
    text: '旧消息',
    rawSummary: '好友|旧消息|',
  };
  const driver = new WinUiaDriver({
    execFileFn: async () => JSON.stringify([row]),
    sendRunner: async (input) => {
      sent.push(input.text);
      return { ok: true, message_id: 77 };
    },
    onDiscoveredChats: (chats) => seen.push(...chats),
  });
  assert.deepEqual(await driver.pollIncoming(), []);
  assert.equal(seen[0]?.chatKey, row.chatKey);
  await driver.sendMessage('好友', '收到', [], { chatKey: row.chatKey });
  row.text = '收到';
  row.rawSummary = '好友|收到|1';
  assert.deepEqual(await driver.pollIncoming(), []);
  row.rawSummary = '好友|收到|2';
  assert.equal((await driver.pollIncoming())[0]?.text, '收到');
  row.rawSummary = '好友|收到|';
  assert.deepEqual(await driver.pollIncoming(), []);
  assert.deepEqual(sent, ['收到']);
});

test('Windows mock serializes sends and preserves the partial-text receipt after an image failure', async () => {
  const order: string[] = [];
  const driver = new WinUiaDriver({
    sendRunner: async ({ text }) => {
      order.push(text + ' started');
      await nextTurn();
      order.push(text + ' finished');
      return text === 'A'
        ? { ok: false, partial: true, textSent: true, message_id: 10 }
        : { ok: true, message_id: 11 };
    },
  });
  const first = driver.sendMessage('测试', 'A', ['mock.png']);
  const second = driver.sendMessage('测试', 'B');
  await assert.rejects(first, { message_id: 10, partial: true, textSent: true, imageSent: false });
  assert.equal((await second).message_id, 11);
  assert.deepEqual(order, ['A started', 'A finished', 'B started', 'B finished']);
});

test('macOS mock only reports new visible text and routes sends to the injected runner', async () => {
  const discoveries: Chat[] = [];
  const rows = ['旧消息'];
  const commands: string[][] = [];
  const driver = new MacAxDriver({
    execFileFn: async (_bin, args) => {
      commands.push(args);
      return JSON.stringify({ window: '群聊（3）', items: rows, sessions: ['Alice'] });
    },
    onDiscoveredChats: (chats) => discoveries.push(...chats),
  });
  assert.deepEqual(await driver.pollIncoming(), []);
  assert.equal(discoveries.length, 2);
  rows.push('新消息');
  assert.equal((await driver.pollIncoming())[0]?.text, '新消息');
  await driver.sendMessage('群聊', '确认');
  rows.push('确认');
  assert.deepEqual(await driver.pollIncoming(), []);
  assert.ok(commands.some((c) => c[1] === 'send' && c[2] === '群聊'));
  assert.equal(parseCliArgs(['--mode', 'mock', '--check-env'], {}).mode, 'mock');
  assert.equal((await checkNativeEnvironment('mock')).nativeReady, true);
});

interface LoopbackPeer extends EventEmitter {
  send(frame: string): void;
  terminate(): void;
}
interface LoopbackServer extends EventEmitter {
  address(): { port: number };
  close(cb: () => void): void;
  clients: Set<LoopbackPeer>;
}

test(
  'packaged WeChat sidecar completes a reverse WebSocket handshake, mock delivery and close on loopback',
  { timeout: 8000 },
  async (t) => {
    const stateDir = scratch(t);
    const entry = resolve('.runtime', 'src', 'v5', 'wechat-bridge.js');
    const runtime: typeof import('../core/v5/wechat-bridge.js') = await import(pathToFileURL(entry).href);
    const {
      WebSocketServer,
    }: { WebSocketServer: new (opts: { host: string; port: number; path: string }) => LoopbackServer } =
      createRequire(entry)('ws');
    const server = new WebSocketServer({ host: '127.0.0.1', port: 0, path: '/onebot/v11/wechat' });
    t.after(async () => {
      for (const socket of server.clients) socket.terminate();
      await new Promise<void>((resolve) => server.close(resolve));
    });
    const signal = AbortSignal.timeout(5000);
    await once(server, 'listening', { signal });
    const wsUrl = 'ws://127.0.0.1:' + server.address().port + '/onebot/v11/wechat';
    const driver = new runtime.MockWeChatDriver();
    const bridge = new runtime.WeChatOneBotBridge({
      driver,
      wsUrl,
      stateDir,
      log: () => {},
      pollMs: 60000,
    });
    t.after(() => bridge.stop());
    const trace: Event[] = [];
    const events = new EventEmitter();
    const connected = once(server, 'connection', { signal });
    const receipt = once(events, 'receipt', { signal });
    server.once('connection', (socket: LoopbackPeer) => {
      socket.on('message', (raw: Buffer) => {
        const frame: Event = JSON.parse(raw.toString('utf8'));
        trace.push(frame);
        if (frame.message_type === 'group') {
          socket.send(
            JSON.stringify({
              action: 'send_group_msg',
              params: {
                group_id: frame.group_id,
                message: [{ type: 'text', data: { text: '模拟消息' } }],
              },
              echo: 'local-ack',
            }),
          );
        }
        if (frame.echo === 'local-ack') events.emit('receipt');
      });
    });
    bridge.start();
    const [[peer, request]] = (await Promise.all([connected, receipt])) as [
      [LoopbackPeer, IncomingMessage],
      unknown[],
    ];
    assert.equal(request.headers['x-self-id'], '990000001');
    assert.equal(request.headers['x-client-role'], 'Universal');
    assert.equal(trace[0]?.meta_event_type, 'lifecycle');
    assert.equal(trace[1]?.message_type, 'group');
    assert.equal(trace[1]?.raw_message, '哈基米在微信吗');
    assert.deepEqual(trace[2], {
      status: 'ok',
      retcode: 0,
      data: { message_id: 10001 },
      echo: 'local-ack',
    });
    assert.equal(bridge.ws.connected, true);
    const closed = once(peer, 'close', { signal });
    bridge.stop();
    await closed;
    assert.equal(bridge.ws.connected, false);
    assert.equal(driver.seq, 10001);
  },
);

test('packaged WeChat settings retain unsaved selection during refresh and send explicit opt-in and opt-out', async () => {
  class Element {
    id = '';
    checked = false;
    disabled = false;
    value = '';
    children: Element[] = [];
    closest() {
      return list;
    }
    append(...items: Element[]) {
      this.children.push(...items);
      for (const item of items) if (item.id) nodes.set(item.id, item);
    }
  }
  const list = new Element();
  const nodes = new Map<string, Element>([['wxDualAutoStart', new Element()]]);
  const document = {
    createElement: () => new Element(),
    getElementById: (id: string) => nodes.get(id) ?? null,
  };
  const selections: (string | undefined)[] = [];
  let legacyDesktopAvailable = true;
  const api = async (path: string, method: string, body: { config: { desktopBridge?: string } }) => {
    assert.equal(path, '/api/wechat/config');
    assert.equal(method, 'POST');
    selections.push(body.config.desktopBridge);
    return { ok: true, config: body.config, legacyDesktopAvailable };
  };
  const source = readFileSync(resolve('.runtime', 'public', 'views', 'onboarding-wechat.js'), 'utf8');
  const ui: {
    renderWechatDualPanel(data: object, opts?: { fillForm: boolean }): void;
    saveWechatDualConfig(options: { silent: boolean }): Promise<boolean>;
  } = runInNewContext(source + '\n;({renderWechatDualPanel,saveWechatDualConfig})', {
    document,
    api,
    wxDualFormLoaded: false,
  });
  ui.renderWechatDualPanel({ config: {} });
  const control = nodes.get('wxDesktopBridgeTs');
  assert.ok(control);
  assert.equal(control.checked, false);
  control.checked = true;
  ui.renderWechatDualPanel({ config: {} });
  assert.equal(control.checked, true);
  assert.equal(await ui.saveWechatDualConfig({ silent: true }), true);
  assert.equal(control.checked, true);
  control.checked = false;
  assert.equal(await ui.saveWechatDualConfig({ silent: true }), true);
  assert.deepEqual(selections, ['typescript', 'legacy']);
  legacyDesktopAvailable = false;
  ui.renderWechatDualPanel({ config: {}, legacyDesktopAvailable }, { fillForm: true });
  assert.equal(control.checked, true);
  assert.equal(control.disabled, true);
  assert.equal(await ui.saveWechatDualConfig({ silent: true }), true);
  assert.equal(selections.length, 3);
  assert.equal(selections[2], undefined);
  assert.equal(control.checked, true);
  legacyDesktopAvailable = true;
  ui.renderWechatDualPanel({ config: {}, legacyDesktopAvailable }, { fillForm: true });
  assert.equal(control.disabled, false);
  assert.equal(control.checked, false);
  assert.equal(list.children.length, 1);
});

const samplePNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
);
test('plain image sharing accepts only matching image files directly under the configured directory', (t) => {
  const dir = scratch(t),
    other = scratch(t),
    file = resolve(dir, '示例.png');
  writeFileSync(file, samplePNG);
  writeFileSync(resolve(dir, 'wrong.gif'), samplePNG);
  writeFileSync(resolve(dir, 'sample.dat'), samplePNG);
  writeFileSync(resolve(dir, 'invalid.png'), 'just text');
  writeFileSync(resolve(other, 'outside.png'), samplePNG);
  assert.equal(parseCliArgs(['--plain-image-dir', dir], {}).plainImageDir, dir);
  assert.equal(parseCliArgs([], { WECHAT_PLAIN_IMAGE_DIR: dir }).plainImageDir, dir);
  assert.deepEqual(readPlainImage(dir, '示例.png'), samplePNG);
  assert.deepEqual(readPlainImage(dir, pathToFileURL(file).href), samplePNG);
  assert.equal(readPlainImage('', file), null);
  for (const ref of [
    resolve(other, 'outside.png'),
    '../outside.png',
    'wrong.gif',
    'sample.dat',
    'invalid.png',
    'https://localhost/image.png',
    'file://example.invalid/share/a.png',
  ])
    assert.equal(readPlainImage(dir, ref), null);
});

test('opted-in plaintext export sends staged images and returns matching inbound bytes only', async (t) => {
  const stateDir = scratch(t),
    dir = scratch(t),
    socket = new MockSocket(),
    staged: string[] = [];
  writeFileSync(resolve(dir, '示例.png'), samplePNG);
  writeFileSync(resolve(stateDir, 'outside.png'), samplePNG);
  const base: Incoming = {
    chatKey: 'group',
    chatName: '群聊',
    senderId: 'alice',
    senderName: 'Alice',
    isGroup: true,
    ts: 3,
    text: '[图片]',
    isImageLike: true,
  };
  const pending = [
    { ...base, attachmentFileName: '示例.png' },
    { ...base, ts: 4 },
  ];
  const driver: Driver = {
    pollIncoming: async () => pending.splice(0),
    async sendMessage(_name, _text, images) {
      staged.push(...images);
      return { message_id: 101 };
    },
  };
  const bridge = new WeChatOneBotBridge({
    stateDir,
    driver,
    wsUrl: 'ws://localhost/unused',
    plainImageDir: dir,
    socketFactory: () => socket,
    log: () => {},
  });
  t.after(() => bridge.stop());
  bridge.start();
  socket.open();
  await nextTurn();
  const file = socket.events[1]?.message?.[0]?.data.file;
  assert.ok(file);
  assert.match(file, /^wximg_[a-f0-9-]+\.png$/);
  assert.deepEqual(await bridge.handleAction({ action: 'get_image', params: { file } }), {
    file,
    base64: 'base64://' + samplePNG.toString('base64'),
  });
  assert.equal(socket.events[2]?.message?.[0]?.data.text, '[图片]');
  const send = (file: string) =>
    bridge.handleAction({
      action: 'send_group_msg',
      params: { group_id: socket.events[1]?.group_id, message: [{ type: 'image', data: { file } }] },
    });
  assert.deepEqual(await send('示例.png'), { message_id: 101 });
  assert.notEqual(staged[0], resolve(dir, '示例.png'));
  assert.deepEqual(readFileSync(staged[0]!), samplePNG);
  await assert.rejects(send(resolve(stateDir, 'outside.png')), /未获授权/);
  assert.equal(staged.length, 1);
});

test('standalone WeChat sidecar preserves its CLI and public image identity for plaintext only', async () => {
  const api = await import('../sidecars/wechat-bridge/bridge.mjs');
  assert.equal(api.WECHAT_BRIDGE_V5, true);
  assert.equal(api.WeChatIdMap, WeChatIdMap);
  assert.deepEqual(api.decodeWeChatDat(samplePNG), { buffer: samplePNG, ext: 'png' });
  assert.equal(api.decodeWeChatDat(Buffer.from('unrecognized')), null);
  const { execFileSync } = await import('node:child_process');
  const { fileURLToPath } = await import('node:url');
  const modulePath = fileURLToPath(new URL('../sidecars/wechat-bridge/bridge.mjs', import.meta.url));
  const result = JSON.parse(
    execFileSync(process.execPath, [modulePath, '--mode', 'mock', '--check-env'], {
      encoding: 'utf8',
      windowsHide: true,
    }),
  );
  assert.equal(result.nativeReady, true);
});

test('temporary image pruning keeps recent files and unrelated stale files', (t) => {
  const bridge = new WeChatOneBotBridge({
    stateDir: scratch(t),
    driver: new MockWeChatDriver(),
    wsUrl: 'ws://localhost/unused',
  });
  mkdirSync(bridge.tempDir, { recursive: true });
  const paths = ['wx_img_123456789abc.png', 'wx_img_abcdefabcdef.jpg', 'other.png']
    .map(name => resolve(bridge.tempDir, name));
  for (const [index, file] of paths.entries()) {
    writeFileSync(file, samplePNG);
    if (index !== 1) utimesSync(file, 1, 1);
  }
  bridge._pruneTempImages();
  assert.deepEqual(paths.map(file => existsSync(file)), [false, true, true]);
});

test('injected WebSocket closes oversized messages before dispatch', (t) => {
  const socket = new MockSocket();
  const closes: unknown[][] = [];
  socket.close = (...args: unknown[]) => {
    closes.push(args);
    MockSocket.prototype.close.call(socket);
  };
  const bridge = new WeChatOneBotBridge({
    stateDir: scratch(t),
    driver: new MockWeChatDriver(),
    wsUrl: 'ws://localhost/unused',
    socketFactory: () => socket,
    log: () => {},
  });
  t.after(() => bridge.stop());
  bridge.start();
  socket.open();
  socket.emit('message', Buffer.alloc(32 * 1024 * 1024 + 1), false);
  assert.deepEqual(closes, [[1009, 'frame too large']]);
});
