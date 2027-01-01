import type { canBackfillVision } from '../async-vision-backfill.js';
import type { attachReplyTicket } from './reply-ticket.js';
import type { selectWakeWindow } from './send-chain-utils.js';
import type { canBudgetHistory } from './simple-question-budget.js';
import type { buildLongForwardNodes, shouldPackLongForward } from '../group-enhancements.js';
import type { buildProviderPersonaBlock } from '../owner-context.js';
import type { isQqFaceEnabled } from '../qq-faces.js';

export type Id = string | number;
export type Hints = { participationHintEnabled?: boolean; proactiveHintEnabled?: boolean };
export type Config = Parameters<typeof canBackfillVision>[0] &
  NonNullable<Parameters<typeof isQqFaceEnabled>[0]> & {
    sendDelayMs: number;
    wechat?: { selfName?: string };
    role?: {
      injectEveryNWakes?: number;
      injectDedupeWindowMs?: number;
      lockPrefixInActiveConv?: boolean;
      reanchorIdleMs?: number;
    };
    agy?: { mode?: string; backendMode?: string; maxPromptChars?: number };
    semanticAux?: {
      embeddingEnabled?: boolean;
      embeddingBackend?: string;
      embeddingBaseUrl?: string;
      embeddingModel?: string;
      historyEmbedTimeoutMs?: number;
      wakeEmbedTimeoutMs?: number;
    };
    socialV2?: {
      enabled?: boolean;
      longForward?: Parameters<typeof shouldPackLongForward>[1];
      wait?: { defaultQuietMs?: number };
      wake?: Hints & { sessionHintOverrides?: Record<string, Hints>; preSleepWaitEnabled?: boolean };
      memoryV2?: { enabled?: boolean; groupEpisodes?: boolean };
      fastPath?: {
        explicitImagePreCacheTimeoutMs?: number;
        preCacheTimeoutMs?: number;
        wakePrepareTimeoutMs?: number;
        shortChatSkipRemoteEmbed?: boolean;
        enabled?: boolean;
        debouncePrewarm?: boolean;
        deltaSnapshot?: boolean;
        promptDiet?: boolean;
        dynamicPromptBudget?: boolean;
        simpleQuestionCompact?: boolean;
        clientLsSlimMcp?: boolean;
        geminiQuickModel?: string;
        openaiQuickModel?: string;
      };
      tools?: { getImages?: boolean; getMessageDetail?: boolean; waitMessages?: boolean };
    };
  };
export type BotReceipt = { message_id?: Id };
export type Bot = {
  _connectionEpoch?: number;
  call(
    action: string,
    input: { group_id: number; messages: ReturnType<typeof buildLongForwardNodes> },
    opts: { timeoutMs: number },
  ): Promise<BotReceipt>;
  sendGroupMessage(id: number, segments: object[], options?: {timeoutMs:number;deadlineMs:number}): Promise<BotReceipt>;
  sendPrivateMessage(id: number, segments: object[], options?: {timeoutMs:number;deadlineMs:number}): Promise<BotReceipt>;
};
export type Segment = { type: string; data: { id?: Id; text?: string } };
export type OnSent = (id: Id) => void;
export type SendOptions = {
  ai?: boolean;
  segments?: Segment[] | null;
  ownerReplyId?: string;
  checkCurrentTarget?: (() => boolean) | null;
  forwardMode?: string;
  onSentMessageId?: OnSent | null;
};
export type Ticket = Parameters<typeof attachReplyTicket>[0];
export type Media = { kind: string; type?: string };
export type Row = Omit<Parameters<typeof canBudgetHistory>[1]['unread'][number], 'media'> & {
  sender?: string;
  user_id?: Id;
  senderId?: Id;
  recalled?: boolean;
  time?: number;
  media?: Media[];
  replyToMessageId?: Id;
  replyTo?: Id;
  folded?: boolean;
};
export type Fact = { content?: string; [field: string]: unknown };
export type Image = import('./image-plan.js').AnimationInfo & { filePath: string; messageId: Id };
export type Episode = { explicit: boolean; block: string };
export type ModelRow = Partial<Omit<Row, 'messageId' | 'forwardIds' | 'userId'>> & {
  messageId?: Id | null;
  forwardIds?: Id[];
  userId?: string | null;
};
export type Snapshot = {
  messages: ModelRow[];
  recent: ModelRow[];
  partial: boolean;
  readThroughSeq: number;
  skippedOlderUnreadCount?: number;
  preCachedImages?: Image[];
  _skippedUnreadMsgs?: Row[];
};
export type Cursor = {
  lastDeliveredSeq: number;
  convId: string;
  rotationCount: number;
  sessionId: string;
  awaitingBind: boolean;
  turnsSinceFull: number;
  lastEpisode: string;
  lastSqliteMemSig: string;
  lastSharedMemSig: string;
  lastAmbientContextSig: string;
  lastScheduleSig?: string;
  lastCrossGroupSig: string;
  lastLoreSig: string;
  sqliteSkipStreak: number;
  sharedSkipStreak: number;
  ambientSkipStreak: number;
  crossGroupSkipStreak: number;
  loreSkipStreak: number;
  lastLegacySig?: string;
  legacySkips?: number;
};
export type DietMeta = {
  episode?: Episode | null;
  sqliteMemSig: string;
  sharedMemSig: string;
  sqliteSkipped: boolean;
  sharedSkipped: boolean;
  quickModel?: string;
  quickProvider?: string;
  guidedWake?: boolean;
  confirmMemory?(prompt: string): void;
  ambientContextSig?: string;
  sameDietSession?: boolean;
  scheduleSig?: string;
  ambientSkipped?: boolean;
  crossGroupSig?: string;
  crossGroupSkipped?: boolean;
  loreSig?: string;
  loreSkipped?: boolean;
  legacySig?: string;
  legacySkipped?: boolean;
  budgetTrimmed?: boolean;
};
export type Conversation = {
  key: string;
  agentToken: string;
  unread: Row[];
  recentMessages: Row[];
  lastUnreadSeq: number;
  lastReadThroughSeq: number;
  lastAiReplyAt?: number;
  pendingWakeTriggerSeq?: number;
  ownerProactive?: { forceTestWake?: boolean };
  carryoverSummary?: string;
  modelSeenSeqs: Set<number>;
  _promptDietCursor?: Cursor | null;
  activeTopics?: {
    text: string;
    lastMentionAt: number;
    participants: string[];
    pendingQuestion: string;
  }[];
  pendingThoughts?: { text: string; createdAt: number; expiresAt: number; motivation: string }[];
  memberImpressions?: Record<string, { traits?: string[]; lastSeenAt?: number; interactionCount?: number }>;
};
export type Extra = {
  participants?: Id[];
  pendingQuestion?: string;
  expiresAtMs?: number;
  motivation?: string;
  target?: Id;
};
export type Owner = { syncEnabled?: boolean; ownerQq?: Id; ownerQQ?: Id; ownerWechatId?: string };
export type Mask = NonNullable<Parameters<typeof buildProviderPersonaBlock>[0]> & {
  scopeId: string;
  name: string;
};
export type ActiveTurn = { sessionId: string; context: Mask };
export type Provider =
  | { active: true; ok: true; scopeChanged: boolean; turn: ActiveTurn | null; context: Mask }
  | { active: true; ok: false; error?: string }
  | { active: false };
export type Timing = NonNullable<ReturnType<typeof selectWakeWindow>['timing']> & { promptReadyAt?: number };
export type Options = Partial<Parameters<typeof selectWakeWindow>[2]> & {
  wakeReason?: string | undefined;
  triggerSeq?: number;
  consoleControl?: import('./console-turn.js').ControlFactory;
  prepTicket?: object;
  eventId?: Id;
  selfUserId?: Id;
  userText?: string;
  promptPreview?: string;
  media?: Media[];
  ownsLease?(): boolean;
  queueSignal?: AbortSignal;
  beforeDispatch?(): boolean;
  noOfflineQueue?: boolean;
  silent?: boolean;
  farewell?: boolean;
  skipProvider?: boolean;
  isProviderContinuation?: boolean;
  isSilentSummary?: boolean;
  lookupContinuation?: { priority: string; timing?: object };
  replyDelivery?: NonNullable<Ticket['delivery']>;
};
export type Result = {
  ok: boolean;
  queued?: boolean;
  retried?: boolean;
  transient?: boolean;
  skipped?: boolean;
  reason?: string;
  error?: string;
  command?: boolean;
};
export type Queued = {
  promptText: string;
  opts: Options;
  resolve(res: Result): void;
  reject(error: unknown): void;
};
export type Info = {
  expired?: boolean;
  ms?: number;
  vectorHits?: number;
  vectorReads?: number;
  cached?: boolean;
  joined?: boolean;
  skipped?: boolean;
};
export type Inputs = {
  triggerSeq: number;
  st: Conversation;
  access: string;
  token: string;
  seq: number;
  query: string;
  facts: { task: Promise<Fact[] | null>; info: Info; current(): boolean } | null;
  images: { task: Promise<Image[]>; info: Info } | null;
  messages: ModelRow[] | undefined;
};
export type Plan = {
  start: number;
  deferVision: boolean;
  access: string;
  ownerInterop: Owner | null;
  recallQuery: string;
  skipRemoteEmbed: boolean;
  recall: number;
  image: number;
};
export type Inject = { sig: string; n: number; convId?: string; lastAt?: number; lastFull?: boolean };
export type Sessions = { sessions: Record<string, string> };
export type Stats = {
  rotationCount: number;
  conversationId: string;
  convTurns: number;
  lastRotationReason?: string;
  running?: boolean;
};
export type Content = { type: string; text?: string; [field: string]: unknown };
export type Api = {
  backendMode: string;
  isExternalBackendActive?(): boolean;
  prewarmExternalConnection?(): void;
  getEffectiveBackend?(): string;
  rotateSessionConversation?(id: string, reason: string): { rotated: boolean; queued?: boolean };
  preparePromptTokens?(id:string): Promise<void>;
  getSessionContextStats?(id: string): Stats | null;
  checkAndRotateIfNeeded?(id: string): { rotated: boolean; reason: string; rotationCount: number };
  sessions: {
    prompt(input: {
      sessionId: string;
      mode: 'queue';
      content: Content[];
      silent: boolean;
      priority?: string;
      wakeTiming?: object | undefined;
      lookupContinuation?: boolean;
      guidedWake?: boolean;
      consoleControl?: import('./console-turn.js').ControlFactory | undefined;
      groupContext?: import('./shared-group-context.js').GroupContext;
      recallSignal?: AbortSignal;
      quickModel?: string;
      quickProvider?: string | undefined;
      promptPreview?: string;
    }): Promise<{
      result: {
        ok: boolean;
        value: { command?: { text: string } };
        error: { code: Id; message: string };
      };
    }>;
  };
};
export type Predicate = (key: string) => boolean;
export type Audit = Record<string, string>;
export type Embed = (text: string) => Promise<number[]>;
export type Ports = {
  SEND_TIMEOUT_MS: number;
  QUEUE_MAX: number;
  KNOWN_AGENT_TOKENS: Iterable<string>;
  EXTRA_PROTECTED_TOKENS: Iterable<string>;
  cfg: Config;
  api: Api;
  isAgyBackend: boolean;
  social: {
    silentContext?: Map<string, unknown>;
    pendingSummaries?: Map<string, unknown>;
    recentMessages?: Map<string, Row[]>;
    exitingSessions: Set<string>;
  };
  socialV2: { paused: boolean; conversations: Map<string, Conversation> };
  botPermissions: {
    evaluate(opts: {
      action: string;
      actorRole: string;
      groupId: string;
      sessionKey: string;
      commit: boolean;
    }): { allowed: boolean };
  };
  sqliteMemory: {
    recallAsync(opts: {
      scope: string;
      query: string;
      limit: number;
      includeDm: boolean;
      recentContext: string[];
      ownerUid: string;
      historyBudgetMs: number;
      ownerInterop: Owner | null;
      embedFn: Embed;
      embedTimeoutMs: number;
      skipRemoteEmbed: boolean;
      timing: Info;
    }): Promise<Fact[]>;
    episodes: {
      recall(input: {
        key: string;
        query: string;
        speaker: string;
        before: number;
        fresh: boolean;
      }): Episode | null;
      track(hit: Episode): void;
    };
  };
  semanticAux: { embedText: Embed };
  sharedMemory?: {
    buildPromptInjection(opts: {
      isOwnerSession: boolean;
      isGroupSession: boolean;
      contextQuery: string;
    }): string;
  };
  promptAudit: { record(input: { key: string; reason: string; sections: Audit }): void };
  elasticRollover?: {
    clearPreWashedSummary?(key: string): void;
    touchGroupActivity(key: string, opts: { isGroup: boolean; isBusy: Predicate }): void;
    consumePreWashedSummary(
      key: string,
      st: Conversation,
      opts: { rotationEpoch: number | undefined; sanitize: (s: string) => string },
    ): { summary: string; preWarmed?: boolean } | null;
  };
  wechatHealth?: { nickname?: string };
  pendingWakeKeys: Set<string>;
  pendingCarryoverReasons: Map<string, string>;
  queued: Map<string, (Options & { promptText: string })[]>;
  turnNoticeTimes: Map<string, number>;
  promptQueues: Map<string, { queue: Queued[]; running: boolean; active?: AbortController }>;
  getBot(): Bot;
  getBotForKey(key: string): Bot;
  isWechatKey: Predicate;
  getState(): Sessions;
  getDshReady(): boolean;
  getCurrentMode(): string;
  getSelfUserId(): Id;
  getSelfDisplayName(): string;
  getSelfNickname(): string;
  hasKnownTokenFragment: Predicate;
  redactSensitiveText(text: string): string;
  canonicalV2Key(key: string): string | null;
  allowed(kind: string, id: string, cfg: Config, platform: string): boolean;
  isOwnerQqSessionKey: Predicate;
  isOwnerChatSessionKey?: Predicate;
  rememberSelfSentMessageId(key: string, id: Id | undefined): void;
  markGroupMuted(key: string, duration: number, reason: string): void;
  sessionPolicy(key: string): string;
  isSessionAllowedInCurrentMode: Predicate;
  readRoleState(): { role: string | null; mode: string };
  groupStateDir?: string;
  resolveSessionRole(key: string): string | null;
  isDirectedAtAi: Predicate;
  saveSocialV2State(): void;
  proactiveTargetEnabled: Predicate;
  disarmPendingWakeLease(key: string): void;
  ensureSession(key: string): Promise<string>;
  enqueueForRetry(key: string, text: string, opts: Options): void;
  getSocialV2State(key: string): Conversation;
  extractContextQueryV2(st: Conversation): string;
  prepareWakePromptV2?(key: string, providerActive: boolean): Promise<Ports['buildWakePromptV2']>;
  buildWakePromptV2(
    key: string,
    reason: string,
    opts: {
      providerScopeContext: Mask | null;
      compactHistory: boolean;
      triggerSeq?: number;
      snapshotRecent: ModelRow[] | undefined;
      episodeLine: string;
      maxPromptChars: number;
      rotatedReason: string;
      auditSections: Audit;
      precomputedFacts: Fact[] | null | undefined;
      dietActive: boolean;
      directSeq: number | null;
      dietCursor: Cursor | null | undefined;
      dietMeta: DietMeta;
    },
  ): string;
  buildWakeSnapshotV2(
    key: string,
    opts: {
      snapshotLimit: number;
      wakeReason: string;
      triggerSeq?: number;
      minRecentAfterSeq?: number;
      deltaSeenSeqs?: Set<number>;
      deltaAnchorRecent?: number;
    },
  ): Snapshot | null;
  preCacheWakeSnapshotImages(
    key: string,
    snapshot: Snapshot,
    opts: { timeoutMs: number; timing: Info },
  ): Promise<Image[]>;
  wakeReasonSeq(reason: string): number;
  currentRoleHint(key: string): string;
  buildContextBlock(key: string): string;
  withSlangContext(text: string, key: string, opts: { contextQuery: string }): string;
  resolveMediaList(media: Media[], opts: { sessionKey: string }): Promise<Content[]>;
  isCurrentSession(key: string, id: string): boolean;
  noteModelMessagesV2(st: Conversation, rows: { seq?: number; messageId?: Id | null }[], skipped?: Row[]): void;
  auditAndSend(key: string, text: string): Promise<boolean>;
  roleCardSignature(role: string): string;
  roleInjectStore(): Record<string, Inject>;
  saveRoleInjectStore(): void;
  roleHintForMode(mode: string, role: string, key: string | null): string;
  resolveRoleAnchorText?(role: string, key: string): string;
  convertExampleSpacesToComma(line: string): string;
  beforeAiTextSend?: ((key: string) => void) | null;
  retireSession?(key: string): void;
  ownerContext?: {
    isTargetKey: Predicate;
    clearActiveTurn(key: string): void;
    markTurnCompleted(key: string): void;
    recordDeliveredText(key: string, text: string[]): void;
    getActiveTurn?(key: string): ActiveTurn | null;
    getLatestContext?(key: string): Mask | null;
    prepareTurnForPrompt(
      key: string,
      opts: { sessionId: string; wakeReason: string; eventId: Id; userText: string; selfUserId: Id },
    ): Promise<Provider>;
    filterMessagesForScope(key: string, items: Row[], scope: string): Row[];
  } | null;
  isOwnerPrivateSessionKey?: Predicate;
  getOwnerInteropContext?(): Owner | null;
  getCachedSelfGroupCard?(key: string): string;
  scheduleSocialReplyImpl(...args: unknown[]): unknown;
  appendActivity(text: string): void;
  log(...args: unknown[]): void;
};
