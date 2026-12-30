import type { BillReceipt } from '../v5/bill-projection.js';
import type { createTokenLedger } from '../token-ledger.js';
import type { createTurnCollector } from '../turn-collector.js';
import type { resolvePriceTable } from '../model-prices.js';
export type Id = string | number;
type Ledger = ReturnType<typeof createTokenLedger>;
export type UsageEvent = NonNullable<NonNullable<Parameters<Ledger['ingestEvent']>[0]>['event']>;
type Collector = ReturnType<typeof createTurnCollector>;
type Frame = UsageEvent & Parameters<Collector['push']>[0];
export type Journal = Frame | { type: 'event'; event: Frame };
export type Selection = { model?: string; provider?: string };
type Projection = NonNullable<NonNullable<Parameters<Ledger['ingestBaseline']>[0]>['projection']> & {
  values?: { modelSelection?: { lastUsed?: Selection; pending?: Selection } };
};
export type Snapshot = { projections?: Projection; records?: Journal[] };
type Cache = { delete(key: string): unknown };
type Contacts = { groups: Set<string>; friends: Set<string> };
export type Config = {
  pricing?: Parameters<typeof resolvePriceTable>[0];
  agy: { model?: string; turnTimeoutMs?: number; effort?: string };
  dsh?: Selection;
  ownerQQ?: Id | null;
  adminQQs?: Id[];
  agentPreset?: string;
  socialV2?: { agentPreset?: string };
  wechat?: { ownerWechatId?: Id };
};
export type Delivery = {
  farewell?: boolean;
  silent?: boolean;
  media?: unknown[];
  wakeReason?: string | undefined;
  promptPreview?: string;
  eventId?: string;
  userText?: string;
  selfUserId?: string;
};
export type Queued = Delivery & { promptText: string; farewell: boolean; silent: boolean };
export type Health = {
  defaultModel?: string;
  backendMode?: string;
  backend?: string;
  clientLsConnected?: boolean;
  binaryExists?: boolean;
  clientLsAddress?: string;
  externalApi?: {
    openaiReady?: boolean;
    geminiReady?: boolean;
    fallbackReady?: boolean;
    openaiBaseUrl?: string;
  };
};
type ResponseOf<T> = {
  result: { ok: true; value: T } | { ok: false; error: { code: string; message: string } };
};
type Namespace = {
  ns: string;
  user?: Record<string, unknown>;
  value?: Record<string, unknown>;
  [key: string]: unknown;
};
type Api = {
  getLiveStatusAsync?(): Promise<Health>; getLiveStatus?(): Health;
  refreshClientLsStatus?(opts: { force: boolean }): Promise<unknown>;
  settings: { describe(opts: object): Promise<ResponseOf<{ namespaces: Namespace[] }>> };
  agentPresets: {
    list(opts: object): Promise<ResponseOf<{ presets: { id: string; isDefault?: boolean }[] }>>;
  };
  workspace: { archiveSession(opts: { sessionId: string }): Promise<unknown> };
  events: { forget?(id: string): void };
};
type Bill = {
  sessionKey: string;
  model: string;
  turns: number;
  inputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  outputTokens: number;
  reasoningTokens: number;
  estimatedCost: number;
  at: number;
};
export interface Services {
  STATE_DIR: string;
  TOKEN_USAGE_FILE: string;
  TURN_BUSY_LEASE_MS: number;
  RESTORED_TURN_GRACE_MS: number;
  DSH_CONTROL_TIMEOUT_MS: number;
  getCfg(): Config;
  getState(): { sessions: Record<string, string>; sessionPolicies: Record<string, unknown> };
  getApi(): Api;
  getIsAgyBackend(): boolean;
  reverse: Map<string, string>;
  learnerSessions: Set<string>;
  getSlangLearnerSessionId(): string | null;
  runtimeDb?: {
    queryDailyBill?(opts: { days: number }): { totals?: { turns: number } };
    recordTokenTurn(bill: Bill, deferBusy?: boolean, receipt?: BillReceipt): boolean | void;
    getRawDb?(): unknown;
  };
  collectors: Map<string, Collector>;
  v2TurnStartAt: Map<string, number>;
  turnLeaseNoted: Cache;
  toolCallNames: Cache;
  pendingWakeKeys: Cache;
  pendingWakeLeaseTimers: Map<string, NodeJS.Timeout>;
  getModelAppliedSessions(): Cache;
  sendToolSucceededSessions: Cache;
  pendingSendToolCalls: Cache;
  getLastSendFailed(): Cache;
  activeWaits: Cache;
  slangSubmitTimes: Cache;
  feedbackTimes: Cache;
  turnNoticeTimes: Cache;
  wakeConfigMissCount: Cache;
  wakeConfigUpdatedKeys: Cache;
  markReadCalledKeys: Cache;
  getPending(): Map<string, import('./mux-pending-and-notices.js').Pending>;
  slangWindows: ReadonlyMap<string, unknown>;
  getQqEntityIds(): Contacts;
  getWechatEntityIds(): Contacts;
  getSocial(): { silentTurns?: Cache; exitingSessions?: Cache };
  getSocialV2(): {
    conversations: Map<string, { agentToken: string; bootstrapSent: boolean; modelSeenSeqs: Set<number> }>;
  };
  getDshReady(): boolean;
  setDshReady(ready: boolean): void;
  getCurrentMode(): string;
  setCurrentMode(mode: string): void;
  setModeKnown(known: boolean): void;
  getClosedAgentPreset(): string;
  setClosedAgentPreset(preset: string): void;
  getDshPresetIds(): string[];
  setDshPresetIds(ids: string[]): void;
  getDshDefaultPreset(): string;
  setDshDefaultPreset(id: string): void;
  settingFromDshNamespace(ns: Namespace | undefined, field: string): unknown;
  normalizeModeInput(input: unknown): string | null;
  normalizeOwnerQQ(input: string): Id | null;
  isOwnerQqSessionKey(key: string): boolean;
  isOwnerChatSessionKey?(key: string): boolean;
  resolveOwnerWechatUid?(): string;
  allowed(kind: string, id: Id, cfg: Config, platform: string): boolean;
  readJsonSafe(file: string, def: null): { mode?: string; closedAgentPreset?: string } | null;
  withTimeout(job: Promise<unknown>, timeout: number, desc: string): Promise<unknown>;
  forgetDeliveryCursor(id: string): void;
  cancelPendingEntry(entry: import('./mux-pending-and-notices.js').Pending): Promise<unknown>;
  clearSocialV2Timers(key: string): void;
  cancelSocialTimers(key: string): void;
  rememberAgentToken(key: string, token: string): void;
  saveState(): void;
  saveSocialV2State(): void;
  sendToQQ(key: string, text: string): Promise<unknown>;
  deliverPrompt(key: string, text: string, opts: Delivery): Promise<{ ok: boolean; error?: string }>;
  setupSleepTimerV2(key: string): void;
  syncProactiveTimersV2(): void;
  triggerOwnerStartupProactiveCheckV2(reason: string): void;
  maybeQueueSlangExtraction(key: string): void;
  cleanupSocialForModeChange(): void;
  clearAllSocialV2Timers(): void;
  drainAllPromptQueues(reason: string): void;
  replayDeferredDeliveries(): Promise<unknown>;
  onForgetConversation?(key: string): void;
  stopSessionWorkFn(id: string): Promise<unknown>;
  log(text: string, detail?: unknown): void;
}
export type LifecycleInputs = {
  lifecycleHost: Pick<Services,
    | 'STATE_DIR' | 'TOKEN_USAGE_FILE' | 'TURN_BUSY_LEASE_MS' | 'RESTORED_TURN_GRACE_MS' | 'DSH_CONTROL_TIMEOUT_MS'
    | 'getCfg' | 'getState' | 'getApi' | 'getIsAgyBackend' | 'reverse' | 'learnerSessions'
    | 'getSlangLearnerSessionId' | 'runtimeDb'
  >;
  turnActivity: Pick<Services,
    | 'collectors' | 'v2TurnStartAt' | 'turnLeaseNoted' | 'toolCallNames' | 'pendingWakeKeys'
    | 'pendingWakeLeaseTimers' | 'getModelAppliedSessions' | 'sendToolSucceededSessions' | 'pendingSendToolCalls'
    | 'getLastSendFailed' | 'activeWaits'
  >;
  interactionState: Pick<Services,
    | 'slangSubmitTimes' | 'feedbackTimes' | 'turnNoticeTimes' | 'wakeConfigMissCount' | 'wakeConfigUpdatedKeys'
    | 'markReadCalledKeys' | 'getPending' | 'slangWindows' | 'getQqEntityIds' | 'getWechatEntityIds' | 'getSocial'
    | 'getSocialV2'
  >;
  modeSettings: Pick<Services,
    | 'getDshReady' | 'setDshReady' | 'getCurrentMode' | 'setCurrentMode' | 'setModeKnown' | 'getClosedAgentPreset'
    | 'setClosedAgentPreset' | 'getDshPresetIds' | 'setDshPresetIds' | 'getDshDefaultPreset'
    | 'setDshDefaultPreset' | 'settingFromDshNamespace' | 'normalizeModeInput'
  >;
  ownerPolicy: Pick<Services,
    | 'normalizeOwnerQQ' | 'isOwnerQqSessionKey' | 'isOwnerChatSessionKey' | 'resolveOwnerWechatUid' | 'allowed'
  >;
  sessionStorage: Pick<Services,
    | 'readJsonSafe' | 'withTimeout' | 'forgetDeliveryCursor' | 'cancelPendingEntry' | 'clearSocialV2Timers'
    | 'cancelSocialTimers' | 'rememberAgentToken' | 'saveState' | 'saveSocialV2State'
  >;
  dispatchLifecycle: Pick<Services,
    | 'sendToQQ' | 'deliverPrompt' | 'setupSleepTimerV2' | 'syncProactiveTimersV2'
    | 'triggerOwnerStartupProactiveCheckV2' | 'maybeQueueSlangExtraction' | 'cleanupSocialForModeChange'
    | 'clearAllSocialV2Timers' | 'drainAllPromptQueues' | 'replayDeferredDeliveries' | 'onForgetConversation'
    | 'stopSessionWorkFn' | 'log'
  >;
};

function captureStateServices(services: Pick<LifecycleInputs, 'lifecycleHost' | 'turnActivity' | 'interactionState'>) {
  const {
    STATE_DIR,
    TOKEN_USAGE_FILE,
    TURN_BUSY_LEASE_MS,
    RESTORED_TURN_GRACE_MS,
    DSH_CONTROL_TIMEOUT_MS,
    getCfg,
    getState,
    getApi,
    getIsAgyBackend,
    reverse,
    learnerSessions,
    getSlangLearnerSessionId,
    runtimeDb,
  } = services.lifecycleHost;
  const {
    collectors,
    v2TurnStartAt,
    turnLeaseNoted,
    toolCallNames,
    pendingWakeKeys,
    pendingWakeLeaseTimers,
    getModelAppliedSessions,
    sendToolSucceededSessions,
    pendingSendToolCalls,
    getLastSendFailed,
    activeWaits,
  } = services.turnActivity;
  const {
    slangSubmitTimes,
    feedbackTimes,
    turnNoticeTimes,
    wakeConfigMissCount,
    wakeConfigUpdatedKeys,
    markReadCalledKeys,
    getPending,
    slangWindows,
    getQqEntityIds,
    getWechatEntityIds,
    getSocial,
    getSocialV2,
  } = services.interactionState;
  return {
    STATE_DIR,
    TOKEN_USAGE_FILE,
    TURN_BUSY_LEASE_MS,
    RESTORED_TURN_GRACE_MS,
    DSH_CONTROL_TIMEOUT_MS,
    getCfg,
    getState,
    getApi,
    getIsAgyBackend,
    reverse,
    learnerSessions,
    getSlangLearnerSessionId,
    runtimeDb,
    collectors,
    v2TurnStartAt,
    turnLeaseNoted,
    toolCallNames,
    pendingWakeKeys,
    pendingWakeLeaseTimers,
    getModelAppliedSessions,
    sendToolSucceededSessions,
    pendingSendToolCalls,
    getLastSendFailed,
    activeWaits,
    slangSubmitTimes,
    feedbackTimes,
    turnNoticeTimes,
    wakeConfigMissCount,
    wakeConfigUpdatedKeys,
    markReadCalledKeys,
    getPending,
    slangWindows,
    getQqEntityIds,
    getWechatEntityIds,
    getSocial,
    getSocialV2,
  };
}
function captureModeServices(services: Pick<LifecycleInputs, 'modeSettings' | 'ownerPolicy' | 'sessionStorage' | 'dispatchLifecycle'>) {
  const {
    getDshReady,
    setDshReady,
    getCurrentMode,
    setCurrentMode,
    setModeKnown,
    getClosedAgentPreset,
    setClosedAgentPreset,
    getDshPresetIds,
    setDshPresetIds,
    getDshDefaultPreset,
    setDshDefaultPreset,
    settingFromDshNamespace,
    normalizeModeInput,
  } = services.modeSettings;
  const {
    normalizeOwnerQQ,
    isOwnerQqSessionKey,
    isOwnerChatSessionKey = isOwnerQqSessionKey,
    resolveOwnerWechatUid = () => '',
    allowed,
  } = services.ownerPolicy;
  const {
    readJsonSafe,
    withTimeout,
    forgetDeliveryCursor,
    cancelPendingEntry,
    clearSocialV2Timers,
    cancelSocialTimers,
    rememberAgentToken,
    saveState,
    saveSocialV2State,
  } = services.sessionStorage;
  const {
    sendToQQ,
    deliverPrompt,
    setupSleepTimerV2,
    syncProactiveTimersV2,
    triggerOwnerStartupProactiveCheckV2,
    maybeQueueSlangExtraction,
    cleanupSocialForModeChange,
    clearAllSocialV2Timers,
    drainAllPromptQueues,
    replayDeferredDeliveries,
    onForgetConversation,
    stopSessionWorkFn,
    log,
  } = services.dispatchLifecycle;
  return {
    getDshReady,
    setDshReady,
    getCurrentMode,
    setCurrentMode,
    setModeKnown,
    getClosedAgentPreset,
    setClosedAgentPreset,
    getDshPresetIds,
    setDshPresetIds,
    getDshDefaultPreset,
    setDshDefaultPreset,
    settingFromDshNamespace,
    normalizeModeInput,
    normalizeOwnerQQ,
    isOwnerQqSessionKey,
    isOwnerChatSessionKey,
    resolveOwnerWechatUid,
    allowed,
    readJsonSafe,
    withTimeout,
    forgetDeliveryCursor,
    cancelPendingEntry,
    clearSocialV2Timers,
    cancelSocialTimers,
    rememberAgentToken,
    saveState,
    saveSocialV2State,
    sendToQQ,
    deliverPrompt,
    setupSleepTimerV2,
    syncProactiveTimersV2,
    triggerOwnerStartupProactiveCheckV2,
    maybeQueueSlangExtraction,
    cleanupSocialForModeChange,
    clearAllSocialV2Timers,
    drainAllPromptQueues,
    replayDeferredDeliveries,
    onForgetConversation,
    stopSessionWorkFn,
    log,
  };
}
export function setupLifecycle(options: LifecycleInputs) {
  return { ...captureStateServices(options), ...captureModeServices(options) };
}
