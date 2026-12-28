import { PendingWakes } from './wake-ownership.js';
import type { Resource, RuntimeConversation } from '../bridge/v5-bridge-contracts.js';

import type { Contacts } from '../bridge/contacts-and-session-runner.js';
import type { createSlangRuntime } from '../bridge/slang-runtime.js';
import type { createMuxAndNoticeRuntime } from '../bridge/mux-and-notice-runtime.js';
import type { createSendChainAndPromptQueue } from '../bridge/qq-send-chain-and-prompt-queue.js';
import type { createCompanionAndSlowRuntime } from '../bridge/companion-and-slow-runtime.js';
import type { createIncomingCommandAndChatHandler } from '../bridge/incoming-command-and-chat-handler.js';
import type { createWakeAndRoleHelpers } from '../bridge/social-v2-wake-and-role-helpers.js';
import type { createSocialV1Engine } from '../bridge/social-v1-engine.js';
import type { createBiliPollRuntime } from '../bridge/bili-poll-runtime.js';
import type { createBiliAndReminderRuntime } from '../bridge/bili-and-reminder-scheduler.js';
import type { createBiliRoamCoverRuntime } from '../bridge/aux-runtime-wiring.js';
type Inputs<T extends (...args: never[]) => unknown> = NonNullable<Parameters<T>[0]>;
// Each bridge process owns its own session caches and transport state.
export function createBridgeStateStores() {
  const slangWindows: Inputs<typeof createSlangRuntime>['slangWindows'] = new Map();
  const slangExtractionCooldowns: Inputs<typeof createSlangRuntime>['slangExtractionCooldowns'] = new Map();
  const slangSubmitTimes: Inputs<typeof createSlangRuntime>['slangSubmitTimes'] = new Map();
  const feedbackTimes = new Map<string, number[]>();
  const turnNoticeTimes = new Map<string, number>();
  const slangResearchingIds = new Set<string>();
  const learnerSessions = new Set<string>();
  const learnerCollectors: Inputs<typeof createMuxAndNoticeRuntime>['learnerCollectors'] = new Map();
  const learnerWaiters: Inputs<typeof createSlangRuntime>['learnerWaiters'] = new Map();

  const collectors: Inputs<typeof createMuxAndNoticeRuntime>['collectors'] = new Map();
  const sendToolSucceededSessions = new Set<string>();
  const v2TurnStartAt = new Map<string, number>();
  const toolCallNames: Inputs<typeof createMuxAndNoticeRuntime>['toolCallNames'] = new Map();
  const pendingSendToolCalls: Inputs<typeof createMuxAndNoticeRuntime>['pendingSendToolCalls'] = new Map();
  const pendingWakeKeys = new PendingWakes();
  const activeTurnReadOnlyLeases: Resource<'activeTurnReadOnlyLeases'> = new Map();
  const hostLookupUsedKeys = new Set<string>();
  const activeWaits = new Map<string, number>();
  const turnLeaseNoted = new Set<string>();
  const pendingWakeLeaseTimers = new Map<string, NodeJS.Timeout>();
  const wakeConfigUpdatedKeys = new Set<string>();
  const markReadCalledKeys = new Set<string>();
  const wakeConfigMissCount = new Map<string, number>();
  const sessionPromises = new Map<string, Promise<string>>();
  const promptQueues: Inputs<typeof createSendChainAndPromptQueue>['promptQueues'] = new Map();
  const pendingCarryoverReasons = new Map<string, string>();
  const genericWakeCounter = new Map<string, number>();
  const genericChannelLocks = new Map<string, Promise<void>>();
  const pendingNcmEventByKey: Inputs<typeof createCompanionAndSlowRuntime>['pendingNcmEventByKey'] =
    new Map();
  const messageMediaStore: Inputs<typeof createIncomingCommandAndChatHandler>['messageMediaStore'] =
    new Map();
  const seenForwardIds = new Map<string, Set<string>>();
  const seenMessageIds = new Set<string>();
  const forwardMediaRefs: Inputs<typeof createWakeAndRoleHelpers>['forwardMediaRefs'] = new Map();
  const sessionTransportMap: Inputs<typeof createIncomingCommandAndChatHandler>['sessionTransportMap'] =
    new Map();
  const qqEntityIds = { groups: new Set<string>(), friends: new Set<string>() };
  const wechatEntityIds = { groups: new Set<string>(), friends: new Set<string>() };
  const modelAppliedSessions = new Map<string, number>();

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
  const { wechatHealth, onebotHealth, memContactsCache } = createTransportState();

  const reverse = new Map<string, string>();

  const pendingFactCheckByKey: Resource<'pendingFactCheckByKey'> = new Map();
  const pendingIdiomByKey = new Map<string, { directive: string; at: number }>();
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

function createTransportState() {
  const wechatHealth = {
    connected: false,
    accountOnline: null,
    selfId: '',
    nickname: '',
    lastPacketAt: 0,
    lastError: '',
  };
  const onebotHealth = {
    connected: false,
    lastPacketAt: 0,
    lastPacketKind: '',
    accountOnline: null,
    good: null,
    goodSource: '',
    goodError: '',
    goodCheckedAt: 0,
    degraded: false,
    reason: '',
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
  return { wechatHealth, onebotHealth, memContactsCache };
}
