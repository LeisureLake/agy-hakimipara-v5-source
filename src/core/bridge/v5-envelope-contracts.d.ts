import type { finalizeDeferredFactCheckCache } from '../fact-check.js';
import type { shouldConvertReplyToAutoVoice } from '../group-enhancements.js';
import type { evaluateKaomojiTurnGate, normalizeKaomojiConfig } from '../kaomoji-lib.js';
import type { evaluateStickerTurnGate, Sticker } from '../sticker-lib.js';
import type { createMuxStreamPumpAndAutoVoice, createMuxPendingAndNoticeHelpers } from './mux-pending-and-notices.js';
import type { resolveAutoVoiceTimeoutMs, raceAutoVoiceWithTimeout } from './outbound-reply-pipeline.js';
import type { sessionSendConfig } from '../send-limits.js';
import type { applyFastAffection } from '../affection-mood.js';
export type Id = string | number;
export type PendingPorts = Parameters<typeof createMuxPendingAndNoticeHelpers>[0];
export type Pump = Parameters<typeof createMuxStreamPumpAndAutoVoice>[0];
export type Handlers = ReturnType<typeof createMuxPendingAndNoticeHelpers>;
export type Metrics = Parameters<Handlers['finalizeTurnMetricsAndRollover']>[0];
export type ToolEvent = Parameters<Handlers['handleMuxToolEvent']>[0];
export type Fast = Parameters<Handlers['handleFastSilentOrLookupEnvelope']>[0];
export type SendCfg = ReturnType<typeof sessionSendConfig>;
export type Guard = Parameters<Parameters<typeof raceAutoVoiceWithTimeout>[0]>[1];
export type StreamState = {
  turnId: string;
  stepIndex: number;
  stepText: string;
  queuedRawCount: number;
  streamedRawCount: number;
  sentCount: number;
  sentTexts: string[];
  splitMode: string;
  sentSentencePrefix: string;
  poisoned: boolean;
  abortedByPerm: boolean;
  abortedBySendErr: boolean;
  permEvaluated: boolean;
  sleepTagNoted: boolean;
  kaomojiEvaluated: boolean;
  kaomojiAllowed: boolean;
  actualReplyIdResolved: boolean;
  actualReplyId: Id | null;
  firstSentAt: number;
  lastDispatchAt: number;
  lastSentAt: number;
  lastSentText: string;
  chain: Promise<void>;
};
export type Config = ReturnType<PendingPorts['getCfg']> &
  Parameters<typeof sessionSendConfig>[0] & {
    socialV2?: {
      fastPath?: Partial<
        Record<
          | 'enabled'
          | 'streamFirstBubble'
          | 'streamSentenceSplit'
          | 'streamClosedShort'
          | 'streamDeferredActions'
          | 'resumeAfterSendError'
          | 'alignStreamedText',
          boolean
        >
      >;
      smartChime?: NonNullable<Parameters<typeof shouldConvertReplyToAutoVoice>[0]>['config'] & Parameters<typeof resolveAutoVoiceTimeoutMs>[0];
      voice?: { tts?: Parameters<typeof resolveAutoVoiceTimeoutMs>[1] };
      kaomoji?: Parameters<typeof normalizeKaomojiConfig>[0];
      sticker?: { enabled?: boolean; sendProbability?: number };
      context?: { recentLimit?: number };
      idiomAnalyzer?: { packAsForward?: boolean };
    };
  };
export type State = ReturnType<PendingPorts['getSocialV2State']> &
  NonNullable<Parameters<typeof evaluateKaomojiTurnGate>[0]> &
  NonNullable<Parameters<typeof evaluateStickerTurnGate>[0]> & {
    _pendingAutoVoicePlan?: { reserved: boolean; at: number; preRoll?: number } | null;
    _pendingScoreBlocks?: string[];
    sendTimes: number[];
    lastAutoStickerId?: string;
    lastAffectionEvalAt?: number;
    lastDeliveryFeedback?: { mode: string; at: number };
  };
export type Live = Parameters<ReturnType<typeof createMuxStreamPumpAndAutoVoice>['emitFastReplyLive']>[0];
export type SendOptions = {
  forwardMode?: 'never' | 'force' | undefined;
  returnAfterFirst?: boolean;
  onTextAck?: ((i: number, text: string, id: Id) => void) | undefined;
  onTailFinish?: (() => void) | undefined;
  onFirstBubbleSent?(at: number): void;
  onTailBubbleSent?(message: string, id: string): void;
  onTailBubbleFailed?(): void;
  afterTail?(): Promise<void>;
};
export type Sent = string[] & { messageIds?: string[]; tailScheduled?: boolean; queuedTailCount?: number };
export type Ports = Omit<
  PendingPorts & Pump,
  | 'interceptOwnerCooldowns'
  | 'fastStreamStates'
  | 'activeTurnIds'
  | 'wakeTimings'
  | 'getProcessMuxEnvelope'
  | 'getCfg'
  | 'getSocial'
  | 'getSocialV2State'
  | 'getApi'
  | 'speakVoiceV2'
  | 'sqliteMemory'
  | 'autoVoiceRng'
  | 'isInternalSummaryOutput'
  | 'redactSensitiveText'
  | 'ownerContext'
> &
  Pick<ToolEvent, 'ROOT' | 'isSendToolName' | 'sanitizeToolArgs' | 'appendToolLog' | 'pendingFactCheckByKey'> &
  Pick<Metrics, 'elasticRollover' | 'runtimeMetrics'> &
  Pick<
    Fast,
    'isSleepingConfigV2' | 'preSleepWaitBlockedV2' | 'requestedReadThroughSeqV2' | 'cancelReplyCheckV2' | 'scheduleReplyCheckV2' | 'sendFastPokeV2'
  > & {
    getCfg(): Config;
    getSocial(): { silentTurns: Map<string, { ts: number }[]>; exitingSessions: Set<string> };
    getApi(): ReturnType<Pump['getApi']> &
      NonNullable<Live> & {
        _emitLive?(event: { type: 'fast_reply_failed'; sessionId: string; key: string; turnId: string; error: string; at: number }): void;
      };
    getSocialV2State(key: string): State;
    sqliteMemory:
      | (NonNullable<PendingPorts['sqliteMemory']> &
          Parameters<typeof applyFastAffection>[0] & {
            applyRoleBondTagsForSession?(key: string, text: string): void;
          })
      | null;
    companionState: Parameters<typeof applyFastAffection>[1];
    isOwnerChatSessionKey(key: string): boolean;
    sessionRegistry?: {
      registerCleanupHooks?(hooks: { onCleanupKey(key: string): number; onCleanupSessionId(sessionId: string): number }): void;
    } | null;
    SILENT_TURN_TIMEOUT_MS: number;
    getStickerEntries?: (() => Sticker[]) | null;
    getVisibleStickerEntries?: ((entries: Sticker[], key: string) => Sticker[]) | null;
    biliRuntime: NonNullable<PendingPorts['biliRuntime']> & {
      activeTurns: Map<string, number | { count: number; updatedAt: number }>;
      activeRoamTurns?: Map<string, { bvid?: string; expiresAt: number }>;
    };
    botPermissions: NonNullable<PendingPorts['botPermissions']> & {
      resetTurnCounters(key: string): void;
    };
    factCheckStore?: Parameters<typeof finalizeDeferredFactCheckCache>[2];
    handleSessionSnapshot(id: string, snapshot: unknown): Promise<unknown>;
    recordSessionUsage(id: string, event: Fast['frame']['event']): void;
    v2ToolEnabled(name: string): boolean;
    redactSensitiveText?: PendingPorts['redactSensitiveText'];
    resolveReplyTargetV2(
      st: State,
      kind: string,
      id: string,
      reply: string | null | undefined,
      platform: string | undefined,
      opts: { idOnly: true },
    ): Promise<{ messageId?: Id } | null>;
    sendStickerV2(
      key: string,
      id: string,
      opts: { inlineOnCurrentChain?: boolean; customDelayMs?: number },
    ): Promise<{ entry?: { id: string; desc?: string; localNote?: string }; messageId?: Id }>;
    speakVoiceV2?:
      | ((
          key: string,
          text: string,
          opts: {
            signal: AbortSignal;
            autoVoiceGuard: Guard;
            isAutoVoice: boolean;
            instructions?: string;
          },
        ) => Promise<{ ok: boolean; fallbackText?: boolean; cleanText?: string }>)
      | null;
    prewarmAutoVoiceV2?: ((key: string, msg: string, opts: { instructions?: string }) => unknown) | null;
    autoVoiceRng?: () => number;
    computeGapsV2(messages: string[], mode: 'auto', a: undefined, b: undefined, cfg: SendCfg): number[];
    sendMessagesV2(key: string, text: string[], delays: number[], id: Id | null, reply: null, opts?: SendOptions): Promise<Sent>;
    ownerContext?:
      | (NonNullable<PendingPorts['ownerContext']> & {
          beginTailDelivery(key: string): void;
          finishTailDelivery(key: string): void;
          markTurnCompleted(key: string): void;
          clearActiveTurn(key: string): void;
        })
      | null;
    onOwnerRawSleepTagV2?(key: string): void;
    isInternalSummaryOutput?: PendingPorts['isInternalSummaryOutput'];
  };

export type MuxAssembly = {
  muxConfig: Pick<Ports,
    | 'getCfg' | 'getSocial' | 'getApi' | 'APPROVE_WORDS' | 'REJECT_WORDS' | 'SILENT_MARKER'
    | 'getCurrentMode' | 'getSocialV2' | 'getSlangEntries' | 'DSH_CONTROL_TIMEOUT_MS' | 'getState'
    | 'getIsAgyBackend' | 'ROOT' | 'companionState' | 'isOwnerChatSessionKey'
    | 'SILENT_TURN_TIMEOUT_MS' | 'getStickerEntries' | 'getVisibleStickerEntries'
  >;
  muxTurnState: Pick<Ports,
    | 'learnerCollectors' | 'learnerWaiters' | 'markReadCalledKeys' | 'wakeConfigUpdatedKeys'
    | 'wakeConfigMissCount' | 'pendingWakeKeys' | 'reverse' | 'pending' | 'learnerSessions'
    | 'biliRuntime' | 'replyInfoCache' | 'messageMediaStore' | 'seenForwardIds'
    | 'activeTurnReadOnlyLeases' | 'hostLookupUsedKeys' | 'pendingSendToolCalls' | 'toolCallNames'
    | 'sendToolSucceededSessions' | 'v2TurnStartAt' | 'collectors' | 'turnLeaseNoted'
    | 'activeWaits'
  >;
  muxServices: Pick<Ports,
    | 'getSocialV2State' | 'sqliteMemory' | 'botPermissions' | 'withTimeout' | 'convKey'
    | 'canonicalV2Key' | 'saveSocialV2State' | 'pendingFactCheckByKey' | 'runtimeMetrics'
    | 'elasticRollover' | 'sessionRegistry' | 'factCheckStore' | 'webLookupFn'
  >;
  muxDelivery: Pick<Ports,
    | 'sendToQQ' | 'sendBurstToQQ' | 'planSocialTimeline' | 'lastSendSucceeded'
    | 'isCurrentSession' | 'markTurnStarted' | 'markTurnDelivered' | 'refreshMode'
    | 'refreshPresetList' | 'reconcileSessionPolicies' | 'handleSessionSnapshot'
    | 'recordSessionUsage'
  >;
  muxPolicy: Pick<Ports,
    | 'redactSensitiveText' | 'v2SessionAllowed' | 'v2ToolEnabled' | 'shouldBlockSilentReply'
    | 'shouldAuditKey' | 'hasKnownTokenFragment' | 'isSendToolName' | 'sanitizeToolArgs'
    | 'appendToolLog' | 'isSleepingConfigV2' | 'preSleepWaitBlockedV2'
  >;
  muxReplies: Pick<Ports,
    | 'speakVoiceV2' | 'readThroughSeqV2' | 'acknowledgeMessagesV2' | 'ensureWakeableV2'
    | 'recordSentMessagesV2' | 'requestedReadThroughSeqV2' | 'cancelReplyCheckV2'
    | 'scheduleReplyCheckV2' | 'sendFastPokeV2' | 'resolveReplyTargetV2' | 'sendStickerV2'
    | 'prewarmAutoVoiceV2' | 'computeGapsV2' | 'sendMessagesV2' | 'autoVoiceRng'
  >;
  muxLifecycle: Pick<Ports,
    | 'isInternalSummaryOutput' | 'ownerContext' | 'log' | 'armPendingWakeLease'
    | 'disarmPendingWakeLease' | 'deliverPrompt' | 'buildWakeReminderPromptV2'
    | 'defaultWakeConfigV2' | 'replayPendingWakeReasonsV2' | 'onOwnerProactiveTurnEndedV2'
    | 'isSilentMarker' | 'isSocialEnabled' | 'socialState' | 'isTimerWakeReason'
    | 'reportTurnFailure' | 'cleanupOrphanLearnerSession' | 'resetThinkingGuardWakeConfig'
    | 'appendActivity' | 'onStreamFinally' | 'clearAllPendingWakeLeases' | 'sleep'
    | 'onOwnerRawSleepTagV2'
  >;
};
