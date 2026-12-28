import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
const commit = execFileSync('git', ['-C', '../agyhakimipara', 'rev-parse', 'v4.9.10^{commit}'], {
  encoding: 'utf8',
}).trim();
assert.equal(commit, '8b8878eab1ced5b8e4d557e9f41afa59c7604b84');

type Wake = typeof import('../src/core/bridge/wake-prompt-and-scheduler.js');
type Ports = Parameters<Wake['createWakePromptAndScheduler']>[0];
const key = 'group:3333';
const now = 1767000000000;
const root = fs.mkdtempSync(path.resolve('.runtime-ts/.wake-check-'));
try {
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
  const load = async (base: string): Promise<Wake> =>
    import(pathToFileURL(path.join(base, 'src/bridge/wake-prompt-and-scheduler.js')).href);
  const old = await load(root),
    current = await load(path.resolve('.runtime-ts'));
  const baseline = exercise(old);
  const actual = exercise(current);
  assert.deepEqual(actual, baseline);
  console.log(
    'Matched',
    actual.prompts.length,
    'wake prompts with audit sections, deduplication, role rotation, message history and event order',
  );
} finally {
  fs.rmSync(root, { recursive: true, force: true, maxRetries: 4 });
}

function exercise(mod: Wake) {
  const date = Date.now,
    random = Math.random;
  Date.now = () => now;
  Math.random = () => 0.37;
  try {
    const events: unknown[] = [];
    const st = {
      recentMessages: [],
      unread: [],
      lastUnreadSeq: 0,
      agentToken: 'test',
      wakeConfig: { mode: 'active', triggers: { atMention: true } },
      activeTopics: [],
      loreStickyState: { old: 1 },
    };
    let role = '导游';
    const empty = () => '';
    const yes = () => true;
    const no = () => false;
    const noop = () => {};
    const ports = {
      TURN_BUSY_LEASE_MS: 10000,
      MAX_SEEN_MESSAGE_IDS: 10,
      cfg: {
        socialV2: {
          enabled: true,
          context: { recentLimit: 3, unreadLimit: 2 },
          fastPath: { enabled: true, fastReplyTag: true, promptDiet: true, deltaSnapshot: true },
          memoryV2: { enabled: true },
          sticker: { enabled: false },
        },
      },
      socialV2: { paused: false, conversations: new Map([[key, st]]) },
      seenMessageIds: new Set(),
      selfRefShownSessions: new Set(),
      activeTurnReadOnlyLeases: new Map(),
      hostLookupUsedKeys: new Set(),
      pendingFactCheckByKey: new Map(),
      pendingIdiomByKey: new Map(),
      pendingNcmEventByKey: new Map(),
      pendingWakeKeys: new Set(),
      wakeConfigUpdatedKeys: new Set(),
      markReadCalledKeys: new Set(),
      wakeConfigMissCount: new Map(),
      messageMediaStore: new Map(),
      promptQueues: new Map(),
      v2TurnStartAt: new Map(),
      collectors: new Map(),
      turnLeaseNoted: new Set(),
      getState: () => ({ sessions: {} }),
      getCurrentMode: () => 'reserved2',
      getSelfUserId: () => '8000',
      getSocialV2State: () => st,
      saveSocialV2State: () => events.push('save'),
      canonicalV2Key: (k: string) => k,
      rememberSeenForwardIds: (_k: string, ids: string[]) => ids,
      isOwnerQqSessionKey: no,
      isOwnerChatSessionKey: no,
      isOwnerPrivateSessionKey: no,
      isOwnerUser: no,
      allowed: yes,
      isSessionAllowedInCurrentMode: yes,
      v2ToolEnabled: yes,
      resolveSessionRole: () => role,
      roleForWake: () => ({ text: '扮演' + role, full: true }),
      selfIdentityTextV2: () => '当前身份' + role,
      isCliProcessIdentityBound: yes,
      extractContextQueryV2: () => '去哪里看海',
      formatMemoryV2: () => '一起去海边',
      sharedMemory: { buildPromptInjection: () => '共享片段' },
      sqliteMemory: {
        getRecallRevision: () => 1,
        buildPromptInjection: () => '长期记忆',
        getMemberAffinity: () => 55,
        recordEvent: (e: unknown) => events.push(e),
      },
      lorebookManager: { buildPromptInjection: () => '世界书片段' },
      companionState: {
        buildPromptInjection: empty,
        buildPromptLine: () => '正在散步',
        recordChatInteraction: (e: unknown) => events.push(e),
      },
      agyDailySchedule: { buildPromptInjection: empty, getActiveStudioLinkText: empty },
      groupStyleManager: { buildPromptInjection: empty },
      refImageStore: {
        getStudioConfig: () => ({ enabled: false }),
        listSummaries: () => [],
        matchByText: () => [],
      },
      ncmTogether: { getState: () => ({ enabled: false }), getSongCard: () => null },
      extensionManager: null,
      ownerProactiveScheduler: { getOwnerProactiveSchedule: () => ({}) },
      getStickerEntries: () => [],
      getVisibleStickerEntries: () => [],
      getSelfNickCandidates: () => ['导游'],
      resolveSessionPromptHintsV2: () => ({ participationHintEnabled: true, proactiveHintEnabled: true }),
      formatParticipationV2: () => '参与度片段',
      formatInitialPromptV2: () => '初始提示',
      replyTimingV2: () => ({ remainingQuietMs: 0 }),
      buildTimeSenseLine: () => '下午',
      ensureOwnerProactiveState: () => ({}),
      wakeReasonSeq: () => 4,
      findV2MessageBySeq: () => st.unread.at(-1),
      isGroupMutedNow: no,
      log: noop,
    };
    const api = mod.createWakePromptAndScheduler(ports as unknown as Ports);
    for (const id of [1, 2, 2, 3, 4])
      api.appendSocialV2Message(
        key,
        '朋友',
        '原文' + id,
        '去哪里看海' + id,
        false,
        false,
        id,
        [],
        '3001',
        [],
        now - 500,
        false,
        id === 4 ? 3 : null,
      );
    assert.equal(st.lastUnreadSeq, 4);
    assert.equal(st.recentMessages.length, 3);
    assert.equal(st.unread.length, 2);
    const prompts = [];
    for (const reason of [
      'bootstrap',
      'atMention:4',
      'timeout',
      'replyCheck',
      'group_increase',
      'poke',
      'fact_check',
      'fact_check_auto',
      'idiom_analyze',
      'ncmSoloOpen',
      'ncmTrackChange',
      'rotation',
      'direct',
      'budget',
    ]) {
      if (reason === 'rotation') role = '翻译';
      const auditSections = {},
        dietMeta = {};
      const prompt = api.buildWakePromptV2(
        key,
        ['rotation', 'direct', 'budget'].includes(reason) ? 'atMention:4' : reason,
        {
          auditSections,
          dietMeta,
          dietActive: true,
          dietCursor: {},
          directSeq: reason === 'direct' ? 4 : null,
          rotatedReason: reason === 'rotation' ? 'manual' : '',
          maxPromptChars: reason === 'budget' ? 800 : Infinity,
        },
      );
      assert(prompt.length > 0);
      if (reason === 'rotation') assert(prompt.includes('翻译'));
      prompts.push({ reason, prompt, auditSections, dietMeta });
    }
    return { keys: Object.keys(api), events, st, prompts };
  } finally {
    Date.now = date;
    Math.random = random;
  }
}
