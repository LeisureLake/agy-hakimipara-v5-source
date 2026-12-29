import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, basename, dirname } from 'node:path';
import { withBotImages } from '../.runtime-ts/src/v5/bot-turn-images.js';
import { mentionSettings, checkMention } from '../.runtime-ts/src/v5/mention-guard.js';
import { createFeedReader } from '../.runtime-ts/src/v5/qzone-feed-reader.js';
import { createAdminLegacyAndPokeHandlers, createPokeFilter } from '../.runtime-ts/src/bridge/admin-legacy-and-poke.js';
import { createChannelRuntime } from '../.runtime-ts/src/bridge/v5-companion-generic.js';

async function sandbox(t) {
  const root = await mkdtemp(join(tmpdir(), 'integration90-'));
  t.after(() => rm(root, { force: true, recursive: true }));
  return root;
}

test('#360 concurrent bot turns stage only direct cache children, cleanup on failure', async t => {
  const root = await sandbox(t);
  const dir = join(root, 'state', 'media-cache');
  const image = { mimeType: 'image/png', base64: Buffer.from('synthetic').toString('base64') };
  const paths = new Set();
  await Promise.all([1, 2].map(() => assert.rejects(withBotImages([image], async guide => {
    const file = JSON.parse(guide.split('\n').at(-1));
    assert.equal(dirname(file), dir);
    assert.match(basename(file), /^img_[0-9a-f]{32}\.png$/);
    assert.equal(await readFile(file, 'utf8'), 'synthetic');
    paths.add(file);
    throw Error('cancelled');
  }, root), /cancelled/)));
  assert.equal(paths.size, 2);
  await withBotImages([image, { mimeType: 'image/svg' }], async guide => {
    assert.match(guide, /不可用/);
  }, root);
  assert.deepEqual(await readdir(dir), []);
});

test('#353 comments distinguish empty success from expired, rejected and malformed responses', async () => {
  let body, expired = 0;
  const { listFeedComments } = createFeedReader({
    getConfig: () => ({ enabled: true }), normalizeQzoneConfig: x => x,
    resolveCredentials: async () => ({ ok: true, uin: '12345' }),
    buildQzoneHeaders: () => ({}), invalidateCookieCache: () => ++expired,
    fetchImpl: async () => new Response(body),
  });
  const read = () => listFeedComments({ tid: 'abcd' });
  body = 'callback({"code":"-3000","commentlist":[]});';
  assert.equal((await read()).reason, 'cookie_expired');
  assert.equal(expired, 1);
  body = '{"code":0,"subcode":-1}';
  assert.equal((await read()).reason, 'qzone_api_error');
  body = '<html>oops</html>';
  assert.equal((await read()).ok, false);
  body = 'callback({"code":0,"commentlist":[]});';
  assert.equal((await read()).ok, true);
});

test('#333 QQ group self pokes and mentions share cooldown, preserve owner and peer scope', async t => {
  const root = await sandbox(t);
  await mentionSettings(root, { enabled: true, threshold: 2, windowSec: 20, cooldownSec: 60,
    warning: 'stop', exemptOwner: true, exemptAdmin: true });
  const warns = [], wakes = [], rows = [];
  const { handlePokeNoticeImpl: poke } = createAdminLegacyAndPokeHandlers({
    rejectPoke: createPokeFilter(root, () => false, async (_, text) => warns.push(text)),
    ignoredSender: () => false, convKey: (_, id) => 'group:' + id,
    modeAllowed: () => true, getCurrentMode: () => 'reserved2',
    resolveGroupMemberName: () => 'actor', appendActivity() {}, getSocialV2: () => ({}),
    appendSocialV2Poke: (_, row) => { rows.push(row); return { text: 'poke' }; },
    getSocialV2State: () => ({ bootstrapSent: true, wakeConfig: { triggers: { poke: true } } }),
    scheduleWakeV2: key => wakes.push(key),
  });
  const event = { sub_type: 'poke', user_id: 12, group_id: 13, self_id: 14, target_id: 14 };
  const run = extra => poke({ ...event, ...extra }, { ownerQQ: 99 });
  assert.equal(await checkMention(root, { ...event, message: '[CQ:at,qq=14]' }, false, Date.now()), null);
  await run({ target_id: 15 });
  await Promise.all([run(), run(), run()]);
  assert.deepEqual(warns, ['stop']);
  assert.equal(rows.length, 1);
  assert.deepEqual(wakes, []);
  await run({ user_id: 99 });
  await run({ user_id: 99 });
  await run({ group_id: 23 });
  assert.deepEqual(wakes, ['group:13', 'group:13', 'group:23']);
});

test('#357 only acknowledge delivered segments of the correct external turn', async t => {
  const sessionId = 'ext:bot~telegram:1:group:-4';
  const events = [];
  let listener, response = 'hello';
  const api = {
    events: {}, subscribeLive(fn) { listener = fn; return () => { listener = null; }; },
    emitLive: e => events.push(e),
    sessions: { create() {}, async prompt() {
      listener({ sessionId: 'other', type: 'turn_start', turnId: 'wrong' });
      listener({ sessionId, type: 'init', turnId: 'correct' });
      return { result: { ok: true } };
    } },
  };
  const { handleGenericChannelMessage } = createChannelRuntime({
    STATE_DIR: await sandbox(t), getCfg: () => ({}), getApi: () => api,
    getDshReady: () => true, getIsAgyBackend: () => true, genericChannelLocks: new Map(),
    learnerSessions: new Set(), learnerCollectors: new Map(), genericWakeCounter: new Map(),
    ensureChatModel() {}, currentRoleHintV2: () => '', waitLearnerTurn: async () => response,
    isSilentMarker: () => false, appendActivity() {}, log() {}, redactKnownTokensOnly: s => s,
    hasKnownTokenFragment: s => s === 'unsafe',
  }, {}, () => ({}));
  const ask = () => handleGenericChannelMessage({ sessionKey: sessionId, channelId: sessionId.slice(8),
    senderName: 'agent', isGroup: true, text: 'hi', row: { text: 'hi' } }, { injectSharedMemoryPublic: false });
  const reply = await ask();
  assert.equal(listener, null);
  assert.deepEqual(events, []);
  reply.delivered('hello');
  assert.equal(events.length, 1);
  assert.equal(events[0].turnId, 'correct');
  assert.equal(events[0].type, 'fast_reply');
  assert.deepEqual(events[0].entries, ['hello']);
  response = 'unsafe';
  assert.equal((await ask()).delivered, undefined);
  assert.equal(events.length, 1);
});
