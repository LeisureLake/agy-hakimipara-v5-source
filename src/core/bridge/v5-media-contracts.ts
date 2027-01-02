import type { Entry } from '../slang-learner.js';
import type { Sticker } from '../sticker-lib.js';
import type { Wake } from './social-v2-persistence.js';
import type { LocalMessage } from './outbound-reply-pipeline.js';
import { sessionSendConfig } from '../send-limits.js';
import { checkImageRateLimit } from '../image-send-limits.js';
import { recordSmartChimeReply } from '../group-enhancements.js';
import { executeOneBotPoke, resolveGroupPokeTargetUid } from '../onebot-client.js';
import { compressImageForSticker } from '../media-normalize.js';
import { resolveAudioProcessing } from '../send-voice-lib.js';

export type Id = string | number;
export type BotReply = {
  message_id?: Id | null;
  text?: string;
  message?: { type: string; data?: { duration?: number } }[];
};
export type Bot = Parameters<typeof executeOneBotPoke>[0] &
  NonNullable<NonNullable<Parameters<typeof resolveGroupPokeTargetUid>[2]>['targetBot']> & {
    isLoopbackPeer?: boolean;
    peerId?: string;
    httpUrl?: string;
    wsUrl?: string;
    remoteAddress?: string;
    _activePeerAddress?: string;
    call(action: string, params: object, opts: { timeoutMs: number }): Promise<BotReply>;
  };
export type AudioProcessing = NonNullable<Parameters<typeof resolveAudioProcessing>[0]>;
export type VoiceConfig = {
  enabled?: boolean;
  autoReadback?: boolean;
  defaultVolume: number;
  loudness: string | number;
  maxPerHour?: number;
  maxPerMinute?: number;
};
export type SentVoice = {
  messageId?: Id | null;
  detail: string;
  duration?: number | null;
  audioProcessing?: string;
  warnings?: unknown[];
};
export type Guard = { cancelled?: boolean; textFallbackCommitted?: boolean };
export type AutoSignal = AbortSignal & { _autoVoiceGuard?: Guard };
export type Warm = { instructions?: string; fetchImpl?: typeof fetch | undefined };
export type Speak = Warm & {
  throughSeq?: number | null;
  signal?: AutoSignal | null;
  autoVoiceGuard?: Guard | null;
  isAutoVoice?: boolean;
  allowRepeatText?: boolean;
  onBeforeSend?: (() => unknown) | null;
};
export type SendVoiceOptions = {
  label?: string;
  verify?: boolean | null;
  readback?: boolean;
  audio?: AudioProcessing | null;
};
export type Read = { markedRead: boolean; markedCount: number };
export type SpeechOutcome = Read & {
  ok: boolean;
  key: string;
  messageId: Id | null;
  engineUsed?: string | undefined;
  roleName: string;
  hasRoleBinding: boolean;
  cleanText: string;
  displayText: string;
  detail: string;
  duration?: number | null | undefined;
  fallbackText: boolean;
};
export type ImageGuard = { cooldownSec?: number; maxPerHourPerSession?: number; maxPerDayGlobal?: number };
export type Config = Parameters<typeof sessionSendConfig>[0] & {
  ownerQQ?: Id;
  workspaceTitle?: string;
  imagegenGuard?: ImageGuard;
  agy?: { botAgyHome?: string };
  slang?: { enabled?: boolean; autoConfirm?: boolean; autoResearch?: boolean };
  socialV2?: {
    send?: NonNullable<Parameters<typeof checkImageRateLimit>[1]>;
    memoryV2?: { enabled?: boolean };
    voice?: { tts?: object; ffmpegPath?: string };
    fastPath?: { localMediaFileUri?: boolean };
    context?: { recentLimit?: number };
    sticker?: { collect?: { shareAcrossGroups?: boolean } };
  };
};
export type Recent = LocalMessage & {
  kind?: string;
  poke?: { targetIsSelf: boolean; targetId: string; groupId: string | null };
  [field: string]: unknown;
};
export type Conversation = NonNullable<Parameters<typeof recordSmartChimeReply>[0]> & {
  recentMessages: Recent[];
  unread: Recent[];
  sendTimes: number[];
  wakeConfig: Wake;
  lastReadSeq?: number;
  seq?: number;
  lastWakeAt?: number;
  lastActionAt?: number;
  lastAiReplyAt?: number;
  lastDeliveryFeedback?: { mode: string; at: number };
};
export type State = { sessions?: Record<string, string> };
export type SessionCheck = (key: string) => boolean;
export type QueueOptions = {
  replyToMessageId?: Id | null | undefined;
  atUserId?: Id | null | undefined;
  inlineOnCurrentChain?: boolean;
  customDelayMs?: number | null;
};
export type StickerOptions = QueueOptions & { preferLocalFileUri?: boolean };
export type GeneratedOptions = QueueOptions & {
  previewOnly?: boolean;
  requesterUserIds?: Id[];
  imageTaskId?: string;
  resendAuth?: { enabled?: boolean; requesterUserIds?: Id[]; isOwner?: boolean; now?: number };
};
export type VideoOptions = QueueOptions & { ai?: boolean; caption?: string };
export type WebOptions = QueueOptions & {
  imageUrl?: string;
  fallbackUrl?: string;
  caption?: string;
  fromPendingRoamCover?: boolean;
};
export type DigestOptions = QueueOptions & {
  ai?: boolean;
  sendGuard?: () => void;
  videoOnly?: boolean;
  atPermissionChecked?: boolean;
  atMemberChecked?: boolean;
  replyVerified?: boolean;
  summary?: string;
  title?: string;
  author?: string;
  durationText?: string;
  url?: string;
  videoFilePath?: string;
  includeVideo?: boolean;
};
export type RoleState = { overrides?: Record<string, string> };
export type MediaError = Error & { code?: string; status?: number; _notSentOverWs?: boolean };
export type Segment = { type: string; data: Record<string, unknown> };
export type Ports = {
  ROOT: string;
  CODE_ROOT: string;
  STATE_DIR: string;
  MAX_MEDIA_BYTES: number;
  MAX_MEDIA_PIXELS: number;
  MEDIA_FETCH_ALLOW_PORTS: number[];
  cfg: Config;
  api: {
    getLiveStatus?(): { sessions?: { key: string; conversationId?: string }[] };
    sessions: {
      prompt(opts: object): Promise<{ result: { ok: true } | { ok: false; error: { code: string; message: string } } }>;
    };
    stopSessionWork?(sid: string): Promise<unknown>;
    rotateSessionConversation?(sid: string, reason: string): unknown;
  };
  isAgyBackend: boolean;
  sqliteMemory: { recordEvent(event: object): void };
  botPermissions: { evaluate(check: object): { allowed: boolean; reason?: string } };
  refImageStore: {
    getSelfEntry(): { filePath?: string } | null;
    getStudioConfig(opts: { maskSecret: false }): {
      autoSelfRefInImages?: boolean;
      imagegenGuard?: { sessionCooldownSec: number; sessionHourlyLimit: number; globalDailyLimit: number };
    };
    imagegenGuard?: { clearCooldown?(key: string): number };
    getImagegenGuard?(): ImageGuard | null;
    getSelfThumbCache(opts: {
      fallbackFilePath: string;
      compressFn: typeof compressImageForSticker;
    }): Promise<{ data: string; mimeType: string } | null>;
  };
  markReadCalledKeys: Set<string>;
  sendToolSucceededSessions: Set<string>;
  slangResearchingIds: Set<string>;
  activeSendChainStore: { getStore(): string | undefined };
  getBot(): Bot;
  getBotForKey(key: string): Bot;
  getState(): State;
  getDshReady(): boolean;
  getStickerEntries(): Sticker[];
  setStickerEntries(entries: Sticker[]): void;
  getSlangEntries(): Entry[];
  getSelfDisplayName(): string;
  getSelfUserId?(): string;
  getSocialV2State(key: string): Conversation;
  saveSocialV2State(options: { key: string }): void;
  isOwnerQqSessionKey: SessionCheck;
  isOwnerChatSessionKey?: SessionCheck;
  onOwnerPrivateSentV2(key: string, st: Conversation, messages: string[]): void;
  onOwnerRawSleepTagV2(key: string): void;
  voiceCfg(): VoiceConfig;
  resolveVoicePathForV2(ref: string): { path: string; via: string };
  voiceBudgetCheck(key: string, vc: VoiceConfig): void;
  voiceBudgetCommit(key: string): void;
  sendVoiceV2(
    key: string,
    file: string,
    opts: {
      guard: boolean;
      audit: boolean;
      audio?: AudioProcessing | null;
      signal?: AutoSignal | null;
      autoVoiceGuard?: Guard | null;
    },
  ): Promise<SentVoice>;
  redactKnownTokensOnly(text: string): string;
  shouldAuditKey: SessionCheck;
  hasKnownTokenFragment(text: string): boolean;
  isSleepingConfigV2(w: Wake): boolean;
  preSleepWaitBlockedV2(st: Conversation, key: string): boolean;
  onManualWebImageSent?(key: string): void;
  acknowledgeMessagesV2(st: Conversation, seq: number): number;
  ensureWakeableV2(st: Conversation, opts: { key: string }): void;
  cancelReplyCheckV2(key: string): void;
  sendMessagesV2(key: string, messages: string[], gaps: number[]): Promise<unknown>;
  recordSentMessagesV2(key: string, messages: string[]): void;
  captureSendGuard(key: string, opts: { ai: boolean; explicitAllow: boolean }): () => void;
  assertGroupMember?(id: string, user: string, platform: string): Promise<string | null>;
  v2ToolEnabled?(tool: string): boolean;
  getStickerImageData(ref: string, key: string): Promise<Sticker & { localPath?: string }>;
  readStickerImageBuffer(entry: Sticker): Promise<{ buffer: Buffer }>;
  saveStickerStoreSafe(): void;
  sendChainKey(key: string): string;
  sendChainFor(key: string): Promise<unknown>;
  rememberSendChain(key: string, chain: Promise<void>): void;
  resolveSessionRole(key: string): string | null;
  canonicalV2Key(key: string): string | null;
  ensureSlangLearnerSession(scope: string): Promise<string>;
  waitLearnerTurn(sessionId: string, ms: number): Promise<string>;
  saveSlangStore(): void;
  invalidateSlangLearnerSession(): void;
  ownerContext?: {
    isTargetKey: SessionCheck;
    getActiveScopeId(key: string): string;
    recordDeliveredText(key: string, messages: string[]): void;
  } | null;
  randInt(a: number, b: number): number;
  appendActivity(text: string): void;
  log(...args: unknown[]): void;
  sessionRegistry?: { registerCleanupHooks(opts: { onCleanupKey(key: string): number }): void } | null;
};
export function messageOf(error: unknown) {
  return error && typeof error === 'object' && 'message' in error ? (error.message ?? error) : error;
}
export function errorProperties(e: unknown): {
  code?: unknown;
  httpStatus?: unknown;
  name?: unknown;
  _notSentOverWs?: unknown;
  message?: unknown;
} {
  return e && typeof e === 'object' ? e : {};
}

export type MediaInputs = {
  mediaHost: Pick<Ports,
    | 'sessionRegistry'
    | 'ROOT' | 'CODE_ROOT' | 'STATE_DIR' | 'MAX_MEDIA_BYTES' | 'MAX_MEDIA_PIXELS' | 'MEDIA_FETCH_ALLOW_PORTS'
    | 'cfg' | 'api' | 'isAgyBackend' | 'sqliteMemory' | 'botPermissions' | 'refImageStore'
  >;
  mediaSessions: Pick<Ports,
    | 'markReadCalledKeys' | 'sendToolSucceededSessions' | 'slangResearchingIds' | 'activeSendChainStore'
    | 'getBot' | 'getBotForKey' | 'getState' | 'getDshReady'
  >;
  libraryState: Pick<Ports,
    | 'getStickerEntries' | 'setStickerEntries' | 'getSlangEntries' | 'getSelfDisplayName' | 'getSelfUserId'
  >;
  ownerMessaging: Pick<Ports,
    | 'getSocialV2State' | 'saveSocialV2State' | 'isOwnerQqSessionKey' | 'isOwnerChatSessionKey'
    | 'onOwnerPrivateSentV2' | 'onOwnerRawSleepTagV2'
  >;
  voiceDelivery: Pick<Ports,
    | 'voiceCfg' | 'resolveVoicePathForV2' | 'voiceBudgetCheck' | 'voiceBudgetCommit' | 'sendVoiceV2'
  >;
  mediaGuard: Pick<Ports,
    | 'redactKnownTokensOnly' | 'shouldAuditKey' | 'hasKnownTokenFragment' | 'isSleepingConfigV2'
    | 'preSleepWaitBlockedV2' | 'onManualWebImageSent' | 'acknowledgeMessagesV2' | 'ensureWakeableV2'
    | 'cancelReplyCheckV2'
  >;
  sendActions: Pick<Ports,
    | 'sendMessagesV2' | 'recordSentMessagesV2' | 'captureSendGuard' | 'assertGroupMember' | 'v2ToolEnabled'
    | 'getStickerImageData' | 'readStickerImageBuffer' | 'saveStickerStoreSafe' | 'sendChainKey' | 'sendChainFor'
    | 'rememberSendChain'
  >;
  slangLearning: Pick<Ports,
    | 'resolveSessionRole' | 'canonicalV2Key' | 'ensureSlangLearnerSession' | 'waitLearnerTurn' | 'saveSlangStore'
    | 'invalidateSlangLearnerSession' | 'ownerContext' | 'randInt' | 'appendActivity' | 'log'
  >;
};

function voiceDeliveryPorts(input: MediaInputs['voiceDelivery']) {
  const {
    voiceCfg,
    resolveVoicePathForV2,
    voiceBudgetCheck,
    voiceBudgetCommit,
    sendVoiceV2,
  } = input;
  return {
    voiceCfg,
    resolveVoicePathForV2,
    voiceBudgetCheck,
    voiceBudgetCommit,
    sendVoiceV2,
  };
}

export function resolveMediaPorts(services: MediaInputs) {
  const {
    ROOT,
    CODE_ROOT,
    STATE_DIR,
    MAX_MEDIA_BYTES,
    MAX_MEDIA_PIXELS,
    MEDIA_FETCH_ALLOW_PORTS,
    cfg,
    api,
    isAgyBackend,
    sqliteMemory,
    botPermissions,
    refImageStore,
    sessionRegistry = null,
  } = services.mediaHost;
  const {
    markReadCalledKeys,
    sendToolSucceededSessions,
    slangResearchingIds,
    activeSendChainStore,
    getBot,
    getBotForKey,
    getState,
    getDshReady,
  } = services.mediaSessions;
  const {
    getStickerEntries,
    setStickerEntries,
    getSlangEntries,
    getSelfDisplayName,
    getSelfUserId = () => '',
  } = services.libraryState;
  const {
    getSocialV2State,
    saveSocialV2State,
    isOwnerQqSessionKey,
    isOwnerChatSessionKey = isOwnerQqSessionKey,
    onOwnerPrivateSentV2,
    onOwnerRawSleepTagV2,
  } = services.ownerMessaging;
  const {
    redactKnownTokensOnly,
    shouldAuditKey,
    hasKnownTokenFragment,
    isSleepingConfigV2,
    preSleepWaitBlockedV2,
    onManualWebImageSent = null,
    acknowledgeMessagesV2,
    ensureWakeableV2,
    cancelReplyCheckV2,
  } = services.mediaGuard;
  const {
    sendMessagesV2,
    recordSentMessagesV2,
    captureSendGuard,
    assertGroupMember = null,
    v2ToolEnabled = null,
    getStickerImageData,
    readStickerImageBuffer,
    saveStickerStoreSafe,
    sendChainKey,
    sendChainFor,
    rememberSendChain,
  } = services.sendActions;
  const {
    resolveSessionRole,
    canonicalV2Key,
    ensureSlangLearnerSession,
    waitLearnerTurn,
    saveSlangStore,
    invalidateSlangLearnerSession,
    ownerContext = null,
    randInt,
    appendActivity,
    log,
  } = services.slangLearning;
  return {
    ROOT,
    CODE_ROOT,
    STATE_DIR,
    MAX_MEDIA_BYTES,
    MAX_MEDIA_PIXELS,
    MEDIA_FETCH_ALLOW_PORTS,
    cfg,
    api,
    isAgyBackend,
    sqliteMemory,
    botPermissions,
    refImageStore,
    markReadCalledKeys,
    sendToolSucceededSessions,
    slangResearchingIds,
    activeSendChainStore,
    getBot,
    getBotForKey,
    getState,
    getDshReady,
    getStickerEntries,
    setStickerEntries,
    getSlangEntries,
    getSelfDisplayName,
    getSelfUserId,
    getSocialV2State,
    saveSocialV2State,
    isOwnerQqSessionKey,
    isOwnerChatSessionKey,
    onOwnerPrivateSentV2,
    onOwnerRawSleepTagV2,
    ...voiceDeliveryPorts(services.voiceDelivery),
    redactKnownTokensOnly,
    shouldAuditKey,
    hasKnownTokenFragment,
    isSleepingConfigV2,
    preSleepWaitBlockedV2,
    onManualWebImageSent,
    acknowledgeMessagesV2,
    ensureWakeableV2,
    cancelReplyCheckV2,
    sendMessagesV2,
    recordSentMessagesV2,
    captureSendGuard,
    assertGroupMember,
    v2ToolEnabled,
    getStickerImageData,
    readStickerImageBuffer,
    saveStickerStoreSafe,
    sendChainKey,
    sendChainFor,
    rememberSendChain,
    resolveSessionRole,
    canonicalV2Key,
    ensureSlangLearnerSession,
    waitLearnerTurn,
    saveSlangStore,
    invalidateSlangLearnerSession,
    ownerContext,
    randInt,
    appendActivity,
    log,
    sessionRegistry,
  };
}

export type MediaPorts = ReturnType<typeof resolveMediaPorts>;
export interface MediaSession {
  selfSentMessageIds: Map<string, string[]>;
  rememberSelfSentMessageId(key: string, messageId: unknown): void;
  isSelfSentMessageId(key: string, messageId: unknown): boolean;
  resolveTurnAwareMediaDelayMs(key: string, rawJitterMs: number): number;
  selfRefShownSessions: Set<string>;
  genImageSendTimes: Map<string, number[]>;
}
