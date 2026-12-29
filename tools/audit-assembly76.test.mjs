import test from 'node:test';
import assert from 'node:assert/strict';
import { createBridgeSessionRegistry } from '../.runtime-ts/src/bridge/session-registry.js';

function fixture() {
  const maps = [
    'slangWindows', 'slangExtractionCooldowns', 'slangSubmitTimes', 'feedbackTimes', 'turnNoticeTimes',
    'wakeConfigMissCount', 'sessionPromises', 'promptQueues', 'pendingCarryoverReasons', 'genericWakeCounter',
    'genericChannelLocks', 'pendingNcmEventByKey', 'messageMediaStore', 'seenForwardIds', 'activeTurnReadOnlyLeases',
    'forwardMediaRefs', 'pendingWakeLeaseTimers', 'activeWaits', 'sessionTransportMap', 'pendingFactCheckByKey',
    'pendingIdiomByKey', 'reverse', 'collectors', 'pendingSendToolCalls', 'v2TurnStartAt', 'toolCallNames',
    'modelAppliedSessions',
  ];
  const sets = ['pendingWakeKeys', 'hostLookupUsedKeys', 'wakeConfigUpdatedKeys', 'markReadCalledKeys',
    'sendToolSucceededSessions', 'turnLeaseNoted', 'seenMessageIds'];
  const state = Object.fromEntries(maps.map(name => [name, new Map()]));
  for (const name of sets) state[name] = new Set();
  state.social = { states: new Map(), recentMessages: new Map(), pendingSummaries: new Map(),
    silentContext: new Map(), silentTurns: new Map(), exitingSessions: new Set() };
  const cooldowns = { factCheckAutoCooldown: new Map(), pendingFactCheckPrevCooldown: new Map() };
  const registry = createBridgeSessionRegistry(state, cooldowns);
  return { state, cooldowns, registry };
}

test('rotating a session removes each domain once, preserves transport and leaves unrelated keys intact', () => {
  const { state, cooldowns, registry } = fixture();
  const key = 'qq:group:1';
  const sessionId = 'session-A';
  const sessionMaps = [state.reverse, state.collectors, state.pendingSendToolCalls, state.v2TurnStartAt,
    state.toolCallNames, state.modelAppliedSessions, state.social.silentTurns, state.sendToolSucceededSessions,
    state.turnLeaseNoted, state.social.exitingSessions];
  const { social, seenMessageIds, ...remaining } = state;
  const stores = [...Object.values(remaining), ...Object.values(social), ...Object.values(cooldowns)];
  for (const store of stores) {
    const id = sessionMaps.includes(store) ? sessionId : key;
    if (store instanceof Set) store.add(id).add('other');
    else store.set(id, undefined).set('other', 1);
  }
  const cancelled = [];
  state.activeWaits.set(key, new Set([
    { cancel() { throw Error('first waiter already gone'); } },
    { cancel(reason) { cancelled.push(reason); } },
  ]));
  seenMessageIds.add(key);
  assert.equal(registry.cleanupSession({ key, sessionId, preserveTransport: true }), 40);
  assert.deepEqual(cancelled, ['session_cleanup']);
  assert.equal(state.sessionTransportMap.has(key), true);
  assert.equal(registry.cleanupSession({ key, sessionId }), 1);
  assert.equal(registry.cleanupSession({ key, sessionId }), 0);
  assert.equal(seenMessageIds.has(key), true);
  for (const store of stores) assert.deepEqual([...store.keys()], ['other']);
});

test('sweeping bounds trims live stores and cooldowns in insertion order, leaving unrelated state alone', () => {
  const { state, cooldowns, registry } = fixture();
  const { boundedStoreSizes } = registry.getStats();
  assert.equal(boundedStoreSizes.length, 14);
  const limits = { seenMessageIds: 8000, pendingFactCheckPrevCooldown: 1000,
    pendingFactCheckByKey: 1000, pendingIdiomByKey: 1000 };
  for (const { name, maxEntries } of boundedStoreSizes) {
    assert.equal(maxEntries, limits[name] ?? 2000);
    const store = state[name] ?? cooldowns[name];
    for (let i = 0; i <= maxEntries; i++) {
      if (store instanceof Set) store.add(String(i));
      else store.set(String(i), i);
    }
  }
  state.sessionPromises.set('0', Promise.resolve());
  assert.equal(registry.sweepBoundedStores(), 14);
  for (const { name, size, maxEntries } of registry.getStats().boundedStoreSizes) {
    assert.equal(size, maxEntries);
    assert.equal((state[name] ?? cooldowns[name]).has('0'), false);
  }
  assert.equal(state.sessionPromises.has('0'), true);
  assert.equal(registry.sweepBoundedStores(), 0);
});
