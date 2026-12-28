declare const selfUserId: Id;
import { createWakeMediaHints } from './v5-wake-media-hints.js';

import { parsePlatformKey, isPrivateSessionKey } from '../platform-key.js';
import { createLorebookManager } from '../lorebook.js';
import {
  WAKE_PRIORITY,
  wakePriorityV2,
  isDirectedWakeReason,
  isTimerWakeReason,
  assembleWakeSchedulerRuntime,
  createWakeTriggerAndDigestHelpers,
} from './wake-scheduler-runtime.js';
import type {
  Runtime,
  Scheduler,
  Message,
  Conversation,
  PromptOptions,
  Ports,
  WakeAssemblyServices,
  Id,
  AppendMessage,
  StartedWakeRuntime,
} from './v5-wake-types.js';
function wakeStatePorts(parts: WakeAssemblyServices) {
  const {
    STATE_DIR = '', TURN_BUSY_LEASE_MS, MAX_SEEN_MESSAGE_IDS, cfg, socialV2, sqliteMemory,
    runtimeDb, sharedMemory, companionState, agyDailySchedule, groupStyleManager, ncmTogether,
    semanticAux, stickerVectorIndex = null, extensionManager, ownerProactiveScheduler,
  } = parts.wakeServices;
  const {
    seenMessageIds, selfRefShownSessions, activeTurnReadOnlyLeases, hostLookupUsedKeys,
    activeWaits, ACTIVE_WAIT_LEASE_MS = 900_000, pendingFactCheckByKey, pendingIdiomByKey,
    pendingNcmEventByKey, pendingWakeKeys, wakeConfigUpdatedKeys, markReadCalledKeys,
    wakeConfigMissCount, messageMediaStore, promptQueues, v2TurnStartAt, collectors,
    turnLeaseNoted,
  } = parts.wakeTurnState;
  return {
    STATE_DIR,
    TURN_BUSY_LEASE_MS,
    MAX_SEEN_MESSAGE_IDS,
    cfg,
    socialV2,
    sqliteMemory,
    runtimeDb,
    sharedMemory,
    companionState,
    agyDailySchedule,
    groupStyleManager,
    ncmTogether,
    semanticAux,
    stickerVectorIndex,
    extensionManager,
    ownerProactiveScheduler,
    seenMessageIds,
    selfRefShownSessions,
    activeTurnReadOnlyLeases,
    hostLookupUsedKeys,
    activeWaits,
    ACTIVE_WAIT_LEASE_MS,
    pendingFactCheckByKey,
    pendingIdiomByKey,
    pendingNcmEventByKey,
    pendingWakeKeys,
    wakeConfigUpdatedKeys,
    markReadCalledKeys,
    wakeConfigMissCount,
    messageMediaStore,
    promptQueues,
    v2TurnStartAt,
    collectors,
    turnLeaseNoted,
  };
}
function wakeActionPorts(parts: WakeAssemblyServices) {
  const {
    getState, getCurrentMode, getSelfUserId, getStickerEntries, getBotForKey, canonicalV2Key,
    allowed, isOwnerQqSessionKey, isOwnerChatSessionKey = null, isOwnerPrivateSessionKey,
    isOwnerUser, resolveLinkedPeer = null, getOwnerInteropContext,
  } = parts.wakeIdentity;
  const {
    getSocialV2State, saveSocialV2State, rememberSeenForwardIds, onOwnerPrivateIncomingV2,
    onOwnerCrossChannelBubble = null, appendSocialV2PokeImpl, isGroupMutedNow,
    hasAtAllWithoutExplicitSelf, resolveSessionWakeOverrideV2, getSelfNickCandidates,
    isDirectedAtAi, confirmedSlangListV2, isCliProcessIdentityBound,
  } = parts.wakeIntake;
  const {
    resolveSessionRole, roleForWake, selfIdentityTextV2, extractContextQueryV2, formatMemoryV2,
    resolveSessionPromptHintsV2, formatParticipationV2, getVisibleStickerEntries, v2ToolEnabled,
    replyTimingV2, formatInitialPromptV2, buildTimeSenseLine, ensureOwnerProactiveState,
  } = parts.promptFormatting;
  const {
    wakeReasonSeq, findV2MessageBySeq, rollbackFactCheckAutoCooldown,
    isSessionAllowedInCurrentMode, clearAllPendingWakeLeases, ensureWakeableV2,
    isIdleAgyGroup = null, prewarmSessionForWake = null, prewarmWakeTransport,
    prewarmWakeInputs = null, scheduleOwnerProactiveV2, clearOwnerAlarmTimers,
    ownerContext = null, log,
  } = parts.wakeDispatch;
  const {
    observeIncomingSlangReactionV2 = null, lorebookManager: providedLorebookManager = null,
  } = parts.wakeServices;
  return {
    getState,
    getCurrentMode,
    getSelfUserId,
    getStickerEntries,
    getBotForKey,
    canonicalV2Key,
    allowed,
    isOwnerQqSessionKey,
    isOwnerChatSessionKey,
    isOwnerPrivateSessionKey,
    isOwnerUser,
    resolveLinkedPeer,
    getOwnerInteropContext,
    getSocialV2State,
    saveSocialV2State,
    rememberSeenForwardIds,
    onOwnerPrivateIncomingV2,
    onOwnerCrossChannelBubble,
    appendSocialV2PokeImpl,
    isGroupMutedNow,
    hasAtAllWithoutExplicitSelf,
    resolveSessionWakeOverrideV2,
    getSelfNickCandidates,
    isDirectedAtAi,
    confirmedSlangListV2,
    isCliProcessIdentityBound,
    resolveSessionRole,
    roleForWake,
    selfIdentityTextV2,
    extractContextQueryV2,
    formatMemoryV2,
    resolveSessionPromptHintsV2,
    formatParticipationV2,
    getVisibleStickerEntries,
    v2ToolEnabled,
    replyTimingV2,
    formatInitialPromptV2,
    buildTimeSenseLine,
    ensureOwnerProactiveState,
    wakeReasonSeq,
    findV2MessageBySeq,
    rollbackFactCheckAutoCooldown,
    isSessionAllowedInCurrentMode,
    clearAllPendingWakeLeases,
    ensureWakeableV2,
    isIdleAgyGroup,
    prewarmSessionForWake,
    prewarmWakeTransport,
    prewarmWakeInputs,
    scheduleOwnerProactiveV2,
    clearOwnerAlarmTimers,
    observeIncomingSlangReactionV2,
    providedLorebookManager,
    ownerContext,
    log,
  };
}

export function resolveWakePorts(parts: WakeAssemblyServices) {
  const state = wakeStatePorts(parts),
    actions = wakeActionPorts(parts);
  const { STATE_DIR } = state;
  const { providedLorebookManager, isOwnerChatSessionKey, isOwnerQqSessionKey } = actions;
  const lorebookManager =
    providedLorebookManager || (STATE_DIR ? createLorebookManager({ stateDir: STATE_DIR }) : null);
  const checkOwnerChat =
    typeof isOwnerChatSessionKey === 'function' ? isOwnerChatSessionKey : isOwnerQqSessionKey;

  return { ...state, ...actions, lorebookManager, checkOwnerChat };
}
export type WakePorts = ReturnType<typeof resolveWakePorts>;
type Header = (key: string, agentToken: string, opts?: { readOnlyFastTurn?: boolean }) => string;
type Digest = (st: Conversation, maxMessages?: number, snapshotRecent?: Partial<Message>[]) => string;
type BuildPrompt = (key: string, reason: string, options?: PromptOptions) => string;
export function createWakeServices(
  parts: WakeAssemblyServices,
  ports: WakePorts,
  buildV2TargetTokenHeader: Header,
  buildCarryoverDigestV2: Digest,
  runtime: () => Runtime,
  studioAvailability: Parameters<typeof createWakeMediaHints>[2],
) {
  const {
    STATE_DIR,
    cfg,
    ownerContext,
    isGroupMutedNow,
    getSelfUserId,
    hasAtAllWithoutExplicitSelf,
    saveSocialV2State,
    resolveSessionWakeOverrideV2,
    getSelfNickCandidates,
    isOwnerUser,
    isDirectedAtAi,
    confirmedSlangListV2,
    resolveSessionRole,
    selfIdentityTextV2,
    getSocialV2State,
    isOwnerPrivateSessionKey,
    checkOwnerChat,
    log,
    ownerProactiveScheduler,
  } = ports;
  const deps = {
    cfg: parts.wakeServices.cfg,
    ...(parts.wakeIdentity.botPermissions !== undefined ? { botPermissions: parts.wakeIdentity.botPermissions } : {}),
    extensionManager: parts.wakeServices.extensionManager,
    getStickerEntries: parts.wakeIdentity.getStickerEntries,
    refImageStore: parts.wakeServices.refImageStore,
    resolveSessionRole: parts.promptFormatting.resolveSessionRole,
    agyDailySchedule: parts.wakeServices.agyDailySchedule,
    v2ToolEnabled: parts.promptFormatting.v2ToolEnabled,
    ...(parts.wakeDispatch.resolveSelfAvatarPath ? { resolveSelfAvatarPath: parts.wakeDispatch.resolveSelfAvatarPath } : {}),
    getVisibleStickerEntries: parts.promptFormatting.getVisibleStickerEntries,
    ...(parts.wakeServices.stickerVectorIndex !== undefined ? { stickerVectorIndex: parts.wakeServices.stickerVectorIndex } : {}),
    confirmedSlangListV2: parts.wakeIntake.confirmedSlangListV2,
    ...(parts.promptFormatting.autoVoiceRng !== undefined ? { autoVoiceRng: parts.promptFormatting.autoVoiceRng } : {}),
    getSelfNickCandidates: parts.wakeIntake.getSelfNickCandidates,
  };
  const consumeSpeculativeWakeBundleV2: Runtime['consumeSpeculativeWakeBundleV2'] = (...a) =>
    runtime().consumeSpeculativeWakeBundleV2(...a);
  const getOwnerProactiveSchedule = () => ownerProactiveScheduler.getOwnerProactiveSchedule();

  const { evaluateWakeTriggerV2, hashDietTextSig, buildWakeReminderPromptV2, wakeRateLimitV2 } =
    createWakeTriggerAndDigestHelpers({
      STATE_DIR,
      cfg,
      ownerContext,
      isGroupMutedNow,
      getSelfUserId: () =>
        typeof getSelfUserId === 'function'
          ? getSelfUserId()
          : typeof selfUserId !== 'undefined'
            ? selfUserId
            : '',
      hasAtAllWithoutExplicitSelf,
      saveSocialV2State,
      resolveSessionWakeOverrideV2,
      getSelfNickCandidates,
      isOwnerUser,
      isDirectedAtAi,
      confirmedSlangListV2,
      buildV2TargetTokenHeader,
      resolveSessionRole,
      selfIdentityTextV2,
      getSocialV2State,
      isOwnerPrivateSessionKey,
      checkOwnerChat,
      parsePlatformKey,
      isPrivateSessionKey,
      log,
    });

  const buildWakeMediaHints = createWakeMediaHints(deps, checkOwnerChat, studioAvailability);

  return {
    ...ports,
    buildV2TargetTokenHeader,
    buildCarryoverDigestV2,
    consumeSpeculativeWakeBundleV2,
    getOwnerProactiveSchedule,
    evaluateWakeTriggerV2,
    hashDietTextSig,
    buildWakeReminderPromptV2,
    wakeRateLimitV2,
    buildWakeMediaHints,
  };
}
export type WakeServices = ReturnType<typeof createWakeServices>;
export function initWakeRuntime(services: WakeServices, sendWakePromptV2: Scheduler['sendWakePromptV2']) {
  const {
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
    log,
  } = services;
  return assembleWakeSchedulerRuntime({
    policy: { TURN_BUSY_LEASE_MS, ACTIVE_WAIT_LEASE_MS, cfg, socialV2, sqliteMemory, ...(semanticAux ? { semanticAux } : {}), stickerVectorIndex, extensionManager, ownerProactiveScheduler, lorebookManager },
    activity: { activeWaits, pendingWakeKeys, wakeConfigUpdatedKeys, markReadCalledKeys, wakeConfigMissCount, messageMediaStore, promptQueues, v2TurnStartAt, collectors, turnLeaseNoted },
    identity: { getState, getCurrentMode, getStickerEntries, getBotForKey, canonicalV2Key, checkOwnerChat, isOwnerQqSessionKey, isOwnerPrivateSessionKey, getOwnerInteropContext },
    conversation: { getSocialV2State, saveSocialV2State, resolveSessionWakeOverrideV2, resolveSessionRole, extractContextQueryV2, getVisibleStickerEntries, rollbackFactCheckAutoCooldown, isSessionAllowedInCurrentMode, isGroupMutedNow, clearAllPendingWakeLeases, ensureWakeableV2 },
    dispatch: { isIdleAgyGroup, prewarmSessionForWake, ownerContext, ...(prewarmWakeTransport ? { prewarmWakeTransport } : {}), prewarmWakeInputs, scheduleOwnerProactiveV2, clearOwnerAlarmTimers, wakeRateLimitV2, sendWakePromptV2, log },
  });
}
export function wakeApi(
  services: Pick<WakeServices, 'evaluateWakeTriggerV2' | 'buildV2TargetTokenHeader' | 'buildCarryoverDigestV2' | 'buildWakeReminderPromptV2'>,
  { schedulerRuntime, sendWakePromptV2 }: StartedWakeRuntime,
  buildWakePromptV2: BuildPrompt,
  appendSocialV2Message: AppendMessage,
  appendSocialV2Poke: Ports['appendSocialV2PokeImpl'],
) {
  const {
    evaluateWakeTriggerV2,
    buildV2TargetTokenHeader,
    buildCarryoverDigestV2,
    buildWakeReminderPromptV2,
  } = services;
  return {
    WAKE_PRIORITY,
    appendSocialV2Message,
    appendSocialV2Poke,
    evaluateWakeTriggerV2,
    buildV2TargetTokenHeader,
    compressPrivateSessionSummaryV2: schedulerRuntime.compressPrivateSessionSummaryV2,
    buildCarryoverDigestV2,
    buildWakePromptV2,
    buildWakeReminderPromptV2,
    sendWakePromptV2,
    wakePriorityV2,
    isDirectedWakeReason,
    isTimerWakeReason,
    prebuildWakePromptBundleV2: schedulerRuntime.prebuildWakePromptBundleV2,
    getSpeculativePrebuildStats: schedulerRuntime.getSpeculativePrebuildStats,
    cancelReplyCheckV2: schedulerRuntime.cancelReplyCheckV2,
    scheduleReplyCheckV2: schedulerRuntime.scheduleReplyCheckV2,
    busyReasonV2: schedulerRuntime.busyReasonV2,
    isConversationBusyV2: schedulerRuntime.isConversationBusyV2,
    armPendingWakeTimerV2: schedulerRuntime.armPendingWakeTimerV2,
    resolveEffectiveMergeWaitMsV2: schedulerRuntime.resolveEffectiveMergeWaitMsV2,
    extendPendingMessageMergeV2: schedulerRuntime.extendPendingMessageMergeV2,
    scheduleWakeV2: schedulerRuntime.scheduleWakeV2,
    replayPendingWakeReasonsV2: schedulerRuntime.replayPendingWakeReasonsV2,
    setupSleepTimerV2: schedulerRuntime.setupSleepTimerV2,
    cancelProactiveCheckV2: schedulerRuntime.cancelProactiveCheckV2,
    isGroupInProactiveSelection: schedulerRuntime.isGroupInProactiveSelection,
    proactiveTargetEnabled: schedulerRuntime.proactiveTargetEnabled,
    syncProactiveTimersV2: schedulerRuntime.syncProactiveTimersV2,
    getOwnerProactiveSchedule: schedulerRuntime.getOwnerProactiveSchedule,
    scheduleProactiveCheckV2: schedulerRuntime.scheduleProactiveCheckV2,
    runFriendProactiveCheckNowV2: schedulerRuntime.runFriendProactiveCheckNowV2,
    clearSocialV2Timers: schedulerRuntime.clearSocialV2Timers,
    clearAllSocialV2Timers: schedulerRuntime.clearAllSocialV2Timers,
  };
}
