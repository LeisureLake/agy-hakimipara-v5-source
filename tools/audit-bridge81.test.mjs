import assert from 'node:assert/strict';
import test from 'node:test';
import { EventEmitter } from 'node:events';
import { syncQuotaSenseSnapshots } from '../.runtime-ts/src/quota-sense-sync.js';
import { createOneBotLauncher } from '../.runtime-ts/src/onebot-launcher.js';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createGeneratedSender } from '../.runtime-ts/src/bridge/v5-media-images.js';
import { createConfigAndTokenGuard } from '../.runtime-ts/src/bridge/config-and-token-guard.js';
import { handleWechatSendFileRoute } from '../.runtime-ts/src/routes/social-v2-wechat-file.js';

async function workspace(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'bridge81-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const dir = path.join(root, 'cat-workspace');
  await fs.mkdir(dir);
  return { root, dir };
}

test('mixed OneBot media preserve order and metadata without guessing unknown extensions', () => {
  const { extractMediaFromSegments } = createConfigAndTokenGuard({});
  const entries = extractMediaFromSegments([
    { type: 'text' },
    { type: 'file', data: { name: 'a.MKV', file_id: 23 } },
    { type: 'file', data: { name: 'unknown.exe' } },
    { type: 'file', data: { name: 'b.mp3', fileId: 34 } },
    { type: 'image', data: { sub_type: 0, emoji_id: 508 } },
    { type: 'mface', data: { emojiPackageId: 8, key: 'x' } },
    { type: 'video', data: { file_name: 'movie' } },
    { type: 'record', data: { text: 'speech' } },
  ]);
  assert.deepEqual(entries.map((e) => e.kind), ['video', 'audio', 'image', 'sticker', 'video', 'audio']);
  assert.deepEqual(entries.slice(0, 2).map((e) => e.fileId), ['23', '34']);
  assert.equal(entries[2].subType, '0');
  assert.equal(entries[2].emojiId, '508');
  assert.equal(entries[3].subType, '1');
  assert.equal(entries[3].emojiPackageId, '8');
  assert.equal(entries[3].emojiKey, 'x');
  assert.deepEqual(entries.slice(4).map((e) => e.summary), ['movie', 'speech']);
});

test('generated image sends remain ordered across asynchronous failures and recheck the guard', async (t) => {
  const { root, dir } = await workspace(t);
  const pic = path.join(dir, 'test.png');
  await fs.writeFile(pic, Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex'));
  const huge = path.join(dir, 'oversize.png');
  await fs.writeFile(huge, Buffer.alloc(65));
  let queue = Promise.resolve();
  const sent = [];
  let guards = 0;
  const sendGeneratedImageV2 = createGeneratedSender({
    ROOT: root, cfg: {}, MAX_MEDIA_BYTES: 64, canonicalV2Key: (k) => k,
    sendChainFor: () => queue, rememberSendChain: (_, op) => { queue = op; },
    captureSendGuard: () => () => { guards++; }, randInt: () => 0,
  }, {
    rememberSelfSentMessageId: () => {}, resolveTurnAwareMediaDelayMs: () => 0,
  }, {
    checkImageBudget: () => {},
    sendImageOnChain: async (_, action, params) => {
      assert.equal(action, 'send_group_msg');
      sent.push(params.message[0].data.id);
      return { message_id: sent.length };
    },
  });
  const send = (file, id) => sendGeneratedImageV2('qq:group:1234', file, { replyToMessageId: id });
  const results = await Promise.allSettled([send(pic, 1), send(huge, 2), send(path.join(root, 'outside.png'), 3), send(pic, 4)]);
  assert.deepEqual(sent, ['1', '4']);
  assert.deepEqual(results.map((r) => r.status), ['fulfilled', 'rejected', 'rejected', 'fulfilled']);
  assert.match(results[1].reason.message, /过大/);
  assert.match(results[2].reason.message, /目录/);
  await queue;
  assert.equal(guards, 2);
});

test('WeChat file dispatch rechecks mode before reserving quota after file inspection', async (t) => {
  const { root, dir } = await workspace(t);
  await fs.writeFile(path.join(dir, 'photo.png'), 'test');
  let checks = 0;
  let response;
  const ctx = {
    ROOT: root, STATE_DIR: root, cfg: {}, currentMode: 'reserved2', socialV2: {},
    v2SessionAllowed: () => true, agentTokenOk: () => true, v2ToolEnabled: () => true,
    whaleWechatAdapter: { isTransportReady: () => true },
    modeAllowed: () => ++checks === 1, shouldBlockSilentReply: () => false,
  };
  await handleWechatSendFileRoute(ctx, { method: 'POST', headers: {} }, new URL('http://localhost/api/socialV2/wechat-send-file'), {
    readBody: async () => ({ key: 'wechat:private:1234', token: 'fixture', filePath: 'photo.png' }),
    sendJson: (body, status) => { response = { body, status }; },
    reserveGroupImageQuotaSync: () => assert.fail('quota touched after mode changed'),
  });
  assert.equal(response.status, 403);
  assert.match(response.body.error, /当前模式/);
  assert.equal(checks, 2);
});

test('concurrent quota refreshes write both snapshots once and invalidate the cache on request', async (t) => {
  const { root } = await workspace(t);
  let calls = 0;
  let now = 1000;
  const sync = (force = false) => syncQuotaSenseSnapshots({
    stateDir: root, nowFn: () => now, force, endpoint: { address: 'fixture' },
    callClientLsRpc: async () => {
      calls++;
      return { groups: [{ buckets: [{ id: 'gemini-5h', remainingFraction: 0.75 }] }] };
    },
  });
  const batch = await Promise.all(Array.from({ length: 12 }, () => sync()));
  assert.equal(calls, 1);
  for (const result of batch) {
    assert.equal(result.ok, true);
    assert.equal(result.snapshot.fiveHourPct, 75);
  }
  const paths = batch[0].paths;
  assert.equal(paths.length, 2);
  assert.equal((await sync()).cached, true);
  now++;
  await fs.writeFile(path.join(path.dirname(paths[1]), 'refresh.req'), String(now));
  assert.equal((await sync()).cached, false);
  assert.equal(calls, 2);
  const snapshots = await Promise.all(paths.map((p) => fs.readFile(p, 'utf8')));
  assert.equal(snapshots[0], snapshots[1]);
  assert.equal(JSON.parse(snapshots[0]).updatedAt, now);
  await fs.writeFile(paths[0], '{invalid');
  assert.equal((await sync()).cached, false);
  assert.equal(calls, 3);
});

test('launcher drops pending startup after stop and serializes concurrent starts without a real child', async () => {
  let launches = 0;
  const launcher = createOneBotLauncher({
    getConfig: () => ({ executablePath: process.execPath }),
    spawnImpl: () => {
      launches++;
      return Object.assign(new EventEmitter(), { pid: 42, exitCode: null });
    },
  });
  const pending = launcher.start();
  await launcher.stop();
  await assert.rejects(pending, /停止请求/);
  assert.equal(launches, 0);
  const started = await Promise.all([launcher.start(), launcher.start()]);
  assert.equal(launches, 1);
  assert.equal(started.filter((s) => s.alreadyRunning).length, 1);
});
