import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
const commit = execFileSync('git', ['-C', '../agyhakimipara', 'rev-parse', 'v4.9.10^{commit}'], {
  encoding: 'utf8',
}).trim();
assert.equal(commit, '8b8878eab1ced5b8e4d557e9f41afa59c7604b84');

type Loader = typeof import('../src/core/bridge/incoming-command-and-chat-handler.js');
const realNow = Date.now;
const root = fs.mkdtempSync(path.resolve('.data/.incoming-'));
try {
  fs.symlinkSync(path.resolve('.runtime-ts/node_modules'), path.join(root, 'node_modules'), 'junction');
  const archive = path.join(root, 'reference.tar');
  execFileSync('git', [
    '-C',
    '../agyhakimipara',
    'archive',
    '--format=tar',
    '--output=' + archive,
    commit,
    'src',
    'hooks',
    'public/views',
    'cat-workspace/.agents/plugins/qq-cat-runtime',
    'package.json',
  ]);
  execFileSync('tar', ['-xf', archive, '-C', root]);
  const old: Loader = await import(
    pathToFileURL(path.join(root, 'src/bridge/incoming-command-and-chat-handler.js')).href
  );
  const current: Loader = await import(
    pathToFileURL(path.resolve('.runtime-ts/src/bridge/incoming-command-and-chat-handler.js')).href
  );

  Date.now = () => 1720000000000;
  const cases = [
    'group',
    'quote',
    'private',
    'muted',
    'paused',
    'at-only',
    'blocked',
    'all',
    'resume',
  ] as const;
  for (const mode of cases) {
    const before = await exercise(old, mode);
    const after = await exercise(current, mode);
    assert.deepEqual(after, before, mode);
    assert.equal(after.history.length, mode === 'blocked' ? 0 : 1, mode);
    if (mode === 'quote') assert.equal(after.history[0]?.[12], '71001');
  }
  console.log('Incoming turn matches Git v4.9.10:', cases.join(', '));
} finally {
  Date.now = realNow;
  fs.rmSync(root, { recursive: true, force: true, maxRetries: 4 });
}

async function exercise(mod: Loader, mode: string) {
  const history: unknown[][] = [],
    calls: string[] = [];
  const cfg = {
    ownerQQ: '110001',
    socialV2: { enabled: true, wake: { prob: 0 }, context: { recentLimit: 50 } },
  };
  const st = {
    recentMessages: [],
    unread: [],
    lastUnreadSeq: 0,
    lastReadSeq: 0,
    bootstrapSent: mode === 'resume',
  };
  const kind = mode === 'private' ? 'private' : 'group';
  const id = kind === 'group' ? '330001' : '220001';
  const key = ['qq', kind, id].join(':');
  const ok = () => true,
    no = () => false,
    none = () => null,
    empty = () => ({});
  const options = {
    MAX_MEDIA_COUNT: 4,
    MAX_MEDIA_STORE_PER_KEY: 10,
    getCfg: () => cfg,
    getState: () => ({ sessions: {}, sessionPolicies: {} }),
    getApi: empty,
    getBot: none,
    getWechatBot: none,
    getSocial: empty,
    getCurrentMode: () => 'reserved2',
    getSocialV2: () => ({ paused: mode === 'paused', conversations: new Map([[key, st]]) }),
    getSocialV2State: () => st,
    saveSocialV2State: () => calls.push('save'),
    getSelfUserId: () => '440001',
    getSelfDisplayName: () => 'tester',
    sessionTransportMap: new Map(),
    wechatHealth: {},
    qqEntityIds: { groups: new Set(), friends: new Set() },
    wechatEntityIds: { groups: new Set(), friends: new Set() },
    messageMediaStore: new Map(),
    seenForwardIds: new Map(),
    pending: new Map(),
    convKey: () => key,
    matchesPlatformScopedList: ok,
    modeAllowed: ok,
    allowed: ok,
    ignoredSender: () => mode === 'blocked',
    isOwnerUser: no,
    isSessionAllowedInCurrentMode: ok,
    resolveGroupMemberName: async () => 'member',
    resolveReplyInfo: async () => null,
    extractMediaFromSegments: () => [],
    readRoleState: empty,
    sendToQQ: async () => {
      calls.push('send');
      return true;
    },
    lastSendSucceeded: ok,
    appendSocialV2Message: (...args: unknown[]) => {
      history.push(args);
      return { seq: 1, quotedMessageId: args[12] ?? null };
    },
    evaluateWakeTriggerV2: none,
    scheduleWakeV2: (_key: string, reason: string) => calls.push('wake ' + reason),
    extendPendingMessageMergeV2: () => calls.push('merge'),
    resolveSessionWakeOverrideV2: () => (mode === 'at-only' ? { preset: 'at_only' } : null),
    feedSlangWindow: () => calls.push('slang'),
    isGroupMutedNow: () => mode === 'muted',
    factCheckAutoCooldown: new Map(),
    hasAtAllWithoutExplicitSelf: () => mode === 'all',
    repeatChain: { observe: () => ({ shouldRepeat: false }) },
    sanitizeDisplayName: String,
    sanitizeUntrustedText: String,
    appendActivity: (msg: string) => calls.push(msg),
    log: () => {},
  };
  const h = mod.createIncomingCommandAndChatHandler(
    options as unknown as Parameters<typeof mod.createIncomingCommandAndChatHandler>[0],
  );
  const event = {
    post_type: 'message',
    message_type: kind,
    sub_type: kind === 'group' ? 'normal' : 'friend',
    group_id: kind === 'group' ? 330001 : undefined,
    user_id: 220001,
    self_id: 440001,
    message_id: 71002,
    time: 1720000000,
    sender: { nickname: 'member', card: 'member' },
    message: [
      ...(mode === 'quote' ? [{ type: 'reply', data: { id: '71001' } }] : []),
      { type: 'text', data: { text: '今天有风' } },
    ],
  };
  await h.handleIncoming(
    kind,
    id,
    event as unknown as Parameters<typeof h.handleIncoming>[2],
    cfg as unknown as Parameters<typeof h.handleIncoming>[3],
  );
  return { history, calls, st };
}
