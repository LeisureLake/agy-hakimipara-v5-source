import type { HelperContext, Social, RootConfig } from '../v5/session-presets.js';
import type { normalizeFactCheckConfig } from '../fact-check.js';
import type { normalizeTrpgConfig } from '../trpg-dice.js';
import type { normalizeTabletopConfig } from '../tabletop-games.js';
import type { normalizeAffectionConfig } from '../affection-system.js';
import type { Request, Fields } from './http.js';
import type { normalizeOwnerSendLimits } from '../send-limits.js';
import type { normalizeOwnerProactiveSchedule } from '../owner-proactive.js';
import type { normalizeFriendProactiveItem, normalizeFriendProactiveConfigs } from '../friend-proactive.js';
import type { Wake } from '../v5/social-state-storage.js';
import type { InspectContext } from '../v5/inspect-contracts.js';
import type { FileContext } from '../v5/routes-social-v2-wechat-file-services.js';
import type { executeOneBotPoke } from '../onebot-client.js';
import type { Send } from './http.js';
import type { createSocialV2RouteHelpers } from '../v5/session-presets.js';

export type RouteError = Error & { sent?: Fields[]; code?: string; statusCode?: number };

export type FriendMap = ReturnType<typeof normalizeFriendProactiveConfigs>;

export type Settings = Social & {
  factCheck?: Parameters<typeof normalizeFactCheckConfig>[1];
  trpg?: Parameters<typeof normalizeTrpgConfig>[1];
  tabletop?: Parameters<typeof normalizeTabletopConfig>[1];
  affection?: NonNullable<Parameters<typeof normalizeAffectionConfig>[1]>;
  tools?: Fields;
  send?: Fields & { ownerPrivateOverride?: NonNullable<Parameters<typeof normalizeOwnerSendLimits>[0]> };
  wait?: Fields;
  feedback?: Fields;
  voice?: Fields & { ffmpegPath?: string };
  memoryV2?: Fields;
  fastPath?: Fields;
  proactive?: Fields & {
    ownerSchedule?: ReturnType<typeof normalizeOwnerProactiveSchedule>;
    friendPrivateConfigs?: FriendMap;
  };
  sticker?: Fields & { maxListCount?: number; promptMaxStickers?: number; sendProbability?: number };
};

type Friend = Parameters<typeof normalizeFriendProactiveItem>[0];

export type Body = Settings &
  Friend & {
    config?: Fields & Friend & { mode?: string; triggers?: Fields };
    wakeConfig?: Wake;
    reason?: string;
    action?: string;
    key?: string;
    throughSeq?: number;
    target?: string;
    replyToMessageId?: Id;
  };

type Id = number | string;

type Session = ReturnType<InspectContext['getSocialV2State']> &
  ReturnType<FileContext['getSocialV2State']> &
  Fields & {
    lastReadThroughSeq: number;
    rateLimitRetryTimer: NodeJS.Timeout | null;
    reactionTimes: number[];
    wakeTimes: number[];
    lastAffectionEvalAt: number;
    mutedUntil: number;
    wakeConfig: Wake & Required<Pick<Wake, 'mode' | 'sleepUntil' | 'infinite' | 'batchWindowMs'>>;
  };

type Cfg = RootConfig &
  InspectContext['cfg'] & {
    agy?: Fields & { sessionModelOverrides?: Record<string, Fields> };
    dsh?: Fields;
    allow?: { groups?: Id[]; private?: Id[] };
    socialV2?: Settings & {
      tools?: Fields;
      send?: Fields;
      wake?: Fields & { batchWindowMs?: number };
      ownerProactive?: Fields;
      friendProactive?: Fields;
      memoryV2?: Fields;
      affection?: Fields;
    };
  };

export type ContactCache = Fields & { friends?: Fields[]; groups?: Fields[] };

type WakeBot = { getGroupMemberList?(id: number): Promise<unknown> } & Parameters<
  typeof executeOneBotPoke
>[0] & {
    peerId?: string;
    setMsgEmojiLike(msgId: Id, emoji: Id, like: boolean): Promise<unknown>;
    deleteMsg(msgId: Id): Promise<unknown>;
  };

type DeleteByKey = { delete(key: string): boolean };

type WakePorts = Pick<
  FileContext,
  | 'currentMode'
  | 'STATE_DIR'
  | 'botPermissions'
  | 'v2ToolEnabled'
  | 'shouldBlockSilentReply'
  | 'v2SessionAllowed'
  | 'isOwnerChatSessionKey'
  | 'isWechatKey'
  | 'resolveSessionPlatform'
  | 'modeAllowed'
  | 'appendActivity'
  | 'log'
  | 'cancelReplyCheckV2'
  | 'isSleepingConfigV2'
  | 'requestedReadThroughSeqV2'
  | 'acknowledgeMessagesV2'
  | 'preSleepWaitBlockedV2'
  | 'ensureWakeableV2'
  | 'markReadCalledKeys'
  | 'sendToolSucceededSessions'
  | 'assertGroupMember'
  | 'captureSendGuard'
>;

export type WakeContext = {
  cfg: Cfg;
  readConfigObject(file: string): Cfg;
  socialV2: { paused: boolean; conversations: Map<string, Session> };
  getSocialV2State(key: string): Session;
  canonicalV2Key(key: string): string | null;
  agentTokenOk(key: string, token: unknown): boolean;
  readThroughSeqV2(st: Session): number;
  isAgyBackend: boolean;
  allowed?(kind: string, id: Id, cfg: Cfg, platform: string): boolean;
  api: { events: { forget?(sid: string): void } };
  state: { sessions: Record<string, string>; sessionPolicies: Fields };
  saveSocialV2State(opts?: Fields): void;
  saveState(): void;
  isOwnerQqSessionKey?(key: string): boolean;
  isOwnerPrivateSessionKey?(key: string): boolean;
  isSessionAllowedInCurrentMode?(key: string): boolean;
  sqliteMemory?: {
    setAffectionConfig?(v: unknown): void;
    mergeAllUsersAffectionNow?(): void;
    applyAffectionDelta?(v: Fields): Fields & { stage?: Fields; afterStage?: Fields };
  };
  companionState?: { nudgeMood?(opts: Fields): void };
  silenceJudge: NonNullable<HelperContext['silenceJudge']>;
  getOwnerProactiveStatusV2?(): Fields & { eventAlarms?: Fields[] };
  seedContactsCacheFromDisk?(): void;
  getSelfUserId?(): Id;
  memContactsCache?: ContactCache;
  getMemContactsCached?(refresh?: boolean): Promise<ContactCache>;
  resolveSessionDisplayMeta?(key: string): Fields;
  scheduleProactiveCheckV2?(key: string): void;
  runFriendProactiveCheckNowV2?(key: string, opts: Fields): Fields;
  runOwnerProactiveCheckNowV2?(key: string, opts: Fields): Fields;
  scheduleOwnerProactiveV2?(key: string, opts: Fields): number;
  enterOwnerSleepModeV2?(key: string, reason: string, opts: Fields): Fields;
  cancelOwnerSleepModeV2?(key: string, reason: string): Fields;
  wakeResetOwnerProactiveV2?(key: string, reason: string): Fields;
  createOwnerEventAlarmV2?(key: string, opts: Fields): Fields;
  cancelOwnerEventAlarmV2?(key: string, id: string, reason: string): Fields;
  adjustOwnerSlotByBotV2?(key: string, opts: Fields): Fields;
  clearOwnerProactiveLogsV2?(key: string): Fields;
  applySessionWakeOverrideNowV2?(key: string): void;
  clearAllSocialV2Timers(): void;
  clearAllPendingWakeLeases(): void;
  setupSleepTimerV2(key: string): void;
  stopRetiredSessionWork(sid: string, key: string): void;
  forgetDeliveryCursor(sid: string): void;
  forgetAgentToken(key: string): void;
  sessionEpoch: number;
  sessionPromises: { clear(): void };
  collectors: DeleteByKey;
  modelAppliedSessions: DeleteByKey;
  pendingSendToolCalls: DeleteByKey;
  reverse: DeleteByKey;
  sessionModels: DeleteByKey;
  seenForwardIds: DeleteByKey;
  toolCallNames: DeleteByKey;
  turnLeaseNoted: DeleteByKey;
  v2TurnStartAt: DeleteByKey;
  pendingWakeKeys: Set<string>;
  wakeConfigUpdatedKeys: Set<string>;
  wakeConfigMissCount: Map<string, number>;
  drainAllPromptQueues(reason: string): void;
  computeWakeSafetyV2(st: Wake, key?: string): Fields;
  WAKE_TRIGGER_KEYS: string[];
  pickWakeTriggersV2(input: Fields, current: Fields): Wake['triggers'];
  resolveSessionWakeCustomV2?(key: string): Fields;
  normalizeSpeakerIdsV2(input: unknown): string[];
  resolveSessionWakeOverrideV2?(key: string): Fields | null;
  defaultWakeConfigV2?(key: string): Wake;
  sendWakePromptV2(key: string, reason: string): Promise<unknown>;
  ownerContext?: { isTargetKey(key: string): boolean; resetSession(key: string): void };
  whaleWechatAdapter?: {
    idStore?: { getBySessionKey?(key: string): Fields; findBySessionKey?(key: string): Fields };
    isTransportReady(): boolean;
    enqueuePatAction(key: string, opts: Fields): Fields;
  };
  initialPrompts: Map<string, { text: string; updatedAt: number; createdAt?: number }>;
  initialPromptMaxChars(): number;
  initialPromptsWritable: boolean;
  setInitialPrompt(
    key: string,
    text: unknown,
  ): Fields & { statusCode?: number; entry?: { updatedAt: number } };
  getBotForKey?(key: string): WakeBot;
  bot: WakeBot;
  scheduleReplyCheckV2?(key: string): void;
  withTimeout<T>(work: Promise<T>, ms: number, desc: string): Promise<T>;
  isSelfSentMessageId(key: string, id: Id): boolean;
  SOCIAL_V2_FILE: string;
} & HelperContext &
  WakePorts;

export interface SocialV2WakeAndWaitRoutesInputs {
  readBody: (options?: { maxBytes: number }) => Promise<Body>;
  ctx: WakeContext;
  sendJson: Send;
  canonicalSessionKey: ReturnType<typeof createSocialV2RouteHelpers>['canonicalSessionKey'];
  req: Request;
  parseTriStateHintValue: ReturnType<typeof createSocialV2RouteHelpers>['parseTriStateHintValue'];
  normalizeSessionHintOverridesMap: ReturnType<
    typeof createSocialV2RouteHelpers
  >['normalizeSessionHintOverridesMap'];
  resolveEffectiveSessionHints: ReturnType<typeof createSocialV2RouteHelpers>['resolveEffectiveSessionHints'];
  VALID_SESSION_WAKE_PRESETS: ReturnType<typeof createSocialV2RouteHelpers>['VALID_SESSION_WAKE_PRESETS'];
  normalizeSessionWakeOverridesMap: ReturnType<
    typeof createSocialV2RouteHelpers
  >['normalizeSessionWakeOverridesMap'];
  url: URL;
  persistSessionWakeCustomTuning: ReturnType<
    typeof createSocialV2RouteHelpers
  >['persistSessionWakeCustomTuning'];
  resolveAffectionTargetFromSession: ReturnType<
    typeof createSocialV2RouteHelpers
  >['resolveAffectionTargetFromSession'];
}
