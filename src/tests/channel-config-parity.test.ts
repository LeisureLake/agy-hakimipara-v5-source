import test from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { IncomingMessage, ServerResponse } from 'node:http';
import { Socket } from 'node:net';

const api = <T,>(root: string, module: string): Promise<T> =>
  import(pathToFileURL(resolve(root, 'src', module + '.js')).href);
const old = <T,>(name: string) => api<T>('compat', name);
const next = <T,>(name: string) => api<T>('.runtime', name);
test('Permission settings and image reservations remain scoped to a turn and platform', async () => {
  type Permissions = typeof import('../core/bot-permissions.js');
  function run({ createBotPermissionsManager }: Permissions) {
    const service = createBotPermissionsManager();
    const cfg = service.updateConfig({
      limits: { maxImagesPerTurn: 1 },
      groups: { 'wechat:group:54321': { sendImage: false } },
    });
    const sessionKey = 'qq:group:54321';
    const opts = { action: 'sendImage', groupId: '54321', sessionKey, commit: true };
    const a = service.evaluate(opts);
    assert.ok(a.reservation);
    const blocked = service.evaluate(opts);
    assert.equal(blocked.allowed, false);
    service.resetTurnCounters(sessionKey);
    const b = service.evaluate(opts);
    assert.ok(b.reservation);
    const stale = service.releaseImageQuota({ reservation: a.reservation });
    const current = service.releaseImageQuota({ reservation: b.reservation });
    const repeated = service.releaseImageQuota({ reservation: b.reservation });
    return {
      cfg,
      blocked,
      stale,
      current,
      repeated,
      other: service.evaluate({ ...opts, sessionKey: 'wechat:group:54321' }),
    };
  }
  assert.deepEqual(
    run(await next<Permissions>('bot-permissions')),
    run(await old<Permissions>('bot-permissions')),
  );
});

test('Generic channel aliases and Telegram and Discord message shapes match 4.9.10', async () => {
  type Bots = typeof import('../core/chat-bots.js');
  type Generic = typeof import('../core/generic-adapter.js');
  async function run(root: string) {
    const { settings, telegramMessage, discordMessage } = await api<Bots>(root, 'chat-bots');
    const generic = await api<Generic>(root, 'generic-adapter');
    const config = settings('telegram', { groups: '-23 -23，-24', quote: true, voice: true });
    const message = telegramMessage(
      {
        message_id: 1,
        chat: { type: 'supergroup', id: -23 },
        from: { id: 201, is_bot: false, first_name: '林' },
        text: '@chat hi',
        entities: [{ type: 'mention', offset: 0, length: 5 }],
      },
      { id: 2, username: 'chat' },
    );
    const discord = discordMessage(
      {
        id: 'x',
        channelId: '12',
        guildId: null,
        author: { id: '2', username: '林' },
        content: '<@!3> yo',
        mentions: {},
        channel: { send: async () => {} },
      },
      { id: '3', username: 'chat' },
    );
    assert.ok(discord?.addressed && message?.addressed);
    const { avatar, ...data } = discord;
    assert.equal(typeof avatar, 'function');
    return {
      config,
      message,
      data,
      payload: generic.normalizeGenericMessagePayload({
        channel_id: 'A.B',
        sender_id: '1',
        message: ' hello ',
        timeout_ms: 9999999,
      }),
    };
  }
  assert.deepEqual(await run('.runtime'), await run('compat'));
});

test('Disabled shared memory returns a skipped write with no stored record or activity', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'memory-skip-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const filePath = join(dir, 'test.json');
  const { createSharedMemoryStore, normalizeSharedMemoryConfig } =
    await next<typeof import('../core/shared-memory.js')>('shared-memory');
  const { createSharedMemoryAndGenericRoutes: routes } =
    await next<typeof import('../core/routes/shared-memory.js')>('routes/shared-memory');
  const memory = createSharedMemoryStore({ filePath, getConfig: () => ({ enabled: false }) });
  const events: unknown[] = [];

  const { createChatBots } = await next<typeof import('../core/chat-bots.js')>('chat-bots');
  const { normalizeGenericChannelConfig, createGenericChannelAdapter } =
    await next<typeof import('../core/generic-adapter.js')>('generic-adapter');
  const fail = () => {
    throw Error('unexpected channel I/O');
  };
  const bots = createChatBots({ reply: fail, predict: fail, transcribe: fail, synthesize: fail });
  t.after(() => bots.close());
  const handler = routes({
    ROOT: dir,
    readConfigObject: fail,
    atomicWriteJson: fail,
    getCfg: () => ({}),
    sharedMemory: memory,
    normalizeSharedMemoryConfig,
    normalizeGenericChannelConfig,
    genericAdapter: { ...createGenericChannelAdapter(), bots },
    biliRuntime: { sessionTokens: new Map() },
    getAllowedBiliMids: () => [],
    isOwnerBiliSessionKey: () => false,
    canonicalV2Key: (key) => key,
    socialV2: { conversations: new Map() },
    tokenEq: () => false,
    v2SessionAllowed: () => false,
    verifyDesktopOwnerCall: () => false,
    appendActivity: (msg) => events.push(msg),
    log: (msg) => events.push(msg),
  });
  const req = new IncomingMessage(new Socket());
  req.method = 'POST';
  await handler(
    req,
    new ServerResponse(req),
    new URL('http://localhost/api/shared-memory/admin/upsert'),
    {
      readBody: async () => ({ content: 'test' }),
      sendJson: (body, status) => events.push([body.skipped, body.reason, status]),
    },
  );
  assert.deepEqual(events, [[true, 'shared_memory_disabled', 400]]);
  assert.equal(existsSync(filePath), false);
});
