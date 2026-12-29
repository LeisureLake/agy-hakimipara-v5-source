import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createWakePromptAndScheduler } from '../.runtime-ts/src/bridge/wake-prompt-and-scheduler.js';
import { createAdminLegacyAndPokeHandlers } from '../.runtime-ts/src/bridge/admin-legacy-and-poke.js';
import { createConsoleAdminTransportsAndRolesRoutes } from '../.runtime-ts/src/routes/console-admin-transports-and-roles.js';
import { resolveScenePrimaryMedia } from '../.runtime-ts/src/wallpaper-engine.js';

function scratch(t) {
  const root = mkdtempSync(join(tmpdir(), 'extra79-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

test('carryover excludes unread and identical snapshots but retains edits and voice samples', () => {
  const { buildCarryoverDigestV2 } = createWakePromptAndScheduler({ cfg: { ownerTitle: 'Lead' } });
  const duplicate = { seq: 1, sender: 'Sam', plain: 'already in snapshot' };
  const edited = { seq: 2, sender: 'Lee', isOwner: true, plain: 'revised message' };
  const state = {
    carryoverSummary: 'earlier context',
    unread: [{ seq: 4 }],
    recentMessages: [
      duplicate,
      edited,
      { seq: 3, isSelf: true, plain: 'voice example' },
      { seq: 4, plain: 'unread fixture' },
    ],
  };
  const digest = buildCarryoverDigestV2(state, 14, [duplicate, { ...edited, plain: 'previous version' }]);
  assert.match(digest, /earlier context/);
  assert.match(digest, /Lead.*Lee.*revised message/);
  assert.match(digest, /「voice example」/);
  assert.doesNotMatch(digest, /already in snapshot|unread fixture|previous version/);
  assert.equal(buildCarryoverDigestV2({}, 0), '');
});

test('legacy channel skips muted and broadcast inputs and summarizes an exiting conversation', async () => {
  let muted = true,
    broadcast = false;
  const calls = [];
  const { routeNonV2IncomingMessage } = createAdminLegacyAndPokeHandlers({
    log: () => {},
    getCurrentMode: () => 'reserved',
    feedSlangWindow: () => {},
    sanitizeDisplayName: (s) => s,
    currentRoleHint: () => '',
    sanitizeUntrustedText: (s) => s,
    mediaHintFor: () => '',
    appendActivity: () => {},
    isGroupMutedNow: () => muted,
    hasAtAllWithoutExplicitSelf: () => broadcast,
    isSocialEnabled: () => true,
    socialState: () => ({ phase: 'exiting' }),
    appendRecentMessage: (key, who, text) => calls.push(['recent', key, who, text]),
    appendSummary: (key, who, text) => calls.push(['summary', key, who, text]),
    deliverPrompt: () => assert.fail('unexpected model invocation'),
  });
  const key = 'qq:group:12345';
  const send = (text) =>
    routeNonV2IncomingMessage({
      key,
      kind: 'group',
      cfg: {},
      textContent: text,
      plainContent: text,
      event: { self_id: 11111, sender: { card: 'Alex' } },
      mediaList: [],
    });
  await send('muted');
  muted = false;
  broadcast = true;
  await send('broadcast');
  broadcast = false;
  await send('normal');
  assert.deepEqual(calls, [
    ['recent', key, 'Alex', 'normal'],
    ['summary', key, 'Alex', 'normal'],
  ]);
});

test('offline reverse transport update preserves launcher and unrelated settings', async (t) => {
  const ROOT = scratch(t);
  const config = { onebot: { launcher: { enabled: false } }, custom: { untouched: true } };
  const changed = [];
  const ctx = {
    ROOT,
    cfg: { onebot: {} },
    bot: {
      isConnected: false,
      reconfigure: async (next) => {
        changed.push(next);
        return { mode: next.mode };
      },
    },
    log: () => {},
    readConfigObject: () => structuredClone(config),
    onebotHealth: {},
    onebotHealthSnapshot: () => ({ connected: false }),
    boundBridgePort: 12345,
    atomicWriteJson: (file, value) => {
      assert.equal(file, join(ROOT, 'config.json'));
      changed.push(value);
    },
  };
  const route = createConsoleAdminTransportsAndRolesRoutes(ctx);
  const replies = [];
  await route({ method: 'POST', headers: {} }, {}, new URL('http://fixture.invalid/api/onebot/config'), {
    readBody: async () => ({ mode: 'ws-reverse', reversePath: '/offline', clearToken: true }),
    sendJson: (response) => replies.push(response),
  });
  assert.equal(changed.length, 2);
  assert.deepEqual(changed[0], ctx.cfg.onebot);
  assert.deepEqual(changed[1].custom, config.custom);
  assert.deepEqual(changed[1].onebot.launcher, config.onebot.launcher);
  assert.equal(replies[0].ok, true);
  assert.equal(replies[0].autoImportedFrom, null);
  assert.equal(replies[0].reverseWsUrl, 'ws://127.0.0.1:12345/offline');
  assert.equal(replies[0].onebot.hasToken, false);
});

test('scene resolution follows primary image, project video, preview, then empty', (t) => {
  const projectDir = scratch(t);
  const primaryAbs = join(projectDir, 'top.PNG');
  const previewAbs = join(projectDir, 'thumb.jpg');
  const video = join(projectDir, 'fallback.mp4');
  const scene = { _fs: { projectDir, primaryAbs, previewAbs } };
  const resolve = () => resolveScenePrimaryMedia(scene, join(projectDir, 'cache'));
  for (const file of [primaryAbs, video, previewAbs]) writeFileSync(file, 'fixture');
  assert.deepEqual(resolve(), { filePath: primaryAbs, mime: 'image/png', mediaKind: 'image' });
  rmSync(primaryAbs);
  assert.deepEqual(resolve(), { filePath: video, mime: 'video/mp4', mediaKind: 'video' });
  rmSync(video);
  assert.deepEqual(resolve(), { filePath: previewAbs, mime: 'image/jpeg', mediaKind: 'image' });
  rmSync(previewAbs);
  assert.equal(resolve(), null);
});
