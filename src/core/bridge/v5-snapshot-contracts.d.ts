import type { normalizeLongMessageFoldConfig } from '../qq-model-view.js';
import type { evaluateFactCheckCacheEligibility } from '../fact-check.js';
import type { formatOwnerLabel } from './config-and-token-guard.js';
import type { createMediaPipeline, Media } from './media-pipeline.js';
import type { Live } from './social-v2-persistence.js';
export type Id = string | number;
type Channel = 'qq' | 'wechat';
export type Row = {
  seq?: number;
  afterSeq?: number;
  messageId?: Id | null;
  time: number;
  text: string;
  plain: string;
  sender: string;
  isSelf: boolean;
  userId?: Id | null;
  atSelf?: boolean;
  quoteTargetIsSelf?: boolean;
  extensionEvent?: boolean;
  [field: string]: unknown;
};
type Unread = Row & { seq: number };
export type Brief = { seq?: number; messageId?: Id | null; [field: string]: unknown };
export type Cursor = {
  unread: { seq: number }[];
  lastUnreadSeq: number;
  lastReadThroughSeq: number;
  lastDeliveredExtSeq?: number;
  modelSeenSeqs?: Set<number>;
};
export type State = Omit<Live, 'recentMessages' | 'unread'> & {
  unread: Unread[];
  recentMessages: Row[];
  lastReadSeq?: number;
  seq?: number;
  lastDeliveredExtSeq?: number;
  notInGroup?: boolean;
  lastDeliveryFeedback?: { mode: string; at: number };
  _pendingScoreBlocks?: string[];
  lastWakeOwnerCtx?: { isOwner?: boolean; triggerUserId?: Id };
  lastAffectionEvalAt?: number;
};
export type Poke = {
  sender: string;
  userId: Id | null;
  targetId: Id | null;
  targetIsSelf: boolean;
  isOwner?: boolean;
  groupId?: Id | null;
  action?: string;
  suffix?: string;
};
export type Notice = {
  notice_type: string;
  _channel?: string;
  group_id?: Id;
  groupId?: Id;
  user_id?: Id;
  userId?: Id;
  self_id?: Id;
  sub_type?: string;
  duration?: number;
  operator_id?: Id;
};
export type ExtensionRecord = {
  userMessage?: {
    sender: string;
    text: string;
    plain: string;
    userId: Id | null;
    messageId: Id | null;
    time: number;
    isOwner: boolean;
    quoteTargetIsSelf: boolean;
  } | null;
  replies?: { historySummary?: string | undefined; reply?: string | undefined; messageId?: Id }[];
};
export type Sent = string[] & { messageIds?: Id[] };
export type Packet = {
  messages: Brief[];
  recent: Brief[];
  now: string;
  newestAgo?: string;
  unreadCount: number;
  includedUnreadCount: number;
  readThroughSeq: number;
  partial: boolean;
  skippedOlderUnreadCount?: number;
  lastSelfDelivery?: string;
};
export type SnapshotOptions = {
  minRecentAfterSeq?: number;
  snapshotLimit?: number;
  triggerSeq?: number;
  wakeReason?: string;
  deltaSeenSeqs?: Set<number>;
  deltaAnchorRecent?: number;
};
export type Job = { ready: (import('../v5/image-plan.js').AnimationInfo & { filePath: string; messageId: Id })[]; done: Promise<void> };
type Pipeline = ReturnType<typeof createMediaPipeline>;
export type Image = Awaited<ReturnType<Pipeline['fetchMediaData']>>[number];
type Pending = Parameters<typeof evaluateFactCheckCacheEligibility>[0] & {
  at: number;
  fingerprint?: string;
  mode?: string;
  preview?: string;
  turnActive?: boolean;
  deferredSave?: object | null;
  targetMessageRefs?: Id[];
};
type Profile = {
  affinityLocked?: boolean;
  affinity?: number;
  trust?: number;
  intimacy?: number;
  affinityStage?: { label?: string };
};
type Assessment = {
  delta?: number;
  trustDelta?: number;
  intimacyDelta?: number;
  emotionTag?: string;
  emotionLabel?: string;
  milestone?: string;
  isFriendlyBanter?: boolean;
  reason?: string;
};
export type Config = Parameters<typeof formatOwnerLabel>[0] & {
  socialV2?: {
    context?: Record<string, unknown> & {
      inlineWakeMessages?: boolean;
      longMessageFold?: Parameters<typeof normalizeLongMessageFoldConfig>[0];
    };
    memoryV2?: { enabled?: boolean };
    affection?: { enabled?: boolean; llmEvalEnabled?: boolean; autoBackgroundEval?: boolean };
    groupWelcome?: { enabled?: boolean };
    wake?: { staleChatMinutes?: number; staleSilentMinutes?: number };
    wait?: { minQuietAfterNewMs?: number; maxMs?: number };
  };
};
export interface SnapshotDeps {
  botLoopGuard?: { noteSelfReply?(key: string, at: number): void } | null;
  STATE_DIR: string;
  SEND_TIMEOUT_MS: number;
  getCfg(): Config;
  getCurrentMode(): string;
  getSocialV2(): { paused: boolean; conversations: ReadonlyMap<string, State> };
  getSelfUserId(): string;
  getSelfDisplayName(): string;
  getWechatSelfName?: (() => string) | null;
  getCachedSelfGroupCard?: ((key: string) => string) | null;
  getGroupNameByKey?: ((key: string) => string) | null;
  getBot(): {
    call(method: string, params: { user_id: number }, opts: { timeoutMs: number }): Promise<{ nickname?: string }>;
  };
  getBotForKey(key: string): {
    sendGroupMessage(gid: number, segments: object[], options?: ReturnType<typeof import('./config-and-token-guard.js').qqSendOptions>): Promise<{ message_id?: Id }>;
  };
  getJoinRequestManager(): { markExternalGroupIncrease?(gid: Id, uid: Id, operator: Id): void } | null;
  wechatHealth: { nickname?: string; selfId?: Id };
  sqliteMemory: {
    recordEvent(event: object): void;
    getMemberDetail(opts: { groupId: string; userId: string }): { profile?: Profile } | null;
    applyAffectionDelta(opts: object): void;
  };
  semanticAux: { evaluateAffectionWithLlm(opts: object): Promise<Assessment> };
  companionState: { recordChatInteraction?(opts: object): void; nudgeMood(opts: object): void };
  extensionManager: { runHook(name: string, opts: object): Promise<unknown> } | null;
  factCheckStore: { saveRecord(opts: object): void };
  trpgStore?: {
    tabletop?: { settleSolvedSoup?(key: string): void };
    logs?: { isRecording?(key: string): boolean; recordLine(key: string, opts: object): void };
  } | null;
  pendingFactCheckByKey: Map<string, Pending>;
  groupWelcomeTracker: {
    evaluate(input: object): { shouldWelcome: boolean; mode?: string; text?: string };
  };
  parsePlatformKey: typeof import('../platform-key.js').parsePlatformKey;
  isGroupSessionKey(key: string): boolean;
  convKey(kind: string, id: Id, channel: Channel): string;
  canonicalV2Key(key: string): string | null;
  allowed(kind: string, id: Id, cfg: Config, channel: Channel): boolean;
  modeAllowed(key: string, kind: string, id: string, cfg: Config, mode: string, channel: Channel): boolean;
  shouldBlockSilentReply(key: string): boolean;
  getSocialV2State(key: string): State;
  saveSocialV2State(opts?: { key: string }): void;
  isOwnerQqSessionKey(key: string): boolean;
  isOwnerChatSessionKey?(key: string): boolean;
  onOwnerPrivateIncomingV2(key: string, st: State, text: string): void;
  onOwnerPrivateSentV2(key: string, st: State, messages: Sent): void;
  onOwnerCrossChannelBubble?: ((key: string, dir: 'out', text: string) => void) | null;
  recordSlangUsedOnSendV2?: ((key: string, st: State, messages: Sent) => void) | null;
  recordSmartChimeReply(st: State, opts: { count: number; now: number }): void;
  redactKnownTokensOnly(text: string): string;
  resolveSessionRole(key: string): string | null;
  clearSocialV2Timers(key: string): void;
  cancelSocialTimers(key: string): void;
  drainPromptQueue(key: string, reason: string): void;
  resolveGroupMemberName(group: number, uid: string, channel: Channel): Promise<string | null>;
  sanitizeDisplayName(raw: string): string;
  appendSocialV2Message(
    key: string,
    sender: string,
    text: string,
    plain: string,
    quote: boolean,
    owner: boolean,
    id: null,
    media: Media[],
    userId: string,
    forwardIds: string[],
  ): void;
  scheduleWakeV2(key: string, reason: string): void;
  captureSendGuard(key: string, opts: { ai: boolean; explicitAllow: boolean }): () => void;
  text(value: string): object;
  withTimeout<T>(task: Promise<T>, ms: number, label: string): Promise<T>;
  rememberSelfSentMessageId(key: string, id?: Id): void;
  describeAge(time: number, now: number): string;
  compactModelMessage(
    row: Row,
    opts: {
      now: number;
      isOwnerPrivate: boolean;
      longMessageFold: ReturnType<typeof normalizeLongMessageFoldConfig>;
    },
  ): Brief;
  findMessageMedia: Pipeline['findMessageMedia'];
  fetchMediaData: Pipeline['fetchMediaData'];
  preferAnimatedVideo?(): boolean;
  v2ToolEnabled(key: string): boolean;
  suggestQuietMsV2(st: State): number;
  isLiftBanEvent: object;
  shouldWelcomeGroupSession(cfg: { enabled?: boolean } | undefined, key: string): boolean | undefined;
  ownerContext?: {
    isTargetKey(key: string): boolean;
    getActiveScopeId(key: string): string;
    recordDeliveredText(key: string, texts: string[]): void;
    filterMessagesForScope(key: string, rows: Row[]): Row[];
  } | null;
  appendActivity(s: string): void;
  log(...args: unknown[]): void;
}

/** All optional handlers have explicit defaults after normalizeSnapshotDeps. */
export type RuntimeDeps = Required<SnapshotDeps>;
