import type { buildTurnTtsPromptAndAutoVoicePlan } from '../group-enhancements.js';
import type { buildOwnerProactiveToolGuide } from '../owner-proactive.js';
import type { resolveTurnComposerOwnerContext } from '../v5/turn-rollover.js';
import type { resolveTurnReadOnlyPolicy, computeTurnReadOnlyLeaseMs } from '../v5/turn-access-policy.js';
import type { canBackfillVision } from '../async-vision-backfill.js';
import type { resolvePromptProfileFromConfig } from '../prompt-profile.js';
import type { buildProviderPersonaBlock } from '../owner-context.js';
import type { mergeBuiltinHeartExtraPrompts } from '../memory/hakimi-heart-core.js';
import type { findBiliMemberBindingByGroupUser } from '../bili-client.js';
import type { evaluateStickerTurnGate } from '../sticker-lib.js';
import type { evaluateKaomojiTurnGate } from '../kaomoji-lib.js';
import type { buildRefImagePromptHint } from '../ref-image-lib.js';
import type { createLorebookManager } from '../lorebook.js';
import type {
  executeControlledPokeBackV2,
  buildWakeCrossSessionMemoryBlock,
  buildOwnerProactiveOrAlarmPromptV2,
  createWakeSchedulerRuntime,
  createWakeTriggerAndDigestHelpers,
} from './wake-scheduler-runtime.js';
export type Id = string | number;
export type Runtime = ReturnType<typeof createWakeSchedulerRuntime>;
export type Scheduler = Parameters<typeof createWakeSchedulerRuntime>[0];
export type Triggers = Parameters<typeof createWakeTriggerAndDigestHelpers>[0];
export type Cross = Parameters<typeof buildWakeCrossSessionMemoryBlock>[0];
export type Poke = NonNullable<Parameters<typeof executeControlledPokeBackV2>[0]>;
export type Proactive = Parameters<typeof buildOwnerProactiveOrAlarmPromptV2>[0];
export type OwnerState = NonNullable<Parameters<typeof buildOwnerProactiveToolGuide>[1]> &
  ReturnType<Proactive['ensureOwnerProactiveState']> & {
    pendingProactiveTurn?: boolean;
    pendingProactiveTierLabel?: string;
  };
export type Schedule = ReturnType<Proactive['getOwnerProactiveSchedule']> & { goodnightKeywords?: string[] };
export type Media = {
  kind: string;
  file?: string;
  url?: string;
  faceId?: string;
  fileId?: string;
  emojiId?: string;
  summary?: string;
  subType?: string;
};
export type Message = Omit<
  ReturnType<Scheduler['getSocialV2State']>['unread'][number],
  'media' | 'userId' | 'receivedAt' | 'messageId'
> & {
  receivedAt?: number;
  messageId?: Id | null;
  userId?: string | null;
  media?: Media[];
  visionStatus?: string;
  kind?: string;
  skipMemeSuspect?: boolean;
  isSelf?: boolean;
  ownerLabel?: string;
  atSelf?: boolean;
};
export type Extra = { kind?: string; articleMarkdown?: string; atSelf?: boolean; skipMemeSuspect?: boolean };
export type Conversation = NonNullable<Parameters<typeof evaluateStickerTurnGate>[0]> &
  NonNullable<Parameters<typeof evaluateKaomojiTurnGate>[0]> &
  NonNullable<NonNullable<Parameters<typeof buildTurnTtsPromptAndAutoVoicePlan>[0]>['st']> &
  Omit<ReturnType<Scheduler['getSocialV2State']>, 'recentMessages' | 'unread'> & {
    recentMessages: Message[];
    unread: Message[];
    bootstrapSent: boolean;
    mutedUntil: number;
    preSleepWaitSatisfiedAt: number;
    preSleepWaitObservedAt: number;
    preSleepWaitAccumMs: number;
    activeTopics?: { participants?: string[]; text: string; lastMentionAt?: number }[];
    carryoverSummary?: string;
    loreStickyState?: Record<string, number>;
    lastAutoJoinedNcmRoom?: { at: number; roomId: Id } | null;
    lastWakeOwnerCtx?: ReturnType<typeof resolveTurnComposerOwnerContext>;
    lastConversationId?: string;
    _activeImageTask?: { taskId: string; requesterUserIds: string[]; expiresAt: number } | null;
    pendingExtExtraPrompt?: { text: string; at: number } | null;
    ownerProactive?: OwnerState;
    wakeTimes: number[];
    lastWakeReason: string;
    sendTimes?: number[];
  };
export type Config = { wechat?: { ownerId?: Id } } & Scheduler['cfg'] &
  Cross['cfg'] &
  NonNullable<Poke['cfg']> &
  Parameters<typeof canBackfillVision>[0] &
  Parameters<typeof resolvePromptProfileFromConfig>[0] &
  NonNullable<Parameters<typeof computeTurnReadOnlyLeaseMs>[0]> & {
    ownerTitle?: string;
    consolePort?: number;
    port?: number;
    socialV2?: {
      context?: { recentLimit?: number; unreadLimit?: number };
      affection?: { enabled?: boolean; llmEvalEnabled?: boolean };
      wake?: { chineseThinkingEnabled?: boolean };
      sticker?: { privateStealHint?: boolean; sendProbability?: number };
      fastPath?: {
        lazyToolGuides?: boolean;
        scopedReadOnlyMcp?: boolean | 'auto';
        clientLsSlimMcp?: boolean;
        compactGroupLifePrompt?: boolean;
        deltaSnapshot?: boolean;
      };
      kaomoji?: object;
      qqFace?: object;
      voice?: { tts?: { enabled?: boolean; spontaneousSpeak?: boolean } };
    };
    agy?: { backendMode?: string; mode?: string; contextGuard?: object | undefined };
    bilibili?: NonNullable<Parameters<typeof findBiliMemberBindingByGroupUser>[0]> & {
      enabled?: boolean;
      digestForwardEnabled?: boolean;
      digestForwardIncludeVideo?: boolean;
      digestForwardMaxVideoSec?: number;
    };
    remoteTask?: { enabled?: boolean; allowChatDispatch?: boolean };
  };
export type OwnerMask = NonNullable<Parameters<typeof buildProviderPersonaBlock>[0]> & {
  name: string;
  scopeId: string;
};
export type DietMeta = Partial<
  Record<
    | 'legacySkipped'
    | 'sqliteSkipped'
    | 'sharedSkipped'
    | 'ambientSkipped'
    | 'crossGroupSkipped'
    | 'loreSkipped'
    | 'speculativePrebuildHit'
    | 'budgetTrimmed',
    boolean
  >
> &
  Partial<
    Record<
      'legacySig' | 'sqliteMemSig' | 'sharedMemSig' | 'ambientContextSig' | 'crossGroupSig' | 'loreSig',
      string
    >
  > & { confirmMemory?: (prompt: string) => void };
export type DietCursor = Partial<
  Record<
    | 'lastLegacySig'
    | 'lastSqliteMemSig'
    | 'lastSharedMemSig'
    | 'lastAmbientContextSig'
    | 'lastCrossGroupSig'
    | 'lastLoreSig',
    string
  >
> &
  Partial<
    Record<
      | 'legacySkips'
      | 'sqliteSkipStreak'
      | 'sharedSkipStreak'
      | 'ambientSkipStreak'
      | 'crossGroupSkipStreak'
      | 'loreSkipStreak',
      number
    >
  >;
export type PromptOptions = {
  rotatedReason?: string;
  auditSections?: Record<string, string> | null;
  precomputedFacts?: unknown[] | null | undefined;
  dietActive?: boolean;
  compactHistory?: boolean;
  dietCursor?: DietCursor | null | undefined;
  dietMeta?: DietMeta | null;
  maxPromptChars?: number;
  directSeq?: number | null;
  snapshotRecent?: Partial<Message>[] | undefined;
  episodeLine?: string;
  providerScopeContext?: OwnerMask | null;
};
export type Retry = { triggerSeq?: number | undefined; firstWakeAt: number; count: number };
export type Ref = Parameters<typeof buildRefImagePromptHint>[0][number];
export type Room = { name?: string; artist?: string; songId?: Id };
export type Card = { style?: string; mood?: string; summary?: string; highlights?: string };
export type MusicEvent = {
  track?: { title: string; artist?: string };
  openedAt?: number;
  room?: Room;
  cachedCard?: Card;
};
export type Hook = NonNullable<Parameters<typeof mergeBuiltinHeartExtraPrompts>[0]>;
export type Profile = import('../memory/hakimi-heart-engine.js').HostProfile;
export type WakeHook = {
  skip?: boolean;
  pokeBack?: boolean;
  extraPrompts?: Hook['extraPrompts'];
  replyDelivery?: (...args: never[]) => unknown;
};
export type Bot = NonNullable<ReturnType<Scheduler['getBotForKey']>> &
  NonNullable<ReturnType<NonNullable<Poke['getBotForKey']>>>;
export type Ports = Omit<
  Scheduler & Triggers,
  | 'checkOwnerChat'
  | 'buildV2TargetTokenHeader'
  | 'parsePlatformKey'
  | 'isPrivateSessionKey'
  | 'wakeRateLimitV2'
  | 'sendWakePromptV2'
  | 'getSocialV2State'
  | 'socialV2'
  | 'cfg'
  | 'ownerContext'
  | 'getBotForKey'
  | 'lorebookManager'
  | 'sqliteMemory'
  | 'ownerProactiveScheduler'
  | 'extensionManager'
  | 'isOwnerUser'
> & {
  cfg: Config;
  socialV2: { paused: boolean; conversations: Map<string, Conversation> };
  getSocialV2State(key: string): Conversation;
  MAX_SEEN_MESSAGE_IDS: number;
  seenMessageIds: Set<string>;
  selfRefShownSessions: Set<string>;
  hostLookupUsedKeys: Set<string>;
  activeTurnReadOnlyLeases: Map<
    string,
    ReturnType<typeof resolveTurnReadOnlyPolicy> & {
      expiresAt: number;
      imageTaskId?: string;
      imageGenUserIds?: string[];
    }
  >;
  sqliteMemory: NonNullable<Scheduler['sqliteMemory']> &
    NonNullable<Proactive['sqliteMemory']> & {
      recordEvent(opts: object): void;
      buildPromptInjection(opts: object): string;
      clearRecentInjections?(key: string): void;
      privateInteractionHint?(key: string, m: Message): string;
      growth?: {
        hint(key: string, plain: string | undefined, now: number, time: number): string;
        snapshot(key: string, now: number, time: number | undefined): Profile | null;
      };
      getMemberAffinity?(gid: string, user: string): number;
    };
  runtimeDb: { enqueueTask(opts: object): unknown };
  sharedMemory: { buildPromptInjection(opts: object): string };
  refImageStore: {
    getStudioConfig(opts: { maskSecret: false }): {
      provider: string;
      apiKey?: string;
      comfyuiBaseUrl?: string;
      proactiveStrategy?: string;
      autoSelfRefInImages?: boolean;
    };
    matchByText(text: string, opts: { maxCount: number }): Ref[];
    getSelfEntry(): Ref | null;
    imagegenGuard?: {
      isSessionWhitelisted(opts: { sessionKey: string; isOwner: boolean }): { allowed: boolean };
    };
  };
  companionState: NonNullable<Proactive['companionState']> & {
    recordChatInteraction?(opts: object): void;
    buildPromptLine(now: undefined, opts: object): string;
    getSnapshot?(): {
      config?: { moodEnabled?: boolean };
      mood?: { label: string; valence: number; arousal: number };
      circadian?: { phase?: string };
    };
  };
  agyDailySchedule: NonNullable<Proactive['agyDailySchedule']> & {
    getActiveStudioLinkText(): string;
    buildPromptInjection(key: string, now: undefined, opts: object): string;
  };
  groupStyleManager: { buildPromptInjection(key: string): string };
  ncmTogether: { getState(): { room?: Room }; getSongCard(id: Id): Card | null };
  extensionManager: NonNullable<Scheduler['extensionManager']> & {
    list?(): { id: string; enabled?: boolean; loadFailed?: boolean }[];
    runHook(name: string, input: object, opts: object): Promise<WakeHook>;
  };
  ownerProactiveScheduler: NonNullable<Proactive['ownerProactiveScheduler']> & {
    getOwnerProactiveSchedule(): Schedule;
  };
  pendingFactCheckByKey: Map<string, { directive?: string }>;
  pendingIdiomByKey: Map<string, { directive: string; at: number }>;
  pendingNcmEventByKey: Map<string, MusicEvent>;
  botPermissions?: Poke['botPermissions'];
  captureSendGuard?: Poke['captureSendGuard'];
  autoVoiceRng?: () => number;
  getBotForKey(key: string): Bot | null;
  allowed: Cross['allowed'];
  isOwnerChatSessionKey?: (key: string) => boolean;
  isOwnerUser(user: Id, channel: string): boolean;
  resolveLinkedPeer?: Cross['resolveLinkedPeer'];
  rememberSeenForwardIds(key: string, ids: string[]): string[];
  onOwnerPrivateIncomingV2(key: string, st: Conversation, text: string): void;
  onOwnerCrossChannelBubble?(key: string, side: string, text: string): void;
  appendSocialV2PokeImpl(key: string, opts: object): { text: string };
  isCliProcessIdentityBound(): boolean;
  roleForWake(key: string, opts: { forceFull: boolean; readOnly?: boolean }): { full: boolean; text: string };
  formatMemoryV2(st: Conversation, query: string, short: { text?: string } | null): string;
  resolveSessionPromptHintsV2(key: string): {
    participationHintEnabled: boolean;
    proactiveHintEnabled: boolean;
  };
  formatParticipationV2(st: Conversation, key: string): string;
  v2ToolEnabled(tool: string): boolean;
  replyTimingV2(st: Conversation): { remainingQuietMs: number; quietMs: number };
  formatInitialPromptV2(key: string): string;
  buildTimeSenseLine(st: Conversation, opts?: { thinShell?: boolean; compact?: boolean }): string;
  ensureOwnerProactiveState(st: Proactive['st']): OwnerState;
  wakeReasonSeq(reason: string): number;
  findV2MessageBySeq(st: Conversation, seq: number): Message | null;
  clearPendingFactCheckCooldown(key: string, reason: string): void;
  armPendingWakeLease(key: string): void;
  disarmPendingWakeLease(key: string): void;
  deliverPrompt(
    key: string,
    text: string,
    opts: object,
  ): Promise<{ ok?: boolean; skipped?: boolean; queued?: boolean; error?: string } | void>;
  resolveSelfAvatarPath?(): string;
  observeIncomingSlangReactionV2?(key: string, st: Conversation, text: string): void;
  lorebookManager?: ReturnType<typeof createLorebookManager>;
  ownerContext?: {
    isTargetKey(key: string): boolean;
    getLatestContext(key: string): OwnerMask | null;
    filterMessagesForScope(key: string, messages: Message[], scope: string): Message[];
  } | null;
};

export type AppendMessage = (
  key: string, sender: string, textContent: string, plainContent: string,
  quoteTargetIsSelf: boolean, isOwner: boolean, messageId: Id | null,
  media?: Partial<Media>[], userId?: Id | null, forwardIds?: string[], receivedAt?: number,
  habitEvidence?: boolean, quotedMessageId?: Id | null, extraMeta?: Extra | null,
) => Message | undefined;

export interface StartedWakeRuntime {
  schedulerRuntime: Runtime;
  sendWakePromptV2(key: string, reason: string, scheduledAt?: number, retry?: Retry | null,
    prepTicket?: object | null, triggerSeqArg?: number): Promise<void>;
}


export type WakeAssemblyServices = {
  wakeServices: Pick<Ports,
    | 'sqliteMemory' | 'companionState' | 'TURN_BUSY_LEASE_MS' | 'cfg' | 'socialV2' | 'semanticAux'
    | 'stickerVectorIndex' | 'extensionManager' | 'ownerProactiveScheduler' | 'STATE_DIR'
    | 'MAX_SEEN_MESSAGE_IDS' | 'runtimeDb' | 'observeIncomingSlangReactionV2' | 'sharedMemory'
    | 'refImageStore' | 'agyDailySchedule' | 'groupStyleManager' | 'ncmTogether'
    | 'lorebookManager'
  >;
  wakeTurnState: Pick<Ports,
    | 'markReadCalledKeys' | 'wakeConfigUpdatedKeys' | 'wakeConfigMissCount' | 'pendingWakeKeys'
    | 'messageMediaStore' | 'activeTurnReadOnlyLeases' | 'hostLookupUsedKeys' | 'v2TurnStartAt'
    | 'collectors' | 'turnLeaseNoted' | 'activeWaits' | 'pendingFactCheckByKey'
    | 'ACTIVE_WAIT_LEASE_MS' | 'promptQueues' | 'seenMessageIds' | 'selfRefShownSessions'
    | 'pendingIdiomByKey' | 'pendingNcmEventByKey'
  >;
  wakeIdentity: Pick<Ports,
    | 'botPermissions' | 'getCurrentMode' | 'canonicalV2Key' | 'getState' | 'isOwnerChatSessionKey'
    | 'getStickerEntries' | 'getBotForKey' | 'isOwnerQqSessionKey' | 'isOwnerPrivateSessionKey'
    | 'getOwnerInteropContext' | 'isOwnerUser' | 'getSelfUserId' | 'captureSendGuard' | 'allowed'
    | 'resolveLinkedPeer'
  >;
  wakeIntake: Pick<Ports,
    | 'getSocialV2State' | 'saveSocialV2State' | 'resolveSessionWakeOverrideV2' | 'isGroupMutedNow'
    | 'hasAtAllWithoutExplicitSelf' | 'getSelfNickCandidates' | 'isDirectedAtAi'
    | 'confirmedSlangListV2' | 'rememberSeenForwardIds' | 'onOwnerPrivateIncomingV2'
    | 'onOwnerCrossChannelBubble' | 'appendSocialV2PokeImpl' | 'isCliProcessIdentityBound'
  >;
  promptFormatting: Pick<Ports,
    | 'v2ToolEnabled' | 'getVisibleStickerEntries' | 'resolveSessionRole' | 'extractContextQueryV2'
    | 'selfIdentityTextV2' | 'roleForWake' | 'formatMemoryV2' | 'resolveSessionPromptHintsV2'
    | 'formatParticipationV2' | 'replyTimingV2' | 'formatInitialPromptV2' | 'buildTimeSenseLine'
    | 'ensureOwnerProactiveState' | 'autoVoiceRng'
  >;
  wakeDispatch: Pick<Ports,
    | 'ownerContext' | 'log' | 'ensureWakeableV2' | 'armPendingWakeLease'
    | 'disarmPendingWakeLease' | 'deliverPrompt' | 'clearAllPendingWakeLeases'
    | 'rollbackFactCheckAutoCooldown' | 'isSessionAllowedInCurrentMode' | 'isIdleAgyGroup'
    | 'prewarmSessionForWake' | 'prewarmWakeTransport' | 'prewarmWakeInputs'
    | 'scheduleOwnerProactiveV2' | 'clearOwnerAlarmTimers' | 'wakeReasonSeq' | 'findV2MessageBySeq'
    | 'clearPendingFactCheckCooldown' | 'resolveSelfAvatarPath'
  >;
};
