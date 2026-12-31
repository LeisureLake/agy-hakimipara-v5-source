import type { Wake } from './social-state-storage.js';
import type { Sticker } from '../sticker-lib.js';
import { evaluateGroupSmartChime } from '../group-enhancements.js';
import { parsePlatformKey, isPrivateSessionKey } from '../platform-key.js';
import { canShortenQuestionWindow, normalizeMessageMergeConfig } from '../message-merge.js';
import { buildStickerContext } from '../sticker-lib.js';
import { evaluateQuotaBrake } from './quota-brake.js';
import { lookupFriendProactiveConfig } from '../friend-proactive.js';
import { recordCatchReplyParticipant, evaluateCatchReplyFollowup } from './wake-scheduler-helpers.js';

export type Id = string | number;
export type Row = Parameters<typeof canShortenQuestionWindow>[0][number] & {
  seq: number;
  time: number;
  messageId?: Id | null;
  senderId?: Id;
  sender?: string;
  isOwner?: boolean;
  media?: unknown[];
  forwardIds?: Id[];
  quoteTargetIsSelf?: boolean;
  mergeBody?: string;
};
export type Pending = { reason: string; seq: number; queuedAt: number; pinned?: { sender: Id | undefined; message: Id | null | undefined } };
export type Direct = { msg: Row; text: string; intakeClear(): boolean };
export type Merge = ReturnType<typeof normalizeMessageMergeConfig>;
export type Owner = { syncEnabled?: boolean; ownerQQ?: Id; ownerQq?: Id; ownerWechatId?: string };
export type Timer = NodeJS.Timeout;
export type Chime = NonNullable<Parameters<typeof evaluateGroupSmartChime>[0]>;
export type Conversation = NonNullable<Chime['st']> &
  Parameters<typeof recordCatchReplyParticipant>[0] & {
    loreStickyState?: Record<string, number>;
    recentMessages: Row[];
    unread: Row[];
    lastUnreadSeq: number;
    wakeConfig: Wake;
    agentToken: string;
    wakeTimes?: number[];
    postMuteWaitExplicitAt?: boolean;
    _promptDietCursor?: { convId: string; turnsSinceFull: number };
    _lastTypingStatusAt?: number;
    pendingWakeTimer?: Timer | null;
    sleepTimer?: Timer | null;
    replyCheckTimer?: Timer | null;
    proactiveTimer?: Timer | null;
    ownerWakeUpTimer?: Timer | null;
    rateLimitRetryTimer?: Timer | null;
    pendingWakeFirstAt: number;
    pendingWakeDeadlineAt: number;
    pendingWakeImmediateDeadlineAt: number;
    pendingWakeTriggerSeq?: number;
    pendingDirectSender?: string;
    pendingWakeReason: string | null;
    pendingWakeReasons?: Pending[];
    friendProactiveNextCheckAt?: number;
    friendProactiveUnanswered?: number;
    friendProactiveLastTriggerAt?: number;
    notInGroup?: boolean;
    lastIncomingAt?: number;
    lastAiReplyAt?: number;
    pendingThoughts?: { expiresAt?: number }[];
  };
export type Config = Parameters<typeof lookupFriendProactiveConfig>[0] & {
  ownerQQ?: Id;
  wechat?: { ownerWechatId?: string };
  proactiveGroupIds?: Id[];
  stateDir?: string;
  semanticAux?: { enabled?: boolean; embeddingEnabled?: boolean };
  socialV2?: {
    enabled?: boolean;
    activePreset?: string;
    autoReplyCheckMs?: number;
    smartChime?: NonNullable<Chime['config']> & { dynamicCadence?: boolean; minCooldownMs?: number };
    wake?: NonNullable<Parameters<typeof normalizeMessageMergeConfig>[0]> & {
      preSleepWaitEnabled?: boolean;
      preSleepWaitMs?: number;
      maxWakePerHour?: number;
      maxWakePerMinute?: number;
      punctFastWaitMs?: number;
      privateMessageMergeWaitMs?: Id;
      directBatchWindowMs?: number;
      quotaBrake?: NonNullable<Parameters<typeof evaluateQuotaBrake>[0]>['config'];
    };
    fastPath?: Partial<
      Record<
        | 'enabled'
        | 'speculativePromptPrebuild'
        | 'promptDiet'
        | 'directAtTurbo'
        | 'punctFastDebounce'
        | 'debouncePrewarm'
        | 'adaptiveQuestions'
        | 'smartMergeCadence'
        | 'adaptiveMerge',
        boolean
      >
    >;
    memoryV2?: {
      enabled?: boolean;
      linkedGroups?: string[];
      injectMaxChars?: number;
      suppressRecentRepeats?: boolean;
    };
    sticker?: {
      enabled?: boolean;
      includeInPrompt?: boolean;
      promptMaxStickers?: number;
      includeBuiltinStickers?: boolean;
      disabledPacks?: string[];
      collect?: { shareAcrossGroups?: boolean };
    };
    send?: { typingStatus?: boolean };
    proactive?: Partial<NonNullable<ReturnType<typeof lookupFriendProactiveConfig>>> & {
      ownerPrivateEnabled?: boolean;
      friendPrivateEnabled?: boolean;
    };
  };
};
export type Event = Parameters<typeof evaluateCatchReplyFollowup>[2] & {
  user_id?: Id;
  self_id?: Id;
  sender?: { user_id?: Id; card?: string; nickname?: string };
};
export type Predicate = (key: string) => boolean;
export type Base = {
  cfg: Config;
  ownerContext?: {
    isTargetKey?: Predicate;
    getLatestContext(key: string): { name: string } | null;
  } | null;
  isGroupMutedNow: Predicate;
  checkOwnerChat: Predicate;
  isOwnerPrivateSessionKey: Predicate;
  getSocialV2State(key: string): Conversation;
  resolveSessionWakeOverrideV2(key: string): { preset?: string; proactiveDisabled?: boolean } | null;
  resolveSessionRole(key: string): string;
  log(...args: unknown[]): void;
};
export type Save = (opts: { key: string }) => void;
export type TriggerPorts = Base & {
  STATE_DIR?: string;
  getSelfUserId(): Id;
  hasAtAllWithoutExplicitSelf(message: Event['message'], self: string): boolean;
  saveSocialV2State: Save;
  getSelfNickCandidates(key: string): string[];
  isOwnerUser(user: string, platform: string): boolean;
  isDirectedAtAi: Predicate;
  confirmedSlangListV2(key: string, opts: { query: string; limit: number }): { content: string }[];
  buildV2TargetTokenHeader(key: string, token: string): string;
  selfIdentityTextV2(key: string): string;
  parsePlatformKey: typeof parsePlatformKey;
  isPrivateSessionKey: typeof isPrivateSessionKey;
};
export type Delivery = { confirmMemory?: (() => void) | undefined };
export type Bundle = Delivery & {
  seq: number;
  unreadLen: number;
  query: string;
  roleName: string;
  useDietGuess: boolean;
  computedAt: number;
  sqliteMemText: string | null;
  stickerCtxText: string;
  loreText: string | undefined;
};
export type Source = {
  state: WeakRef<Conversation>;
  context: string;
  asyncRecall: boolean;
  revision: unknown;
  delivery: Delivery;
};
export type RuntimePorts = Base & {
  TURN_BUSY_LEASE_MS: number;
  ACTIVE_WAIT_LEASE_MS?: number;
  socialV2: { paused: boolean; conversations: Map<string, Conversation> };
  sqliteMemory?: {
    recallAsync?: (...args: never[]) => Promise<unknown>;
    getRecallRevision?(): unknown;
    buildPromptInjection?(opts: {
      scope: string;
      query: string;
      speakerId: string;
      ownerInterop: Owner | null;
      maxChars: number;
      linkedGroups: string[];
      recordTrace: false;
      delivery: Delivery;
      promptProfile: string;
      recentContext: string[];
      suppressRecentRepeats: boolean;
    }): string;
  };
  semanticAux?: {
    chatJson?(opts: { systemPrompt: string; userPrompt: string; timeoutMs: number }): Promise<{ summary?: string }>;
  };
  stickerVectorIndex?: {
    getStickerVectorScoresSync?(query: string): NonNullable<Parameters<typeof buildStickerContext>[3]>['vectorScores'];
  } | null;
  extensionManager?: { hasHook?(name: string): boolean | Promise<boolean>; prewarmWakeQuota?(): unknown };
  ownerProactiveScheduler: { getOwnerProactiveSchedule(): object };
  lorebookManager?: null | {
    buildPromptInjection(opts: {
      roleName: string;
      sessionState: Conversation;
      query: string;
      recentTexts: string[];
      charName: string;
      userLabel: string;
      maxChars: number;
    }): string;
  };
  activeWaits: Map<string, number>;
  pendingWakeKeys: Set<string>;
  wakeConfigUpdatedKeys: Set<string>;
  markReadCalledKeys: Set<string>;
  wakeConfigMissCount: Map<string, number>;
  messageMediaStore: { clear(): void };
  promptQueues: Map<string, { running: boolean; queue: unknown[] }>;
  v2TurnStartAt: Map<string, number>;
  collectors: { has(id: string): boolean };
  turnLeaseNoted: Set<string>;
  getState(): { sessions: Record<string, string> };
  getCurrentMode(): string;
  getStickerEntries(): Sticker[];
  getBotForKey(key: string): { setInputStatus?(id: string, status: number): unknown } | null;
  canonicalV2Key(key: string): string | null;
  isOwnerQqSessionKey: Predicate;
  getOwnerInteropContext(): Owner | null;
  saveSocialV2State?: Save | null;
  extractContextQueryV2(st: Conversation): string;
  getVisibleStickerEntries(items: Sticker[], key: string): Sticker[];
  rollbackFactCheckAutoCooldown(key: string, reason: string): void;
  isSessionAllowedInCurrentMode: Predicate;
  clearAllPendingWakeLeases(): void;
  ensureWakeableV2(st: Conversation, opts: { key: string }): void;
  isIdleAgyGroup?: Predicate | null;
  prewarmSessionForWake?: ((key: string) => Promise<unknown> | void) | null;
  prewarmWakeTransport?(): void;
  prewarmWakeInputs?: ((key: string, reason: string, st: Conversation, ticket: object) => void) | null;
  scheduleOwnerProactiveV2(key: string): void;
  clearOwnerAlarmTimers(st: Conversation): void;
  wakeRateLimitV2(key: string, reason: string, st: Conversation, now: number): { waitMs: number };
  sendWakePromptV2(key: string, reason: string, scheduledAt?: number, ctx?: null, token?: object, seq?: number): Promise<unknown>;
};
export type SchedulerServices = {
  policy: Pick<RuntimePorts,
    | 'sqliteMemory' | 'TURN_BUSY_LEASE_MS' | 'ACTIVE_WAIT_LEASE_MS' | 'cfg' | 'socialV2'
    | 'semanticAux' | 'stickerVectorIndex' | 'extensionManager' | 'ownerProactiveScheduler'
    | 'lorebookManager'
  >;
  activity: Pick<RuntimePorts,
    | 'markReadCalledKeys' | 'wakeConfigUpdatedKeys' | 'wakeConfigMissCount' | 'pendingWakeKeys'
    | 'messageMediaStore' | 'v2TurnStartAt' | 'collectors' | 'turnLeaseNoted' | 'activeWaits'
    | 'promptQueues'
  >;
  identity: Pick<RuntimePorts,
    | 'getCurrentMode' | 'canonicalV2Key' | 'getState' | 'getStickerEntries' | 'getBotForKey'
    | 'checkOwnerChat' | 'isOwnerQqSessionKey' | 'isOwnerPrivateSessionKey'
    | 'getOwnerInteropContext'
  >;
  conversation: Pick<RuntimePorts,
    | 'getSocialV2State' | 'saveSocialV2State' | 'ensureWakeableV2' | 'clearAllPendingWakeLeases'
    | 'getVisibleStickerEntries' | 'resolveSessionWakeOverrideV2' | 'resolveSessionRole'
    | 'extractContextQueryV2' | 'rollbackFactCheckAutoCooldown' | 'isSessionAllowedInCurrentMode'
    | 'isGroupMutedNow'
  >;
  dispatch: Pick<RuntimePorts,
    | 'ownerContext' | 'log' | 'isIdleAgyGroup' | 'prewarmSessionForWake' | 'prewarmWakeTransport'
    | 'prewarmWakeInputs' | 'scheduleOwnerProactiveV2' | 'clearOwnerAlarmTimers'
    | 'wakeRateLimitV2' | 'sendWakePromptV2'
  >;
};

export function resolveSchedulerPorts(parts: SchedulerServices) {
  const {
    TURN_BUSY_LEASE_MS, ACTIVE_WAIT_LEASE_MS = 900_000, cfg, socialV2, sqliteMemory, semanticAux,
    stickerVectorIndex = null, extensionManager, ownerProactiveScheduler, lorebookManager,
  } = parts.policy;
  const {
    activeWaits, pendingWakeKeys, wakeConfigUpdatedKeys, markReadCalledKeys, wakeConfigMissCount,
    messageMediaStore, promptQueues, v2TurnStartAt, collectors, turnLeaseNoted,
  } = parts.activity;
  const {
    getState, getCurrentMode, getStickerEntries, getBotForKey, canonicalV2Key, checkOwnerChat,
    isOwnerQqSessionKey, isOwnerPrivateSessionKey, getOwnerInteropContext,
  } = parts.identity;
  const {
    getSocialV2State, saveSocialV2State = null, resolveSessionWakeOverrideV2, resolveSessionRole,
    extractContextQueryV2, getVisibleStickerEntries, rollbackFactCheckAutoCooldown,
    isSessionAllowedInCurrentMode, isGroupMutedNow, clearAllPendingWakeLeases, ensureWakeableV2,
  } = parts.conversation;
  const {
    isIdleAgyGroup, prewarmSessionForWake, ownerContext = null, prewarmWakeTransport,
    prewarmWakeInputs, scheduleOwnerProactiveV2, clearOwnerAlarmTimers, wakeRateLimitV2,
    sendWakePromptV2, log,
  } = parts.dispatch;
  return {
    TURN_BUSY_LEASE_MS,
    ACTIVE_WAIT_LEASE_MS,
    cfg,
    socialV2,
    sqliteMemory,
    semanticAux,
    stickerVectorIndex,
    extensionManager,
    ownerProactiveScheduler,
    lorebookManager,
    activeWaits,
    pendingWakeKeys,
    wakeConfigUpdatedKeys,
    markReadCalledKeys,
    wakeConfigMissCount,
    messageMediaStore,
    promptQueues,
    v2TurnStartAt,
    collectors,
    turnLeaseNoted,
    getState,
    getCurrentMode,
    getStickerEntries,
    getBotForKey,
    canonicalV2Key,
    checkOwnerChat,
    isOwnerQqSessionKey,
    isOwnerPrivateSessionKey,
    getOwnerInteropContext,
    getSocialV2State,
    saveSocialV2State,
    resolveSessionWakeOverrideV2,
    resolveSessionRole,
    extractContextQueryV2,
    getVisibleStickerEntries,
    rollbackFactCheckAutoCooldown,
    isSessionAllowedInCurrentMode,
    isGroupMutedNow,
    clearAllPendingWakeLeases,
    ensureWakeableV2,
    isIdleAgyGroup,
    prewarmSessionForWake,
    ownerContext,
    prewarmWakeTransport,
    prewarmWakeInputs,
    scheduleOwnerProactiveV2,
    clearOwnerAlarmTimers,
    wakeRateLimitV2,
    sendWakePromptV2,
    log,
  };
}
export type Ports = ReturnType<typeof resolveSchedulerPorts>;
