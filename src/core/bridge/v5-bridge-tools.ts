import { spawn as spawnDetached, } from 'node:child_process';
import { unwrap, } from '../turn-collector.js';
import { BiliAuthError, normalizeBiliConfig, parseRoamShareTargets, } from '../bili-client.js';
import { normalizeCompanionConfig, } from '../companion-state.js';
import { normalizeGroupStyleConfig, } from '../group-style.js';
import { normalizeDouyinConfig, } from '../douyin-watch.js';
import { normalizeSharedMemoryConfig, } from '../shared-memory.js';
import { normalizeGenericChannelConfig, } from '../generic-adapter.js';
import { sanitizeDisplayName, } from '../memory-sqlite.js';
import { checkPluginUpdate, getInstalledPluginDir, getLocalVersionInfoAsync as getLocalVersionInfo, performOnlineUpdate, } from '../self-updater.js';
import { callClientLsRpc, discoverClientLanguageServer, } from '../client-ls-runner.js';
import { normalizeOwnerProactiveSchedule, stripHiddenProactiveTags, } from '../owner-proactive.js';
import { parsePlatformKey, makePlatformKey, contactCompositeKey, isGroupSessionKey, isPrivateSessionKey, } from '../platform-key.js';
import { maskTtsConfig, normalizeTtsConfig, synthesizeSpeech, } from '../v5/tts-core.js';
import { maskSemanticAuxConfig, normalizeSemanticAuxConfig, } from '../semantic-backend.js';
import { applyRoleInjectLimit, } from './role-preset-files.js';
import { normalizeModeInput, readJsonSafe, readConfigObject, atomicWriteText, atomicWriteJson, agyEffortOptions,
  normalizeReasoningEffort, escapeCqText, unquoteJsonString, sanitizeRoleName, normalizeOwnerQQ, normalizeAdminQQs,
  normalizeAccessMode, normalizeWechatConfig, sleep, withTimeout, } from './bootstrap-fs-and-lock.js';
import type { BridgeServices as BridgeAssembly, RuntimeConfig } from './v5-bridge-contracts.js';


type ToolsDependencies = {
  stores: Pick<BridgeAssembly['stores'], 'activeTurnReadOnlyLeases' | 'activeWaits' | 'biliRuntime' | 'collectors' |
    'feedbackTimes' | 'forwardMediaRefs' | 'getBotForKey' | 'getSocialV2State' | 'markReadCalledKeys' |
    'memContactsCache' | 'messageMediaStore' | 'modelAppliedSessions' | 'onebotLauncher' |
    'pendingCarryoverReasons' | 'pendingSendToolCalls' | 'pendingWakeKeys' | 'qqEntityIds' | 'refImageStore' |
    'reverse' | 'seenForwardIds' | 'sendToolSucceededSessions' | 'sessionPromises' | 'sessionTransportMap' |
    'slangExtractionCooldowns' | 'slangResearchingIds' | 'slangSubmitTimes' | 'slangWindows' | 'social' |
    'socialV2' | 'toolCallNames' | 'turnLeaseNoted' | 'v2TurnStartAt' | 'wakeConfigMissCount' |
    'wakeConfigUpdatedKeys' | 'wechatEntityIds' | 'whaleWechatAdapter'>;
  notices: Pick<BridgeAssembly['notices'], 'acknowledgeMessagesV2' | 'assertGroupMember' | 'cancelAllSocialTimers' |
    'cancelSocialTimers' | 'cleanupSocialForModeChange' | 'enterActive' | 'flushSummaries' |
    'initialPromptMaxChars' | 'initialPrompts' | 'leaveActive' | 'noteModelMessagesV2' | 'readThroughSeqV2' |
    'recordSentMessagesV2' | 'replyTimingV2' | 'requestedReadThroughSeqV2' | 'resolveReplyInfo' |
    'resolveReplyTargetV2' | 'saveSocialV2State' | 'selfIdentityTextV2' | 'setInitialPrompt'>;
  delivery: Pick<BridgeAssembly['delivery'], 'checkDsh' | 'clearAllPendingWakeLeases' | 'disarmPendingWakeLease' |
    'forgetDeliveryCursor' | 'isAgyEngineReady' | 'isSessionAllowedInCurrentMode' | 'modeAllowed' | 'priceTable' |
    'queued' | 'queuedHintAt' | 'reconcileSessionPolicies' | 'sessionModels' | 'stopRetiredSessionWork' |
    'tokenLedger'>;
  media: Pick<BridgeAssembly['media'], 'applyStickerNoteV2' | 'collectStickerV2' | 'commitStickerEntries' |
    'computeGapsV2' | 'getSelfAvatarThumbForSession' | 'getStickerImageData' | 'getVisibleStickerEntries' |
    'isSelfSentMessageId' | 'maybeQueueSlangResearch' | 'readStickerImageBuffer' | 'resolveSelfAvatarPath' |
    'resolveVoicePathForOperator' | 'resolveVoicePathForV2' | 'runSlangResearch' | 'saveStickerStoreSafe' |
    'scanLocalStickerEntries' | 'selfRefShownSessions' | 'sendExtractedVideoV2' | 'sendGeneratedImageV2' |
    'sendMessagesV2' | 'sendSelfImageV2' | 'sendStickerV2' | 'sendVoiceForV2' | 'sendVoiceV2' | 'sendWebImageV2' |
    'setStickerRemarkV2' | 'shareMusicCardV2' | 'speakVoiceV2' | 'stickerEnabled' | 'syncStickerLibrary' |
    'verifyVoiceMessageSent' | 'voiceBudgetCheck' | 'voiceBudgetCommit' | 'voiceCfg' | 'voiceLibrary'>;
  identity: Pick<BridgeAssembly['identity'], 'biliClient' | 'factCheckStore' | 'getResolvedIdentityLinks' |
    'idiomHistoryStore' | 'isOwnerBiliSessionKey' | 'isOwnerChatSessionKey' | 'isOwnerPrivateSessionKey' |
    'isOwnerQqSessionKey' | 'isOwnerUser' | 'isOwnerWechatSessionKey' | 'musicClient' | 'ownerContext' |
    'reminderStore' | 'resolveLinkedPeer' | 'resolveOwnerWechatUid' | 'resolveWechatUid' | 'sharedMemory' |
    'trpgStore' | 'v2ToolEnabled'>;
  memory: Pick<BridgeAssembly['memory'], 'botPermissions' | 'promptAudit' | 'runtimeMetrics' | 'silenceJudge' |
    'sqliteMemory'>;
  companion: Pick<BridgeAssembly['companion'], 'agyDailySchedule' | 'autoHealWatchdog' | 'companionState' |
    'currentEmbeddingModelLabel' | 'douyinCdp' | 'douyinWatch' | 'drainSlowRuntimeQueue' | 'elasticRollover' |
    'embedSingleFactQuietly' | 'genericAdapter' | 'groupStyleManager' | 'ncmTogether' | 'qzoneClient' |
    'resolveDynamicQzoneImages' | 'runAutonomousQzonePost' | 'runSleepWithSemantic' | 'runtimeDb' | 'semanticAux' |
    'slowWorkerPool' | 'syncQzoneAutoScheduler'>;
  backend: Pick<BridgeAssembly['backend'], 'extensionManager' | 'extensionMarket' | 'fetchMediaData' |
    'fetchOneBotAvBuffer' | 'findMessageMedia' | 'toModelMedia'>;
  contacts: Pick<BridgeAssembly['contacts'], 'applyContactsSnapshot' | 'dismissFriendProfile' |
    'dispatchBiliWakePrompt' | 'ensureMissingGroupNames' | 'ensureSession' | 'getAllowedBiliMids' |
    'getBiliShareCandidates' | 'getContactsCacheControls' | 'getGroupRecentMessagesForStyle' |
    'getMemContactsCached' | 'isCliProcessIdentityBound' | 'isWechatKey' | 'onebotHealthSnapshot' |
    'resolveBiliStickerFilePath' | 'resolveSessionPlatform' | 'resolveWechatLauncherConfig' | 'scheduleBiliWatch' |
    'seedContactsCacheFromDisk' | 'setContactsCachePaused' | 'triggerBiliRoamShare' | 'triggerReminderNow' |
    'undismissFriendProfile' | 'wechatHealthSnapshot'>;
  outbound: Pick<BridgeAssembly['outbound'], 'appendMemoryV2' | 'captureSendGuard' | 'currentRoleHintV2' |
    'deliverPrompt' | 'drainAllPromptQueues' | 'drainPromptQueue' | 'formatParticipationV2' |
    'redactKnownTokensOnly' | 'resetSendChain' | 'resolveSessionPromptHintsV2' | 'roleForWake' | 'sendToQQ' |
    'shouldBlockSilentReply' | 'suggestQuietMsV2'>;
  files: Pick<BridgeAssembly['files'], 'allowed' | 'appendActivity' | 'backupPresetFile' | 'canonicalV2Key' |
    'catAgentsMdPath' | 'forgetAgentToken' | 'hardenStateDirAcl' | 'hasKnownTokenFragment' |
    'invalidateRolePresetCache' | 'knownPresetName' | 'listPresetBackups' | 'log' | 'presetPromptWarnings' |
    'presetStatus' | 'readActivityTail' | 'readPresetPromptText' | 'readRoleContent' | 'readRoleState' |
    'redactSensitiveText' | 'releaseLock' | 'rememberProtectedCredential' | 'resolveSessionRole' | 'roleFilePath' |
    'roleSummaries' | 'roleWarnings' | 'safeResolveAgyBinary' | 'saveState' | 'setSessionRoleOverride' |
    'validateRoleContent' | 'validateRoleName' | 'writeRoleContent' | 'writeRoleState'>;
  wake: Pick<BridgeAssembly['wake'], 'appendFeedbackEntry' | 'buildV2TargetTokenHeader' | 'cancelProactiveCheckV2' |
    'cancelReplyCheckV2' | 'clearAllSocialV2Timers' | 'clearSocialV2Timers' | 'readFeedbackEntries' |
    'readToolLog' | 'runFriendProactiveCheckNowV2' | 'scheduleProactiveCheckV2' | 'scheduleReplyCheckV2' |
    'sendWakePromptV2' | 'setupSleepTimerV2' | 'stickerVectorIndex' | 'syncProactiveTimersV2'>;
  social: Pick<BridgeAssembly['social'], 'adjustOwnerSlotByBotV2' | 'allowSlangSubmit' |
    'applySessionWakeOverrideNowV2' | 'cancelOwnerEventAlarmV2' | 'cancelOwnerSleepModeV2' |
    'clearOwnerProactiveLogsV2' | 'computeWakeSafetyV2' | 'confirmedSlangListV2' | 'createOwnerEventAlarmV2' |
    'currentRoleHint' | 'defaultWakeConfigV2' | 'ensureWakeableV2' | 'enterOwnerSleepModeV2' | 'fetchModelCatalog' |
    'findCjkSpaceWarning' | 'findSplitBoundaryWarning' | 'formatMemoryV2' | 'forwardMediaKey' |
    'getOwnerProactiveStatusV2' | 'invalidateSlangLearnerSession' | 'isSleepingConfigV2' | 'normalizeSpeakerIdsV2' |
    'onOwnerRawSleepTagV2' | 'pickWakeTriggersV2' | 'preSleepWaitBlockedV2' | 'publicSlangEntry' |
    'queueSlangTask' | 'refreshAllDefaultWakeConfigsV2' | 'rememberForwardMedia' | 'resolveSessionWakeCustomV2' |
    'resolveSessionWakeOverrideV2' | 'runOwnerProactiveCheckNowV2' | 'runSlangExtraction' | 'saveSlangStore' |
    'scheduleOwnerProactiveV2' | 'wakeResetOwnerProactiveV2'>;
  mux: Pick<BridgeAssembly['mux'], 'cancelPendingEntry'>;
};

export function wireTools(ctx: ToolsDependencies) {
  const { social, socialV2, biliRuntime, activeWaits, sessionTransportMap, qqEntityIds, wechatEntityIds, collectors,
    feedbackTimes, forwardMediaRefs, markReadCalledKeys, memContactsCache, messageMediaStore, modelAppliedSessions,
    pendingCarryoverReasons, pendingSendToolCalls, pendingWakeKeys, activeTurnReadOnlyLeases, reverse,
    seenForwardIds, sendToolSucceededSessions, sessionPromises, slangExtractionCooldowns, slangResearchingIds,
    slangSubmitTimes, slangWindows, toolCallNames, turnLeaseNoted, v2TurnStartAt, wakeConfigMissCount,
    wakeConfigUpdatedKeys, refImageStore, getBotForKey, getSocialV2State, } = ctx.stores;
  const { initialPrompts, saveSocialV2State, acknowledgeMessagesV2, assertGroupMember, cancelAllSocialTimers,
    cancelSocialTimers, cleanupSocialForModeChange, enterActive, flushSummaries, initialPromptMaxChars, leaveActive,
    noteModelMessagesV2, readThroughSeqV2, recordSentMessagesV2, replyTimingV2, requestedReadThroughSeqV2,
    resolveReplyInfo, resolveReplyTargetV2, selfIdentityTextV2, setInitialPrompt, } = ctx.notices;
  const { queued, queuedHintAt, sessionModels, tokenLedger, priceTable, isSessionAllowedInCurrentMode, isAgyEngineReady,
    checkDsh, clearAllPendingWakeLeases, disarmPendingWakeLease, forgetDeliveryCursor, modeAllowed,
    reconcileSessionPolicies, stopRetiredSessionWork, } = ctx.delivery;
  const { selfRefShownSessions, syncStickerLibrary, scanLocalStickerEntries, saveStickerStoreSafe, readStickerImageBuffer,
    getSelfAvatarThumbForSession, applyStickerNoteV2, collectStickerV2, computeGapsV2, getStickerImageData,
    isSelfSentMessageId, maybeQueueSlangResearch, resolveSelfAvatarPath, resolveVoicePathForOperator,
    resolveVoicePathForV2, runSlangResearch, sendGeneratedImageV2, sendMessagesV2, sendSelfImageV2, sendStickerV2,
    sendVoiceForV2, speakVoiceV2, shareMusicCardV2, sendVoiceV2, sendWebImageV2, sendExtractedVideoV2,
    setStickerRemarkV2, stickerEnabled, commitStickerEntries, getVisibleStickerEntries,
    verifyVoiceMessageSent, voiceBudgetCheck, voiceBudgetCommit, voiceCfg, voiceLibrary, } = ctx.media;
  const { ownerContext, sharedMemory, biliClient, trpgStore, factCheckStore, idiomHistoryStore, reminderStore, musicClient,
    isOwnerBiliSessionKey, isOwnerQqSessionKey, isOwnerWechatSessionKey, isOwnerChatSessionKey,
    isOwnerPrivateSessionKey, isOwnerUser, resolveWechatUid, resolveOwnerWechatUid, getResolvedIdentityLinks,
    resolveLinkedPeer, v2ToolEnabled, } = ctx.identity;
  const { botPermissions, silenceJudge, sqliteMemory, promptAudit, runtimeMetrics, } = ctx.memory;
  const { semanticAux, genericAdapter, companionState, agyDailySchedule, groupStyleManager, douyinCdp, douyinWatch,
    qzoneClient, runAutonomousQzonePost, resolveDynamicQzoneImages, syncQzoneAutoScheduler, runtimeDb,
    slowWorkerPool, elasticRollover, ncmTogether, autoHealWatchdog, drainSlowRuntimeQueue, runSleepWithSemantic,
    embedSingleFactQuietly, currentEmbeddingModelLabel, } = ctx.companion;
  const { extensionManager, extensionMarket, fetchMediaData, fetchOneBotAvBuffer, findMessageMedia, toModelMedia, } = ctx.backend;
  const { getMemContactsCached, getContactsCacheControls, setContactsCachePaused, dismissFriendProfile,
    undismissFriendProfile, getAllowedBiliMids, getGroupRecentMessagesForStyle, getBiliShareCandidates,
    scheduleBiliWatch, triggerBiliRoamShare, resolveBiliStickerFilePath, onebotHealthSnapshot, wechatHealthSnapshot,
    applyContactsSnapshot, resolveWechatLauncherConfig, isWechatKey, resolveSessionPlatform,
    isCliProcessIdentityBound, dispatchBiliWakePrompt, ensureMissingGroupNames, ensureSession,
    seedContactsCacheFromDisk, triggerReminderNow, } = ctx.contacts;
  const { sendToQQ, redactKnownTokensOnly, appendMemoryV2, captureSendGuard, resetSendChain, currentRoleHintV2, deliverPrompt,
    drainAllPromptQueues, drainPromptQueue, formatParticipationV2, resolveSessionPromptHintsV2, roleForWake,
    shouldBlockSilentReply, suggestQuietMsV2, } = ctx.outbound;
  const { canonicalV2Key, rememberProtectedCredential, hasKnownTokenFragment, redactSensitiveText, saveState, releaseLock,
    appendActivity, readActivityTail, log, allowed, backupPresetFile, invalidateRolePresetCache, catAgentsMdPath,
    forgetAgentToken, hardenStateDirAcl, knownPresetName, listPresetBackups, presetPromptWarnings, presetStatus,
    readPresetPromptText, readRoleContent, readRoleState, roleFilePath, roleSummaries, roleWarnings,
    safeResolveAgyBinary, resolveSessionRole, setSessionRoleOverride, validateRoleContent, validateRoleName,
    writeRoleContent, writeRoleState, } = ctx.files;
  const { stickerVectorIndex, appendFeedbackEntry, buildV2TargetTokenHeader, cancelProactiveCheckV2, cancelReplyCheckV2,
    clearAllSocialV2Timers, clearSocialV2Timers, readFeedbackEntries, readToolLog, scheduleProactiveCheckV2,
    runFriendProactiveCheckNowV2, scheduleReplyCheckV2, sendWakePromptV2, syncProactiveTimersV2, setupSleepTimerV2, } = ctx.wake;
  const { allowSlangSubmit, computeWakeSafetyV2, confirmedSlangListV2, currentRoleHint, ensureWakeableV2, fetchModelCatalog,
    findCjkSpaceWarning, findSplitBoundaryWarning, formatMemoryV2, resolveSessionWakeOverrideV2,
    resolveSessionWakeCustomV2, applySessionWakeOverrideNowV2, defaultWakeConfigV2, forwardMediaKey,
    invalidateSlangLearnerSession, isSleepingConfigV2, normalizeSpeakerIdsV2, pickWakeTriggersV2,
    preSleepWaitBlockedV2, publicSlangEntry, queueSlangTask, refreshAllDefaultWakeConfigsV2, rememberForwardMedia,
    runSlangExtraction, saveSlangStore, getOwnerProactiveStatusV2, scheduleOwnerProactiveV2,
    runOwnerProactiveCheckNowV2, enterOwnerSleepModeV2, cancelOwnerSleepModeV2, wakeResetOwnerProactiveV2,
    createOwnerEventAlarmV2, cancelOwnerEventAlarmV2, adjustOwnerSlotByBotV2, clearOwnerProactiveLogsV2,
    onOwnerRawSleepTagV2, } = ctx.social;
  const { cancelPendingEntry, } = ctx.mux;
  return {
        social, socialV2, biliRuntime, activeWaits, sessionTransportMap, qqEntityIds, wechatEntityIds, collectors, feedbackTimes,
        forwardMediaRefs, initialPrompts, markReadCalledKeys, memContactsCache, messageMediaStore, modelAppliedSessions,
        pendingCarryoverReasons, pendingSendToolCalls, pendingWakeKeys, activeTurnReadOnlyLeases, queued, queuedHintAt, reverse,
        seenForwardIds, sendToolSucceededSessions, sessionModels, sessionPromises, slangExtractionCooldowns, slangResearchingIds,
        slangSubmitTimes, slangWindows, toolCallNames, turnLeaseNoted, v2TurnStartAt, wakeConfigMissCount, wakeConfigUpdatedKeys,
        selfRefShownSessions, ownerContext, botPermissions, silenceJudge, sqliteMemory, semanticAux, sharedMemory, genericAdapter,
        whaleWechatAdapter: ctx.stores.whaleWechatAdapter, biliClient, BiliAuthError, companionState, agyDailySchedule, groupStyleManager, douyinCdp, douyinWatch,
        qzoneClient, runAutonomousQzonePost, resolveDynamicQzoneImages, syncQzoneAutoScheduler, tokenLedger, runtimeDb, slowWorkerPool,
        elasticRollover, promptAudit, runtimeMetrics, onebotLauncher: ctx.stores.onebotLauncher, priceTable, extensionManager, extensionMarket, refImageStore, trpgStore,
        factCheckStore, idiomHistoryStore, reminderStore, musicClient, ncmTogether, autoHealWatchdog, drainSlowRuntimeQueue, readConfigObject,
        atomicWriteJson, atomicWriteText, readJsonSafe, normalizeSemanticAuxConfig, maskSemanticAuxConfig, runSleepWithSemantic,
        embedSingleFactQuietly, currentEmbeddingModelLabel, getMemContactsCached, getContactsCacheControls, setContactsCachePaused,
        dismissFriendProfile, undismissFriendProfile, sanitizeDisplayName, normalizeSharedMemoryConfig, normalizeGenericChannelConfig,
        getAllowedBiliMids, isOwnerBiliSessionKey, isOwnerQqSessionKey, isOwnerWechatSessionKey, isOwnerChatSessionKey,
        isOwnerPrivateSessionKey, isOwnerUser, resolveWechatUid, resolveOwnerWechatUid, getResolvedIdentityLinks, resolveLinkedPeer, sendToQQ,
        canonicalV2Key, normalizeBiliConfig, parseRoamShareTargets, normalizeCompanionConfig, normalizeGroupStyleConfig,
        getGroupRecentMessagesForStyle, getBiliShareCandidates, isSessionAllowedInCurrentMode, normalizeDouyinConfig, scheduleBiliWatch,
        triggerBiliRoamShare, resolveBiliStickerFilePath, rememberProtectedCredential, hasKnownTokenFragment, redactSensitiveText,
        redactKnownTokensOnly, onebotHealthSnapshot, wechatHealthSnapshot, isAgyEngineReady, getLocalVersionInfo, getInstalledPluginDir,
        checkPluginUpdate, performOnlineUpdate, discoverClientLanguageServer, callClientLsRpc, saveState, saveSocialV2State,
        syncStickerLibrary, stickerVectorIndex, scanLocalStickerEntries, saveStickerStoreSafe, readStickerImageBuffer,
        getSelfAvatarThumbForSession, releaseLock, spawnDetached, appendActivity, readActivityTail, log, acknowledgeMessagesV2,
        agyEffortOptions, allowSlangSubmit, allowed: (...[k, id, access, plat]: Parameters<import('./console-server-runtime.js').ConsoleDependencies['allowed']>) => allowed(k, id, access as RuntimeConfig, plat),
        appendFeedbackEntry, appendMemoryV2, applyContactsSnapshot, applyRoleInjectLimit, applyStickerNoteV2, assertGroupMember,
        backupPresetFile, invalidateRolePresetCache, resolveWechatLauncherConfig, normalizeWechatConfig, isWechatKey, getBotForKey,
        resolveSessionPlatform, parsePlatformKey, makePlatformKey, contactCompositeKey, isGroupSessionKey, isPrivateSessionKey,
        buildV2TargetTokenHeader, isCliProcessIdentityBound, cancelAllSocialTimers, cancelPendingEntry, cancelProactiveCheckV2,
        cancelReplyCheckV2, cancelSocialTimers, captureSendGuard, catAgentsMdPath, checkDsh, cleanupSocialForModeChange,
        clearAllPendingWakeLeases, disarmPendingWakeLease, resetSendChain, clearAllSocialV2Timers, clearSocialV2Timers, collectStickerV2,
        computeGapsV2, computeWakeSafetyV2, confirmedSlangListV2, currentRoleHint, currentRoleHintV2, deliverPrompt, dispatchBiliWakePrompt,
        drainAllPromptQueues, drainPromptQueue, ensureMissingGroupNames, ensureSession, ensureWakeableV2, enterActive, escapeCqText,
        fetchMediaData, fetchModelCatalog, fetchOneBotAvBuffer, findCjkSpaceWarning, findMessageMedia, findSplitBoundaryWarning,
        flushSummaries, forgetAgentToken, forgetDeliveryCursor, formatMemoryV2, formatParticipationV2, resolveSessionPromptHintsV2,
        resolveSessionWakeOverrideV2, resolveSessionWakeCustomV2, applySessionWakeOverrideNowV2, defaultWakeConfigV2, forwardMediaKey,
        getSocialV2State, getStickerImageData, hardenStateDirAcl, initialPromptMaxChars, invalidateSlangLearnerSession, isSelfSentMessageId,
        isSleepingConfigV2, knownPresetName, leaveActive, listPresetBackups, maybeQueueSlangResearch, modeAllowed, normalizeModeInput,
        normalizeOwnerQQ, normalizeAdminQQs, normalizeAccessMode, normalizeReasoningEffort, normalizeSpeakerIdsV2, noteModelMessagesV2,
        pickWakeTriggersV2, preSleepWaitBlockedV2, presetPromptWarnings, presetStatus, publicSlangEntry, queueSlangTask, readFeedbackEntries,
        readPresetPromptText, readRoleContent, readRoleState, readThroughSeqV2, readToolLog, reconcileSessionPolicies, recordSentMessagesV2,
        refreshAllDefaultWakeConfigsV2, rememberForwardMedia, replyTimingV2, requestedReadThroughSeqV2, resolveReplyInfo,
        resolveReplyTargetV2, resolveSelfAvatarPath, resolveVoicePathForOperator, resolveVoicePathForV2, roleFilePath, roleForWake,
        roleSummaries, roleWarnings, runSlangExtraction, runSlangResearch, safeResolveAgyBinary, sanitizeRoleName, saveSlangStore,
        scheduleProactiveCheckV2, runFriendProactiveCheckNowV2, scheduleReplyCheckV2, seedContactsCacheFromDisk, selfIdentityTextV2,
        sendGeneratedImageV2, sendMessagesV2, sendSelfImageV2, sendStickerV2, sendVoiceForV2, speakVoiceV2, normalizeTtsConfig, maskTtsConfig,
        synthesizeSpeech, triggerReminderNow, shareMusicCardV2, sendVoiceV2, sendWakePromptV2, syncProactiveTimersV2,
        getOwnerProactiveStatusV2, scheduleOwnerProactiveV2, runOwnerProactiveCheckNowV2, enterOwnerSleepModeV2, cancelOwnerSleepModeV2,
        wakeResetOwnerProactiveV2, createOwnerEventAlarmV2, cancelOwnerEventAlarmV2, adjustOwnerSlotByBotV2, clearOwnerProactiveLogsV2,
        onOwnerRawSleepTagV2, normalizeOwnerProactiveSchedule, stripHiddenProactiveTags, sendWebImageV2, sendExtractedVideoV2,
        resolveSessionRole, setSessionRoleOverride, setInitialPrompt, setStickerRemarkV2, setupSleepTimerV2,
        shouldBlockSilentReply, sleep, stickerEnabled, commitStickerEntries, getVisibleStickerEntries, stopRetiredSessionWork,
        suggestQuietMsV2, toModelMedia, unquoteJsonString, unwrap, v2ToolEnabled, validateRoleContent, validateRoleName,
        verifyVoiceMessageSent, voiceBudgetCheck, voiceBudgetCommit, voiceCfg, voiceLibrary, withTimeout, writeRoleContent, writeRoleState,
  };
}

type ConsoleParams = Parameters<
  typeof import('./lifecycle-and-whale-wiring.js').launchBridgeConsoleServer
>[0]['runtimeParams'];

type BindConsoleSettingsDependencies = {
  notices: Pick<BridgeAssembly['notices'], 'getInitialPromptsWritable' | 'setInitialPromptsWritable'>;
  media: Pick<BridgeAssembly['media'], 'getStickerSyncedAt' | 'setStickerSyncedAt'>;
  delivery: Pick<BridgeAssembly['delivery'], 'getLastMode' | 'setLastMode'>;
  stores: Pick<BridgeAssembly['stores'], 'closedAgentPreset' | 'consoleServerRef' | 'currentMode' | 'dshReady' |
    'pending' | 'selfDisplayName' | 'selfNickname' | 'selfUserId' | 'sessionEpoch' | 'slangEntries' |
    'slangStoreWritable' | 'stickerEntries' | 'stickerStoreWritable'>;
  files: Pick<BridgeAssembly['files'], 'modelSelectionEpoch' | 'roleInjectMaxChars'>;
};

// Read active state at invocation time so the console follows mode and session changes.
export function bindConsoleSettings(ctx: BindConsoleSettingsDependencies) {
  const { getInitialPromptsWritable, setInitialPromptsWritable } = ctx.notices;
  const { getStickerSyncedAt, setStickerSyncedAt } = ctx.media;
  const { getLastMode, setLastMode } = ctx.delivery;
  return function consoleSettings() {
    const consoleMode = {
      getDshReady: () => ctx.stores.dshReady,
      setDshReady: (v) => {
        ctx.stores.dshReady = v;
      },
      getCurrentMode: () => ctx.stores.currentMode,
      setCurrentMode: (v) => {
        ctx.stores.currentMode = v;
      },
      getLastMode,
      setLastMode,
      getClosedAgentPreset: () => ctx.stores.closedAgentPreset,
      setClosedAgentPreset: (v) => {
        ctx.stores.closedAgentPreset = v;
      },
      getSessionEpoch: () => ctx.stores.sessionEpoch,
      setSessionEpoch: (v) => {
        ctx.stores.sessionEpoch = v;
      },
      getModelSelectionEpoch: () => ctx.files.modelSelectionEpoch,
      setModelSelectionEpoch: (v) => {
        ctx.files.modelSelectionEpoch = v;
      },
      getRoleInjectMaxChars: () => ctx.files.roleInjectMaxChars,
      setRoleInjectMaxChars: (v) => {
        ctx.files.roleInjectMaxChars = v;
      },
    } satisfies Partial<ConsoleParams>;
    const consoleProfile = {
      getSelfDisplayName: () => ctx.stores.selfDisplayName,
      setSelfDisplayName: (v) => {
        ctx.stores.selfDisplayName = v;
      },
      getSelfNickname: () => ctx.stores.selfNickname,
      setSelfNickname: (v) => {
        ctx.stores.selfNickname = v;
      },
      getSelfUserId: () => ctx.stores.selfUserId,
      setSelfUserId: (v) => {
        ctx.stores.selfUserId = String(v);
      },
      getStickerEntries: () => ctx.stores.stickerEntries,
      setStickerEntries: (v) => {
        ctx.stores.stickerEntries = Array.isArray(v) ? v : [];
      },
      getStickerStoreWritable: () => ctx.stores.stickerStoreWritable,
      setStickerStoreWritable: (v) => {
        ctx.stores.stickerStoreWritable = v;
      },
      getStickerSyncedAt,
      setStickerSyncedAt,
    } satisfies Partial<ConsoleParams>;
    const consolePersistence = {
      getSlangEntries: () => ctx.stores.slangEntries,
      setSlangEntries: (v) => {
        ctx.stores.slangEntries = v;
      },
      getSlangStoreWritable: () => ctx.stores.slangStoreWritable,
      setSlangStoreWritable: (v) => {
        ctx.stores.slangStoreWritable = v;
      },
      getInitialPromptsWritable,
      setInitialPromptsWritable,
      getPending: () => ctx.stores.pending,
      setPending: (v) => {
        ctx.stores.pending = v;
      },
      setConsoleServerRef: (s) => {
        ctx.stores.consoleServerRef = s;
      },
    } satisfies Partial<ConsoleParams>;

    return { ...consoleMode, ...consoleProfile, ...consolePersistence };
  };
}
