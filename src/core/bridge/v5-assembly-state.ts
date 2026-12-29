import { createSessionStores } from '../v5/assembly-state.js';
import type { Resource, RuntimeConversation } from './v5-bridge-contracts.js';

import type { Contacts } from './contacts-and-session-runner.js';
import type { createSlangRuntime } from './slang-runtime.js';
import type { createMuxAndNoticeRuntime } from './mux-and-notice-runtime.js';
import type { createSendChainAndPromptQueue } from './qq-send-chain-and-prompt-queue.js';
import type { createCompanionAndSlowRuntime } from './companion-and-slow-runtime.js';
import type { createIncomingCommandAndChatHandler } from './incoming-command-and-chat-handler.js';
import type { createWakeAndRoleHelpers } from './social-v2-wake-and-role-helpers.js';
import type { createSocialV1Engine } from './social-v1-engine.js';
import type { createBiliPollRuntime } from './bili-poll-runtime.js';
import type { createBiliAndReminderRuntime } from './bili-and-reminder-scheduler.js';
import type { createBiliRoamCoverRuntime } from './aux-runtime-wiring.js';
type Inputs<T extends (...args: never[]) => unknown> = NonNullable<Parameters<T>[0]>;
// Each bridge process owns its own session caches and transport state.
export function createBridgeStateStores() {
  const slangWindows: Inputs<typeof createSlangRuntime>['slangWindows'] = new Map();
  const slangExtractionCooldowns: Inputs<typeof createSlangRuntime>['slangExtractionCooldowns'] = new Map();
  const slangSubmitTimes: Inputs<typeof createSlangRuntime>['slangSubmitTimes'] = new Map();
  const learnerCollectors: Inputs<typeof createMuxAndNoticeRuntime>['learnerCollectors'] = new Map();
  const learnerWaiters: Inputs<typeof createSlangRuntime>['learnerWaiters'] = new Map();

  const pending: Inputs<typeof createMuxAndNoticeRuntime>['pending'] = new Map();
  const collectors: Inputs<typeof createMuxAndNoticeRuntime>['collectors'] = new Map();
  const toolCallNames: Inputs<typeof createMuxAndNoticeRuntime>['toolCallNames'] = new Map();
  const pendingSendToolCalls: Inputs<typeof createMuxAndNoticeRuntime>['pendingSendToolCalls'] = new Map();
  const activeTurnReadOnlyLeases: Resource<'activeTurnReadOnlyLeases'> = new Map();
  const promptQueues: Inputs<typeof createSendChainAndPromptQueue>['promptQueues'] = new Map();
  const pendingNcmEventByKey: Inputs<typeof createCompanionAndSlowRuntime>['pendingNcmEventByKey'] =
    new Map();
  const messageMediaStore: Inputs<typeof createIncomingCommandAndChatHandler>['messageMediaStore'] =
    new Map();
  const forwardMediaRefs: Inputs<typeof createWakeAndRoleHelpers>['forwardMediaRefs'] = new Map();
  const sessionTransportMap: Inputs<typeof createIncomingCommandAndChatHandler>['sessionTransportMap'] =
    new Map();
  const qqEntityIds = { groups: new Set<string>(), friends: new Set<string>() };
  const wechatEntityIds = { groups: new Set<string>(), friends: new Set<string>() };

  const social: Inputs<typeof createSocialV1Engine>['social'] &
    Inputs<typeof createSendChainAndPromptQueue>['social'] = {
    states: new Map(),
    recentMessages: new Map(),
    pendingSummaries: new Map(),
    silentContext: new Map(),
    loopTimer: null,
    silentTurns: new Map(),
    pendingTimers: new Map(),
    exitingSessions: new Set<string>(),
  };
  const socialV2 = {
    conversations: new Map<string, RuntimeConversation>(),
    quarantinedConversations: new Map<string, object>(),
    paused: false,
  };
  const biliRuntime: Inputs<typeof createBiliPollRuntime>['biliRuntime'] &
    Inputs<typeof createBiliAndReminderRuntime>['biliRuntime'] &
    Inputs<typeof createBiliRoamCoverRuntime>['biliRuntime'] &
    Inputs<typeof createMuxAndNoticeRuntime>['biliRuntime'] = {
    running: false,
    busy: false,
    roamBusy: false,
    lastPollAt: '',
    lastRoamCheckAt: 0,
    lastError: '',
    timer: null,
    wakeCounter: new Map(),
    sessionTokens: new Map(),
    activeTurns: new Map(),
    commentTargets: new Map(),
    pendingRoamCovers: new Map(),
  };
  const memContactsCache: Contacts = {
    at: 0,
    hydrated: false,
    friends: [],
    groups: [],
    friendMap: new Map(),
    groupMap: new Map(),
    friendPlatformMap: new Map(),
    groupPlatformMap: new Map(),
    dismissedFriendUids: new Set<string>(),
    quarantinedContacts: [],
  };


  const pendingFactCheckByKey: Resource<'pendingFactCheckByKey'> = new Map();
  const pendingIdiomByKey = new Map<string, { directive: string; at: number }>();
  const {
    feedbackTimes,
    turnNoticeTimes,
    slangResearchingIds,
    learnerSessions,
    sendToolSucceededSessions,
    v2TurnStartAt,
    pendingWakeKeys,
    hostLookupUsedKeys,
    activeWaits,
    turnLeaseNoted,
    pendingWakeLeaseTimers,
    wakeConfigUpdatedKeys,
    markReadCalledKeys,
    wakeConfigMissCount,
    sessionPromises,
    pendingCarryoverReasons,
    genericWakeCounter,
    genericChannelLocks,
    seenForwardIds,
    seenMessageIds,
    modelAppliedSessions,
    reverse,
    wechatHealth,
    onebotHealth,
  } = createSessionStores();
  return {
    slangWindows,
    slangExtractionCooldowns,
    slangSubmitTimes,
    feedbackTimes,
    turnNoticeTimes,
    slangResearchingIds,
    learnerSessions,
    learnerCollectors,
    learnerWaiters,
    collectors,
    pending,
    sendToolSucceededSessions,
    v2TurnStartAt,
    toolCallNames,
    pendingSendToolCalls,
    pendingWakeKeys,
    activeTurnReadOnlyLeases,
    hostLookupUsedKeys,
    activeWaits,
    turnLeaseNoted,
    pendingWakeLeaseTimers,
    wakeConfigUpdatedKeys,
    markReadCalledKeys,
    wakeConfigMissCount,
    sessionPromises,
    promptQueues,
    pendingCarryoverReasons,
    genericWakeCounter,
    genericChannelLocks,
    pendingNcmEventByKey,
    messageMediaStore,
    seenForwardIds,
    seenMessageIds,
    forwardMediaRefs,
    sessionTransportMap,
    qqEntityIds,
    wechatEntityIds,
    modelAppliedSessions,
    social,
    socialV2,
    biliRuntime,
    wechatHealth,
    onebotHealth,
    memContactsCache,
    reverse,
    pendingFactCheckByKey,
    pendingIdiomByKey,
  };
}
