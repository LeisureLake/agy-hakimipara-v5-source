import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, access, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { telegramMessage } from '../.runtime-ts/src/chat-bots.js';
import { telegramAlbums, telegramImage } from '../.runtime-ts/src/bot-images.js';
import { createChannelRuntime } from '../.runtime-ts/src/bridge/v5-companion-generic.js';
import { createAgyRpcFacades } from '../.runtime-ts/src/agy/unary-rpc-router.js';
import { executeCliTurnWithSlot } from '../.runtime-ts/src/agy/cli-turn-executor.js';
import { createLsContext, buildLsOptions } from '../.runtime-ts/src/v5/agy-turn-ls.js';
import { buildExternalOptions } from '../.runtime-ts/src/v5/agy-turn-external.js';
import { executeExternalChatTurn } from '../.runtime-ts/src/external-chat-backend.js';

const bot = { id: 1, username: 'cat' };
const base = {
  message_id: 2, from: { first_name: 'agent', id: 3 }, chat: { id: -4, type: 'group' },
  caption: '@cat hello', caption_entities: [{ type: 'mention', length: 4, offset: 0 }],
};
const png = { type: 'image', mediaType: 'image/png', data:
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=' };
const sessionId = 'ext:bot~telegram:1:group:-4';
const frame = id => ({
  ...telegramMessage({ ...base, message_id: id, photo: [{ file_id: String(id) }], caption: 'photo' + id }, bot, true),
  loadImage: async () => ({ ...png, name: String(id) }),
});

test('#360 opt-in, caption, metadata and unsupported formats', async () => {
  for (const item of [
    { photo: [{ file_id: 'id' }] },
    { document: { file_id: 'id', mime_type: 'image/png' } },
    { sticker: { file_id: 'id', is_video: false, is_animated: false } },
  ]) {
    assert.equal(telegramMessage({ ...base, ...item }, bot, false), undefined);
    const msg = telegramMessage({ ...base, ...item }, bot, true);
    assert.equal(msg.photo, 'id');
    assert.equal(msg.addressed, true);
    assert.equal(msg.text, '[图片] @cat hello');
  }
  for (const item of [
    { document: { file_id: 'id', mime_type: 'image/gif' } },
    { sticker: { file_id: 'id', is_video: true, is_animated: false } },
    { sticker: { file_id: 'id', is_video: false, is_animated: true } },
    { photo: [{ file_id: 'id', file_size: 4194305 }] },
  ]) {
    const msg = telegramMessage({ ...base, ...item }, bot, true);
    assert.equal(msg.text, base.caption);
    assert.equal(msg.photo, undefined);
    assert.equal(telegramMessage({ ...base, ...item, caption: '' }, bot, true), undefined);
  }
  await assert.rejects(telegramImage({ getFile: async () => ({ file_path: 'image', file_size: 4194305 }) },
    {}, new AbortController().signal, 'id'));
});

test('#360 album ordering, duplicates, sender/thread separation and cancellation', async () => {
  const events = [], controller = new AbortController();
  const albums = telegramAlbums(controller.signal, (m, id) => events.push({ m, id }));
  for (const id of [3, 2, 3, 1]) albums.collect(frame(id), id, 'album');
  albums.collect({ ...frame(3), user: 4 }, 4, 'album');
  albums.collect({ ...frame(4), thread: 5 }, 5, 'album');
  albums.drain();
  albums.collect(frame(1), 1, 'album');
  albums.drain();
  assert.deepEqual(events.map(e => e.id), [1, 4, 5]);
  assert.equal(events[0].m.text, '[图片] photo1\nphoto2\nphoto3');
  assert.deepEqual((await events[0].m.loadImage(controller.signal)).map(i => i.name), ['1', '2', '3']);
  albums.collect(frame(9), 9, 'pending');
  controller.abort();
  albums.drain();
  assert.equal(events.length, 3);
  await assert.rejects(events[0].m.loadImage(controller.signal), { name: 'AbortError' });
});

test('#360 album downloads are lazy and limited, partial failure retains other pictures', async () => {
  const events = [], controller = new AbortController();
  const albums = telegramAlbums(controller.signal, m => events.push(m));
  let count = 0;
  for (const id of [5, 4, 3, 2, 1]) albums.collect({ ...frame(id), loadImage: async () => {
    count++;
    if (id === 2) throw Error('mock failure');
    return { ...png, name: id };
  } }, id, 'album');
  albums.drain();
  assert.equal(count, 0);
  assert.deepEqual((await events[0].loadImage(controller.signal)).map(i => i.name), [1, 3, 4]);
  assert.equal(count, 4);
  controller.abort();
});

async function queue(t, loadImage, text = '[图片] hello') {
  const dir = await mkdtemp(join(tmpdir(), 'tg-test-'));
  t.after(() => rm(dir, { force: true, recursive: true }));
  const session = { queue: [] };
  const { sessions } = createAgyRpcFacades({
    _ensureSessionRecord: () => session, _drainSessionQueue() {}, _ok: value => ({ result: { ok: true, value } }),
  }, { slotHeadStartMs: new Map() });
  const ports = {
    STATE_DIR: dir, getCfg: () => ({}), getApi: () => ({ sessions: { ...sessions, create() {} }, events: {} }),
    getDshReady: () => true, getIsAgyBackend: () => true, genericChannelLocks: new Map(),
    learnerSessions: new Set(), learnerCollectors: new Map(), genericWakeCounter: new Map(),
    ensureChatModel() {}, currentRoleHintV2: () => '', waitLearnerTurn: async () => '[SILENT]',
    isSilentMarker: () => true, log() {},
  };
  const { handleGenericChannelMessage } = createChannelRuntime(ports, {}, () => ({}));
  const result = await handleGenericChannelMessage({
    sessionKey: sessionId, channelId: sessionId.slice(8), senderName: 'agent', isGroup: true, text, loadImage,
  }, { injectSharedMemoryPublic: false });
  assert.ok(result.ok, result.error);
  return session.queue[0];
}

test('#360 bot image failure, MIME mismatch, and QQ compatibility', async t => {
  const bad = async () => { throw Error('mock failure'); };
  assert.equal(await queue(t, bad, '[图片]'), undefined);
  assert.match((await queue(t, bad)).promptText, /图片不可用/);
  assert.deepEqual((await queue(t, async () => ({ ...png, mediaType: 'image/jpeg' }))).botImages, []);
  const session = { queue: [] };
  const { sessions } = createAgyRpcFacades({
    _ensureSessionRecord: () => session, _drainSessionQueue() {}, _ok() {},
  }, { slotHeadStartMs: new Map() });
  await sessions.prompt({ sessionId: 'qq:group:1', content: [png] });
  assert.match(session.queue[0].promptText, /qq_get_message_images/);
});

test('#360 client-ls request sees files only during the turn, with cleanup on failure', async t => {
  const job = await queue(t, async () => [png, png]);
  const session = { sessionId, model: 'test' };
  const files = [];
  const host = {
    checkAndRotateIfNeeded: () => ({}), _selectTurnBackend: async () => 'client-ls',
    _resolveSessionKey: id => id, _emitSessionEvent() {}, _emitLive() {},
    async _runTurnViaClientLs(s, queued) {
      const ctx = createLsContext.call(this, s, queued);
      const { promptText } = buildLsOptions.call(this, ctx, false, null);
      assert.doesNotMatch(promptText, /qq_get_message_images/);
      assert.match(promptText, /read_file/);
      for (const line of promptText.split('\n').filter(line => line.includes('agy-bot-'))) {
        const file = JSON.parse(line);
        files.push(file);
        assert.equal((await readFile(file)).toString('base64'), png.data);
      }
      throw Error('interrupted');
    },
  };
  await assert.rejects(executeCliTurnWithSlot.call(host, session, job), /interrupted/);
  assert.equal(files.length, 2);
  for (const file of files) await assert.rejects(access(file), { code: 'ENOENT' });
  assert.doesNotMatch(job.promptText, /agy-bot-/);
});

test('#360 OpenAI-compatible model request includes ordered image data and honors vision switch', async t => {
  for (const visionEnabled of [true, false]) {
    const job = await queue(t, async () => png);
    let body;
    const { options } = buildExternalOptions.call({
      _emitLive() {}, _emitSessionEvent() {}, _saveState() {}, _resolveSessionToken: () => '', externalApi: { openaiApiKey: 'fixture', visionEnabled },
      _fetch: async (_url, init) => {
        body = JSON.parse(init.body);
        return Response.json({ choices: [{ message: { role: 'assistant', content: 'ok' }, finish_reason: 'stop' }] });
      },
    }, { job, sessionId, sessionKey: sessionId, effProvider: 'openai-compat', session: {}, turnState: {}, progress: {}, streamedTextSteps: new Set(), promptForExternal: job.promptText });
    await executeExternalChatTurn({ ...options, enableBuiltinTools: false });
    const user = JSON.stringify(body.messages.at(-1));
    assert.equal(user.includes('data:image/png;base64,' + png.data), visionEnabled);
    assert.doesNotMatch(user, /qq_get_message_images|agy-bot-/);
  }
});
