import type { Ticket } from './message-intake.js';
import type { createIncomingExtensions } from './incoming-extensions.js';
import type { planIncomingWake } from './wake-policy.js';
import type { createPriorityCommands } from './priority-commands.js';
import type { createMessageIntake } from './message-intake.js';
import type { createIncomingPreprocess } from './incoming-preprocess.js';
import type { createAdminLegacyAndPokeHandlers } from './admin-legacy-and-poke.js';
import type { noteSimpleQuestion } from './simple-question-budget.js';
import type { liveReplyInput } from './reply-ticket.js';
import type { observeSmartChimeIncoming } from '../group-enhancements.js';
import type { handleBuiltinCommands } from './incoming-builtin-commands.js';
import type { createTabletopStage } from './incoming-tabletop.js';
import type { normalizeIdiomAnalyzerConfig } from '../idiom-analyzer.js';

export type Id = string | number;
type Intake = Parameters<typeof createMessageIntake>[0];
export type Wake = Parameters<typeof planIncomingWake>[0];
export type WakeDeps = Parameters<typeof planIncomingWake>[1];
type Preprocess = Parameters<typeof createIncomingPreprocess>[0];
type PreArgs = Parameters<ReturnType<typeof createIncomingPreprocess>>;
type Legacy = Parameters<typeof createAdminLegacyAndPokeHandlers>[0];
export type Poke = Parameters<ReturnType<typeof createAdminLegacyAndPokeHandlers>['handlePokeNoticeImpl']>[0];
type Extensions = Parameters<typeof createIncomingExtensions>[0];
type Table = Parameters<typeof createTabletopStage>[0];
type Priority = Parameters<typeof createPriorityCommands>[0];
export type Prepared = Extract<Awaited<ReturnType<ReturnType<typeof createIncomingPreprocess>>>, { key: string }> & {
  replyTargetUserId?: string;
};
export type Media = Prepared['mediaList'][number];
export type Row = NonNullable<Parameters<typeof noteSimpleQuestion>[1]> & {
  recalled?: boolean;
  isSelf?: boolean;
  sender?: string;
  messageId?: Id | null;
  seq?: number;
  forwardIds?: string[];
  media?: Media[];
  plain?: string;
  text?: string;
  hasMedia?: boolean;
  userId?: Id | null;
};
export type Conversation = NonNullable<Parameters<typeof observeSmartChimeIncoming>[0]> & {
  unread: Row[];
  recentMessages: Row[];
  bootstrapSent: boolean;
};
export type Message = PreArgs[2] &
  Wake['event'] & { sub_type: string } & {
    _peer?: { peerId?: string };
    message?: { type: string; data?: { text?: string; id?: Id; qq?: Id } }[] | string;
  };
export type Config = Parameters<ReturnType<typeof createIncomingExtensions>>[0]['cfg'] &
  Parameters<ReturnType<typeof createTabletopStage>>[0]['cfg'] &
  PreArgs[3] &
  Wake['cfg'] & {
    socialV2?: {
      idiomAnalyzer?: Parameters<typeof normalizeIdiomAnalyzerConfig>[0];
      tools?: { getImages?: boolean; sendExtractedVideo?: boolean };
      fastPath?: { simpleQuestionCompact?: boolean };
      factCheck?: Record<string, unknown> & { cacheHours?: number };
      voice?: { ffmpegPath?: string };
      repeatChain?: { allowInAtOnly?: boolean };
    };
  };
export type DispatchTicket = Ticket & {
  liveOneBot: boolean;
  controlRole?: string;
  replySource?: ReturnType<typeof liveReplyInput>;
};
type TimeoutNotice = { sessionKey: string; publicReply: string; reason?: string };
type Extra = {
  fetchOneBotImage?: (media: Media, opts: { sessionKey: string }) => Promise<{ buffer: Buffer } | null>;
  STATE_DIR?: string;
  getCfg(): Config;
  sessionRegistry?: object | null;
  getWhaleWechatAdapter?:
    | (() => {
        isTransportReady(): boolean;
        enqueueFileSend(key: string, file: string, opts: { fileName: string }): Promise<unknown>;
        enqueueAsyncTextMessage(key: string, text: string): void;
      } | null)
    | null;
  getSocialV2State(key: string): Conversation;
  trpgStore?: { tabletop?: { setTimeoutNotifier?(handler: (n: TimeoutNotice) => Promise<void>): void } };
  repeatChain: {
    observe(
      key: string,
      userId: Id,
      text: string,
      opts: object | undefined,
      now: number,
      message: Message['message'],
    ): { shouldRepeat: boolean; text: string; segments?: unknown[] };
  };
  factCheckStore?: {
    lookupCache(fingerprint: string, hours?: number): { verdict: string; reply: string } | null;
  };
  idiomHistoryStore?: { addRecord(record: object): void };
  factCheckAutoCooldown: Map<string, number>;
  pendingFactCheckPrevCooldown: Map<string, number>;
  pendingFactCheckByKey: Map<string, object>;
  pendingIdiomByKey?: Map<string, object>;
  warmSelfGroupCard?: ((key: string, sid: string) => Promise<void>) | null;
  sendExtractedVideoV2?:
    | ((
        key: string,
        file: string,
        opts: { ai: boolean; caption: string; replyToMessageId: Id | null },
      ) => Promise<unknown>)
    | null;
  socialVideoFetchFn?: typeof fetch | null;
  socialVideoLookupFn?: object | null;
  publicVideoResolver?: undefined | import('../v5/public-video.js').PublicMediaResolver;
  sendToQQ(
    key: string,
    text: string,
    opts?: { ai?: boolean; segments?: unknown[] | undefined; forwardMode?: string },
  ): Promise<{ message_id?: Id; messageId?: Id; data?: { message_id?: Id } } | null>;
  recordSentMessagesV2(key: string, msgs: string[]): void;
  appendSocialV2Message(
    key: string,
    sender: string,
    text: string,
    plain: string,
    quoteSelf: boolean,
    isOwner: boolean,
    id: Id | null,
    media: Media[],
    uid: Id | null,
    forwards: string[],
    at?: number,
    habit?: boolean,
    quoted?: Id | null,
    opts?: { atSelf?: boolean; waitForMemory?: (pending: Promise<void>) => void } | null,
  ): Row;
  resolveSessionWakeOverrideV2(key: string): { preset?: string } | null;
  readThroughSeqV2(st: Conversation): number;
  acknowledgeMessagesV2(st: Conversation, seq: number): void;
  evaluateWakeTriggerV2(
    key: string,
    st: Conversation,
    event: Message,
    kind: string,
    text: string,
    plain: string,
    quoteSelf: boolean,
  ): string | null;
  extendPendingMessageMergeV2(key: string, st: Conversation): void;
  scheduleWakeV2(
    key: string,
    reason: string,
    opts: null,
    direct: { msg: Row; text: string; intakeClear(): boolean },
  ): void;
  warmIncomingMediaForWake?: ((key: string, id: Id | undefined, media: Media[]) => void) | null;
  readConfigObject?: ((file: string) => Config) | null;
  atomicWriteJson?: ((file: string, data: object) => void) | null;
};
type AllOptions = Extra &
  Omit<Preprocess, 'reserve' | 'waitForTurn'> &
  Legacy &
  Table &
  Extensions &
  Omit<Priority, 'handleAdminSlashCommand'> &
  Pick<Intake, 'extensionManager'> &
  Omit<WakeDeps, 'isPrivateSessionKey' | 'botLoopGuard'> & { botLoopGuard?: WakeDeps['botLoopGuard'] };
export type Options = Required<
  Omit<
    AllOptions,
    | 'getBot'
    | 'botLoopGuard'
    | 'STATE_DIR'
    | 'sessionRegistry'
    | 'getWhaleWechatAdapter'
    | 'sendExtractedVideoV2'
    | 'socialVideoFetchFn'
    | 'socialVideoLookupFn'
    | 'publicVideoResolver'
    | 'warmSelfGroupCard'
    | 'readConfigObject'
    | 'atomicWriteJson'
    | 'warmIncomingMediaForWake'
  >
> &
  Extra & {
    botLoopGuard?: WakeDeps['botLoopGuard'];
    getBot(): Parameters<typeof liveReplyInput>[0] & NonNullable<ReturnType<NonNullable<Table['getBot']>>>;
    sqliteMemory: NonNullable<Parameters<typeof handleBuiltinCommands>[0]['sqliteMemory']>;
    feedSlangWindow(key: string, sender: string, plain: string, opts: { isOwner: boolean }): void;
  };

export type IncomingPorts = Options & { STATE_DIR: string; botLoopGuard: WakeDeps['botLoopGuard'] };
export type IntakeState = Pick<ReturnType<typeof createMessageIntake>, 'isClear'>;
export type TabletopResult = NonNullable<Awaited<ReturnType<ReturnType<typeof createTabletopStage>>>>;
export type ExtensionResult = NonNullable<Awaited<ReturnType<ReturnType<typeof createIncomingExtensions>>>>;

export type InboundSources = {
  inboundRuntime: Pick<
    Options,
    | 'ROOT'
    | 'STATE_DIR'
    | 'DSH_CONTROL_TIMEOUT_MS'
    | 'getCfg'
    | 'getState'
    | 'getApi'
    | 'getBot'
    | 'getWechatBot'
    | 'getWhaleWechatAdapter'
    | 'getDshReady'
    | 'getCurrentMode'
    | 'getSelfUserId'
    | 'getSelfDisplayName'
    | 'wechatHealth'
    | 'appendActivity'
    | 'log'
  >;
  inboundSessions: Pick<
    Options,
    | 'sessionRegistry'
    | 'sessionTransportMap'
    | 'qqEntityIds'
    | 'wechatEntityIds'
    | 'modelAppliedSessions'
    | 'reverse'
    | 'collectors'
    | 'sendToolSucceededSessions'
    | 'pendingSendToolCalls'
    | 'v2TurnStartAt'
    | 'turnLeaseNoted'
    | 'toolCallNames'
    | 'sessionPromises'
    | 'selfRefShownSessions'
    | 'pendingWakeKeys'
    | 'wakeConfigUpdatedKeys'
    | 'markReadCalledKeys'
    | 'wakeConfigMissCount'
    | 'bumpSessionEpoch'
  >;
  inboundSocial: Pick<
    Options,
    | 'slangWindows'
    | 'slangExtractionCooldowns'
    | 'slangSubmitTimes'
    | 'getSocial'
    | 'getSocialV2'
    | 'feedSlangWindow'
    | 'isSocialEnabled'
    | 'appendRecentMessage'
    | 'socialState'
    | 'appendSummary'
    | 'triggerActiveDurationExit'
    | 'scheduleSocialReply'
    | 'isDirectAddress'
    | 'enterActive'
    | 'buildContextBlock'
    | 'cancelSocialTimers'
  >;
  inboundKnowledge: Pick<
    Options,
    | 'agyDailySchedule'
    | 'ncmTogether'
    | 'extensionManager'
    | 'sqliteMemory'
    | 'trpgStore'
    | 'repeatChain'
    | 'factCheckStore'
    | 'idiomHistoryStore'
    | 'factCheckAutoCooldown'
    | 'pendingFactCheckPrevCooldown'
    | 'pendingFactCheckByKey'
    | 'pendingIdiomByKey'
    | 'silenceJudge'
    | 'semanticAux'
  >;
  inboundMessages: Pick<
    Options,
    | 'botLoopGuard'
    | 'convKey'
    | 'matchesPlatformScopedList'
    | 'modeAllowed'
    | 'allowed'
    | 'ignoredSender'
    | 'isSessionAllowedInCurrentMode'
    | 'resolveGroupMemberName'
    | 'rememberGroupMemberCard'
    | 'resolveReplyInfo'
    | 'warmSelfGroupCard'
    | 'segmentsToText'
    | 'isQuoteTargetSelf'
    | 'sanitizeDisplayName'
    | 'sanitizeUntrustedText'
    | 'isGroupMutedNow'
    | 'hasAtAllWithoutExplicitSelf'
    | 'isOwnerUser'
    | 'ownerContext'
    | 'redactSensitiveText'
  >;
  inboundMedia: Pick<
    Options,
    | 'MAX_MEDIA_COUNT'
    | 'MAX_MEDIA_STORE_PER_KEY'
    | 'messageMediaStore'
    | 'seenForwardIds'
    | 'extractMediaFromSegments'
    | 'transcribeIncomingVoiceSegments'
    | 'fetchOneBotImage'
    | 'fetchOneBotAvBuffer'
    | 'detectAudioFormat'
    | 'sendExtractedVideoV2'
    | 'mediaHintFor'
    | 'warmIncomingMediaForWake'
    | 'socialVideoFetchFn'
    | 'socialVideoLookupFn'
    | 'publicVideoResolver'
  >;
  inboundRoles: Pick<
    Options,
    | 'readRoleState'
    | 'writeRoleState'
    | 'resolveSessionRole'
    | 'sanitizeRoleName'
    | 'currentRoleHint'
    | 'readConfigObject'
    | 'atomicWriteJson'
  >;
  inboundDelivery: Pick<
    Options,
    | 'SILENT_MARKER'
    | 'DIRECTION_HINT'
    | 'SPACE_SPLIT_HINT'
    | 'queued'
    | 'queuedHintAt'
    | 'handlePendingAnswer'
    | 'cancelPendingEntry'
    | 'forgetDeliveryCursor'
    | 'drainPromptQueue'
    | 'forgetAgentToken'
    | 'saveState'
    | 'withTimeout'
    | 'sendToQQ'
    | 'lastSendSucceeded'
    | 'recordSentMessagesV2'
    | 'recordExtensionHistoryV2'
    | 'deliverPrompt'
    | 'sendQueueHintOnce'
  >;
  inboundWake: Pick<
    Options,
    | 'clearSocialV2Timers'
    | 'disarmPendingWakeLease'
    | 'saveSocialV2State'
    | 'appendSocialV2Message'
    | 'resolveSessionWakeOverrideV2'
    | 'readThroughSeqV2'
    | 'acknowledgeMessagesV2'
    | 'evaluateWakeTriggerV2'
    | 'isDirectedWakeReason'
    | 'extendPendingMessageMergeV2'
    | 'appendSocialV2Poke'
    | 'getSocialV2State'
    | 'scheduleWakeV2'
    | 'isPokeBlockedByOverride'
  >;
  bindings: Pick<Options, 'pending' | 'remoteTaskRunner' | 'joinRequestManager' | 'handleAdminModelCommand'>;
};
