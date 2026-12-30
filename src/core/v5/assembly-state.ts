import { PendingWakes } from './wake-ownership.js';

// Only session-local containers live here. The bridge wires service-specific caches.
export function createSessionStores() {
  const feedbackTimes = new Map<string, number[]>();
  const turnNoticeTimes = new Map<string, number>();
  const slangResearchingIds = new Set<string>();
  const learnerSessions = new Set<string>();
  const sendToolSucceededSessions = new Set<string>();
  const v2TurnStartAt = new Map<string, number>();
  const pendingWakeKeys = new PendingWakes();
  const hostLookupUsedKeys = new Set<string>();
  const activeWaits = new Map<string, number>();
  const turnLeaseNoted = new Set<string>();
  const pendingWakeLeaseTimers = new Map<string, NodeJS.Timeout>();
  const wakeConfigUpdatedKeys = new Set<string>();
  const markReadCalledKeys = new Set<string>();
  const wakeConfigMissCount = new Map<string, number>();
  const sessionPromises = new Map<string, Promise<string>>();
  const pendingCarryoverReasons = new Map<string, string>();
  const genericWakeCounter = new Map<string, number>();
  const genericChannelLocks = new Map<string, Promise<void>>();
  const seenForwardIds = new Map<string, Set<string>>();
  const seenMessageIds = new Set<string>();
  const modelAppliedSessions = new Map<string, number>();
  const reverse = new Map<string, string>();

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
  return {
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
  };
}
