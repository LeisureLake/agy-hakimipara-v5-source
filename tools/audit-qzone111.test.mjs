import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createQzonePosting } from '../.runtime-ts/src/bridge/v5-companion-qzone.js';
import { normalizeQzoneConfig } from '../.runtime-ts/src/qzone-client.js';
import { getBeijingDateParts } from '../.runtime-ts/src/douyin-watch.js';

async function setup(t, options = {}) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'qzone111-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const gallery = path.join(dir, 'ref.png');
  const avatar = path.join(dir, 'avatar.png');
  await Promise.all([fs.writeFile(gallery, 'gallery fixture'), fs.writeFile(avatar, 'avatar fixture')]);
  const qzone = { enabled: true, allowAutoSchedulePost: true, autoPostHour: getBeijingDateParts().hour,
    postImageMode: 'dynamic', postSchedule: false, ...options };
  const sent = [];
  const store = {
    // Invalid local endpoint fails validation before any HTTP request.
    getStudioConfig: () => ({ provider: 'comfyui', comfyuiBaseUrl: 'not-a-local-url' }),
    list: () => [{ id: 'ref', name: '公园' }],
    resolveFilePath: () => gallery,
  };
  const ports = {
    STATE_DIR: dir, ROOT: dir, getCfg: () => ({ qzone }), getSocialV2: () => ({ paused: false }),
    getSelfDisplayName: () => '角色', readRoleState: () => ({}), log() {},
    getSemanticAux: () => ({ chatJson: async () => ({ content: '今天去公园散步' }) }),
    refImageStore: store, resolveSelfAvatarPath: () => avatar,
  };
  const client = { getLedgerSummary: () => ({}), publishEmotion: async payload => {
    sent.push(payload.imagePaths);
    return { ok: true };
  }};
  return { ...createQzonePosting(ports, client, {}, {}), qzone, sent, store, gallery, avatar };
}

test('#336 legacy and invalid settings default to text, explicit consent survives edits and can be revoked', () => {
  const enabled = normalizeQzoneConfig({ postGalleryFallback: true });
  assert.equal(enabled.postGalleryFallback, true);
  assert.equal(normalizeQzoneConfig({ autoPostHour: 7 }, enabled).postGalleryFallback, true);
  for (const value of [false, 'true', 1, null]) {
    assert.notEqual(normalizeQzoneConfig({ postGalleryFallback: value }, enabled).postGalleryFallback, true);
  }
  assert.equal(Object.hasOwn(normalizeQzoneConfig({}), 'postGalleryFallback'), false);
});

test('#336 scheduled gallery opt-in reuses one gallery image once, never extends to direct tool calls', async t => {
  const app = await setup(t, { postGalleryFallback: true });
  assert.deepEqual(await app.resolveDynamicQzoneImages({ qCfg: app.qzone, forceDynamic: true }), []);
  await Promise.all([app.runAutonomousQzonePost(), app.runAutonomousQzonePost()]);
  assert.deepEqual(app.sent, [[app.gallery]]);
});

test('#336 dynamic failure stays text-only by default and empty gallery never grants avatar consent', async t => {
  const legacy = await setup(t);
  await legacy.runAutonomousQzonePost();
  assert.deepEqual(legacy.sent, [[]]);
  const empty = await setup(t, { postGalleryFallback: true });
  empty.store.list = () => [];
  await empty.runAutonomousQzonePost();
  assert.deepEqual(empty.sent, [[]]);
  const selfie = await setup(t, { postImageMode: 'selfie' });
  await selfie.runAutonomousQzonePost();
  assert.deepEqual(selfie.sent, [[selfie.avatar]]);
});

test('#336 revoking the fallback during gallery lookup cancels the post', async t => {
  const app = await setup(t, { postGalleryFallback: true });
  app.store.resolveFilePath = () => {
    app.qzone.postGalleryFallback = false;
    return app.gallery;
  };
  const result = await app.runAutonomousQzonePost();
  assert.equal(result.skipped, true);
  assert.deepEqual(app.sent, []);
});
