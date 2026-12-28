import test from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import * as current from '../core/onebot-client.js';

const old: typeof current = await import(pathToFileURL(resolve('compat/src/onebot-client.js')).href);

test('QQ segment normalization, mixed CQ escaping and legacy aliases', () => {
  for (const input of [
    null,
    undefined,
    '',
    0,
    '字&#91;&amp;&#93;[CQ:at,qq=111] [CQ:face,id=4]',
    '[CQ:bad',
    '[CQ:image,file=a&#44;b,url=a=b]',
    ['前', current.reply(202), [current.sticker('a')], false],
  ]) {
    assert.deepEqual(current.normalizeMessage(input), old.normalizeMessage(input));
    assert.deepEqual(current.parseCqCodeToSegments(input), old.parseCqCodeToSegments(input));
  }
  for (const cfg of [
    {},
    { wsUrl: 'ws://localhost:3001', httpUrl: 'http://localhost:8080/' },
    { reversePath: 'test///', mode: 'ws-reverse' },
    { mode: '', tokenInQuery: true },
  ]) {
    assert.deepEqual(current.normalizeOneBotConfig(cfg), old.normalizeOneBotConfig(cfg));
  }
  assert.deepEqual(current.ONEBOT_PRESETS, old.ONEBOT_PRESETS);
});

test('Group nicknames, duplicate partial matches and recent poke resolution', async () => {
  const state = {
    recentMessages: [
      { userId: 11, sender: '阿明' },
      { userId: 12, sender: '小明', kind: 'poke', poke: { targetIsSelf: true } },
      { userId: 13, sender: '小明同学' },
    ],
  };
  for (const target of ['小明', '阿明', '回拍', '12', '小明同', '管理员', '不存在']) {
    const options = { ownerQq: '14' };
    assert.deepEqual(
      await current.resolveGroupPokeTargetUid(state, target, options),
      await old.resolveGroupPokeTargetUid(state, target, options),
    );
  }
});

test('OneBot HTTP payloads and nested messages round-trip with mock transport', async () => {
  async function run(api: typeof current) {
    const bot = new api.OneBotClient({ mode: 'ws-reverse', reconnect: false });
    try {
      const calls: unknown[] = [];
      const fetchImpl: typeof fetch = async (url, init) => {
        calls.push([String(url), init?.method, JSON.parse(String(init?.body))]);
        return Response.json({
          status: 'ok',
          retcode: 0,
          data: { messages: [{ message: 'hi[CQ:at,qq=42]' }] },
        });
      };
      const result = await bot.requestViaHttp(
        'get_group_msg_history',
        { group_id: 21 },
        { httpUrl: 'http://127.0.0.1:5000/', fetchImpl },
      );
      bot.request = async () => result;
      const data = await bot.getMessage(12);
      const trace: string[] = [];
      const off = bot.use(async (_, next) => {
        trace.push('begin');
        await next();
        trace.push('end');
      });
      bot.onGroupMessage(() => trace.push('group'));
      bot.onEvent(() => trace.push('event'));
      await bot._dispatchEvent({
        post_type: 'message',
        message_type: 'group',
        message: '[CQ:face,id=24]',
      });
      off();
      await bot._dispatchEvent({ post_type: 'message', message_type: 'private' });
      assert.deepEqual(trace, ['begin', 'group', 'end', 'event', 'event']);
      return { result, calls, data, trace };
    } finally {
      bot.close();
    }
  }
  assert.deepEqual(await run(current), await run(old));
});

test('OneBotClient loopback fast reconnect, status nudge and reverse WS fallback', async () => {
  const http = await import('node:http');
  const crypto = await import('node:crypto');
  const net = await import('node:net');

  // 1) 本机回环 URL 识别与 nudgeReconnect 节流/即时重连
  const localBot = new current.OneBotClient({ mode: 'ws', wsUrl: 'ws://127.0.0.1:3001', reconnect: true });
  const remoteBot = new current.OneBotClient({ mode: 'ws', wsUrl: 'ws://10.0.0.8:3001', reconnect: true });
  try {
    assert.equal(localBot._isLoopbackForwardUrl(), true);
    assert.equal(remoteBot._isLoopbackForwardUrl(), false);

    let connectCalls = 0;
    localBot.connect = async () => {
      connectCalls += 1;
    };
    localBot._reconnectAttempts = 10;
    assert.equal(localBot.nudgeReconnect(500), true);
    assert.equal(connectCalls, 1);
    assert.equal(localBot._reconnectAttempts, 0);
    // 节流窗口内重复调用不得再次发起连接
    assert.equal(localBot.nudgeReconnect(500), false);
    assert.equal(connectCalls, 1);
  } finally {
    localBot.close();
    remoteBot.close();
  }

  // 2) 正向模式未连上时：允许合法 /onebot/v11/ws 反向容错接管，仍拒绝非 OneBot /ws 路径
  const fwdBot = new current.OneBotClient({
    mode: 'ws',
    wsUrl: 'ws://127.0.0.1:1',
    reversePath: '/onebot/v11/ws',
    accessToken: 'fallback-secret',
    reconnect: false,
  });
  fwdBot.on('error', () => {});
  assert.equal(
    fwdBot.handleUpgrade(
      { url: '/ws', headers: {} } as unknown as import('node:http').IncomingMessage,
      {} as never,
      Buffer.alloc(0),
    ),
    false,
  );

  const server = http.createServer();
  server.on('upgrade', (req, socket, head) => {
    if (!fwdBot.handleUpgrade(req, socket, head)) socket.destroy();
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  const port = (server.address() as { port: number }).port;
  let rawClient: import('node:net').Socket | null = null;
  try {
    const opened = new Promise<{ mode?: string }>((resolve) => fwdBot.once('open', resolve));
    const wsKey = crypto.randomBytes(16).toString('base64');
    rawClient = net.connect(port, '127.0.0.1');
    await new Promise<void>((resolve, reject) => {
      rawClient!.once('connect', () => {
        rawClient!.write(
          'GET /onebot/v11/ws HTTP/1.1\r\n' +
            `Host: 127.0.0.1:${port}\r\n` +
            'Upgrade: websocket\r\n' +
            'Connection: Upgrade\r\n' +
            `Sec-WebSocket-Key: ${wsKey}\r\n` +
            'Sec-WebSocket-Version: 13\r\n' +
            'Authorization: Bearer fallback-secret\r\n' +
            'X-Self-ID: 123456\r\n' +
            'X-Client-Role: Universal\r\n\r\n',
        );
      });
      rawClient!.once('data', (chunk) => {
        assert.match(chunk.toString('utf8'), /^HTTP\/1\.1 101 Switching Protocols/);
        resolve();
      });
      rawClient!.once('error', reject);
    });
    const openInfo = await opened;
    assert.equal(openInfo.mode, 'ws-reverse');
    assert.equal(fwdBot.isConnected, true);
    assert.equal(fwdBot.activeTransportSummary.mode, 'ws-reverse');
    assert.equal((fwdBot.activeTransportSummary as { fallback?: boolean }).fallback, true);
    assert.equal(Boolean(fwdBot._getActiveActionPeer()), true);
  } finally {
    rawClient?.destroy();
    fwdBot.close();
    await new Promise<void>((r) => server.close(() => r()));
  }
});
