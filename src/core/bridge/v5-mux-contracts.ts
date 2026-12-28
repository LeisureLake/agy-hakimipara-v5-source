import type { Entry } from '../slang-learner.js';
import type { Wake } from './social-v2-persistence.js';
import { finishReplyTurn } from '../reply-completion.js';
import { createTurnCollector } from '../turn-collector.js';
import { computeTurnReadOnlyLeaseMs } from '../v5/turn-access-policy.js';
import { executeHostLookupAsync } from '../v5/host-lookup.js';
import { rememberGeneratedCallTask } from '../generated-preview.js';
import { observeFactCheckToolCall } from '../fact-check.js';

export type Id = string | number;
export type Config = NonNullable<Parameters<typeof computeTurnReadOnlyLeaseMs>[0]> & {
  ownerQQ?: Id;
  security?: { interceptNotify?: boolean; interceptNotifyOwner?: boolean };
  questionTimeoutMs?: number;
  rootDir?: string;
  workspaceTitle?: string;
  wechat?: { selfName?: string };
  slang?: { onlineLookup?: boolean };
  social?: object;
  agy?: { contextGuard?: object | undefined };
  socialV2?: {
    smartChime?: { privateAutoVoiceProb?: number; groupAutoVoiceProb?: number };
    voice?: { tts?: { enabled?: boolean } };
    fastPath?: {
      inlineExternalLookup?: boolean;
      emptyPromiseGuard?: boolean;
      maxMuxSessionBacklog?: number;
    };
    wake?: { noActionLimit?: number; maxWakeConfigReminders?: number; preSleepWaitEnabled?: boolean };
  };
};
export type Outcome = Parameters<typeof finishReplyTurn>[0];
export type Task = NonNullable<Parameters<typeof rememberGeneratedCallTask>[1]>;
export type Lease = NonNullable<Task['lease']>;
export function captureTask(activeTask: Task['activeTask'] | null, lease: Task['lease'] | null): Task {
  return { ...(activeTask && { activeTask }), ...(lease && { lease }) };
}
export type Lookup = NonNullable<Parameters<typeof executeHostLookupAsync>[0]>;
export type Query = NonNullable<Lookup['lookupEnv']>;
export type WebLookup = NonNullable<Lookup['webLookupFn']>;
export type Slang = Partial<Entry> & { term?: string };
export type Row = {
  isSelf?: boolean;
  sender?: string;
  text?: string;
  plain?: string;
  ts?: number;
  seq?: number;
  messageId?: Id | null;
  userId?: Id | null;
  time?: number;
  forwardIds?: Id[];
};
export type State = Outcome['st'] & {
  _activeImageTask?: Task['activeTask'];
  bootstrapSent?: boolean;
  lastWakeReason?: string;
  wakeConfig: Wake & { noActionCount: number };
  recentMessages: Row[];
  unread: Row[];
};
export type Recall = {
  notice_type: string;
  _channel?: string;
  group_id?: Id;
  groupId?: Id;
  user_id?: Id;
  message_id?: Id;
};
export type Question = { id: Id; question?: string; options?: { label: string }[] };
export type Request = { clientId: Id; eventId: Id; sessionId: string };
export type Pending = Request & { rpcId?: Id | undefined; timer?: NodeJS.Timeout } & (
    { kind: 'approval'; toolName?: string | undefined } | { kind: 'question'; questions: Question[] }
  );
export type Control = Request &
  (
    | { type: 'approval/requested'; toolName?: string; reason?: string }
    | { type: 'question/requested'; questions: Question[] }
    | { type: 'stream/error'; error: unknown }
  );
export type Collector = ReturnType<typeof createTurnCollector>;
export type Detail = { message?: string; thinkingGuardTripped?: boolean; toolStallTripped?: boolean };
export type Ended = NonNullable<ReturnType<Collector['push']>> & {
  reason: Detail & { kind: string; error?: Detail };
};
export type Raw = Record<string, unknown>;
import type { TURN_CLOCK } from '../turn-performance.js';
export type Event = {
  time?: number;
  type: string;
  seq?: number;
  data: Raw & {
    turn: number;
    turnId?: string;
    priority?: string;
    guidedWake?: boolean;
    wakeTiming?: NonNullable<Outcome['wakeTiming']>;
    [TURN_CLOCK]?: Outcome['clock'];
    delta?: string;
    fullText?: string;
    step?: number;
    name?: string;
    callId?: Id;
    arguments?: Raw;
    input?: Raw;
    timings?: { totalTurnMs: number };
    backend?: string;
    message?: {
      source?: { callId?: Id };
      isError?: boolean;
      error?: unknown;
      content?: { type: string; isError?: boolean; error?: unknown; text?: unknown }[];
    };
  };
};
export type Frame = { sessionId: string; event: Event };
export type Envelope = {
  rpcId?: Id;
  payload: (Frame & { type: 'session/event' }) | Control | { type: 'session/snapshot'; sessionId: string; snapshot: unknown };
};
export type Waiter = {
  _accumText?: string;
  onDelta?: ((d: { delta: string; fullText: string; step: number }) => void) | null;
  timer?: NodeJS.Timeout;
  resolve(text: string): void;
  reject(err: Error): void;
};
export type Timing = {
  timing?: Outcome['wakeTiming'];
  receipt?: Outcome['receipt'] | null;
  replyReceipt?: NonNullable<ReturnType<typeof import('./reply-ticket.js').takeReplyTicket>>;
  priority?: string | undefined;
  guidedWake?: boolean;
  turn?: number;
  backend?: string;
  autoVoicePreRoll?: number | undefined;
  autoVoicePrewarmed?: boolean;
  _voiceStreamAccum?: string;
  autoVoiceReserved?: boolean;
  imageTask?: Task['activeTask'] | null;
  imageLease?: Task['lease'] | null;
  clock?: Outcome['clock'];
};
export type Access = {
  evaluate(input: { action: 'sendText' | 'sendVoice'; actorRole: 'autonomous'; groupId: string; sessionKey: string; commit: boolean }): {
    allowed: boolean;
  };
};
export type Api = {
  respond(input: {
    clientId: Id;
    eventId: Id;
    outcome: {
      kind: 'result';
      value: string | { answers: { id: Id; selected: string[]; custom?: string }[] };
    };
  }): Promise<unknown>;
  getSessionContextStats?(sessionId: string): {
    exists: boolean;
    convTurns: number;
    rotationCount: number;
    lastPromptTokens: number;
  };
  prepareStandbySession?(sessionId: string, opts: { reason: string }): void;
  events: { follow(sessionId: string): void; mux(options: object): AsyncIterable<Envelope> };
};
export type Shared = {
  getCfg(): Config;
  getApi(): Api;
  botPermissions?: Access | null;
  withTimeout(work: Promise<unknown>, ms: number, label: string): Promise<unknown>;
  learnerCollectors: Map<string, Collector>;
  learnerWaiters: Map<string, Waiter[]>;
  markReadCalledKeys: Set<string>;
  wakeConfigUpdatedKeys: Set<string>;
  wakeConfigMissCount: Map<string, number>;
  pendingWakeKeys: Set<string>;
  log(...args: unknown[]): void;
};
export type KeyAction = (key: string) => void;
export type Predicate = (key: string) => boolean;
export type Ports = Shared & {
  ownerContext?: null | {
    recordDeliveredText?(key: string, text: string[]): void;
    isTargetKey?: Predicate;
    getActiveScopeId(key: string): string;
    filterMessagesForScope(key: string, items: Row[], scope?: string): Row[];
  };
  APPROVE_WORDS: Iterable<string>;
  REJECT_WORDS: Iterable<string>;
  SILENT_MARKER: string;
  getCurrentMode(): string;
  getSocialV2(): { paused: boolean; conversations: Map<string, State> };
  getSlangEntries(): Slang[];
  reverse: Map<string, string>;
  pending: Map<string, Pending>;
  learnerSessions: Set<string>;
  biliRuntime?: { pendingRoamCovers?: Map<string, unknown> };
  replyInfoCache: Map<string, unknown>;
  messageMediaStore: Map<string, Map<string, unknown>>;
  seenForwardIds: Map<string, Set<string>>;
  activeTurnReadOnlyLeases: Map<string, Lease>;
  hostLookupUsedKeys: Set<string>;
  sqliteMemory: NonNullable<Lookup['sqliteMemory']> | null;
  convKey(kind: 'group' | 'private', id: string, channel: 'qq' | 'wechat'): string;
  canonicalV2Key(key: string): string | null;
  saveSocialV2State(opts: { key: string }): void;
  getSocialV2State(key: string): State;
  sendToQQ(key: string, text: string, options?: { ai: boolean }): Promise<unknown>;
  sendBurstToQQ(key: string, items: string[], options?: object): Promise<string[]>;
  planSocialTimeline(text: string, options?: object): { main: [string, ...string[]] };
  lastSendSucceeded: Predicate;
  isCurrentSession(key: string, id: string): boolean;
  v2SessionAllowed: Predicate;
  v2ToolEnabled?: Predicate | null;
  shouldBlockSilentReply: Predicate;
  shouldAuditKey: Predicate;
  hasKnownTokenFragment: Predicate;
  redactSensitiveText: ((text: string) => string) | null;
  readThroughSeqV2(state: State): number;
  acknowledgeMessagesV2(state: State, seq: number): number;
  ensureWakeableV2(state: State, opts: { key: string }): void;
  recordSentMessagesV2(key: string, text: string[]): void;
  armPendingWakeLease: KeyAction;
  disarmPendingWakeLease: KeyAction;
  deliverPrompt(
    key: string,
    text: string,
    opts?: {
      silent?: boolean;
      promptPreview?: string;
      beforeDispatch?(): boolean;
      lookupContinuation?: { priority: string; timing?: object | null | undefined } | undefined;
      isProviderContinuation?: boolean;
    },
  ): Promise<{ ok: boolean } | void>;
  buildWakeReminderPromptV2(key: string): string;
  defaultWakeConfigV2(key: string): State['wakeConfig'];
  replayPendingWakeReasonsV2: KeyAction;
  onOwnerProactiveTurnEndedV2(key: string, replied: boolean): void;
  isSilentMarker: Predicate;
  isSocialEnabled(): boolean;
  socialState(key: string): {
    phase: string;
    activeDeadlineAt: number;
    activeExitAt: number;
    lastActiveMessageAt: number;
    lastAiReplyAt: number;
  };
  isTimerWakeReason(reason?: string): boolean;
  reportTurnFailure(key: string, reason: 'error' | 'aborted', detail?: Detail, notify?: boolean): Promise<unknown>;
  cleanupOrphanLearnerSession?: ((frame: Frame) => void) | undefined;
  resetThinkingGuardWakeConfig: KeyAction;
  isInternalSummaryOutput: Predicate;
  interceptOwnerCooldowns: Map<string, number>;
  webLookupFn?: WebLookup | null;
  appendActivity(text: string): void;
};

export type Roam = { bvid?: string } | null;
export type Turn = {
  key: string;
  ended: Ended;
  sendToolSucceeded: boolean;
  fastEnvelopeHandled: boolean;
  hadExplicitMarkRead: boolean;
  hadExplicitWakeConfig: boolean;
};
export type Settlement = Turn & {
  prevTurnStartAt: number;
  fastSilentPreBlocked: boolean;
  turnNonSendTools: number;
  emptyPromiseRetriedKeys: Set<string>;
};
export type Legacy = Turn & { isFarewell: boolean; fastEnvelopeMatched: boolean; activeRoamTurn?: Roam };
export type ToolMaps = {
  pendingSendToolCalls: Map<string, Set<Id>>;
  toolCallNames: Map<string, Map<string, string>>;
  sendToolSucceededSessions: Set<string>;
};
export type ToolEvent = ToolMaps & {
  frame: Frame;
  key: string;
  ROOT: string;
  isSendToolName: Predicate;
  sanitizeToolArgs(input: unknown): unknown;
  appendToolLog(item: {
    type: 'call' | 'result';
    time: string;
    sessionId: string;
    key: string;
    tool: string;
    ok?: boolean;
    args?: unknown;
    error?: unknown;
  }): void;
  nonSendToolCounts: Map<string, number>;
  wakeTimings: Map<string, Timing>;
  pendingFactCheckByKey?: Map<string, NonNullable<Parameters<typeof observeFactCheckToolCall>[0]>> | null;
};
export type TurnMaps = ToolMaps & {
  v2TurnStartAt: Map<string, number>;
  collectors: Map<string, Collector>;
  turnLeaseNoted: Set<string>;
};
export type FastEvent = TurnMaps & {
  frame: Frame;
  key: string;
  fastEnv: { kind: 'silent'; pokeTarget?: Id; throughSeq: number | null } | ({ kind: 'lookup' } & Query) | { kind: 'reply' };
  stFast: State;
  nowFast: number;
  activeRoamTurn?: Roam;
  clock?: Outcome['clock'];
  priority?: string | undefined;
  wakeTiming?: Outcome['wakeTiming'];
  sendFastPokeV2?: ((key: string, target: Id) => Promise<{ ok: boolean }>) | null;
  isSleepingConfigV2(wake: Wake): boolean;
  preSleepWaitBlockedV2(st: State, key: string): boolean;
  requestedReadThroughSeqV2(st: State, opts: { throughSeq: number }, strict: boolean): number;
  cancelReplyCheckV2: KeyAction;
  scheduleReplyCheckV2: KeyAction;
};
export type Metrics = Omit<
  Outcome,
  'sendToolHit' | 'turnStart' | 'st' | 'loadMonitor' | 'frame' | 'streamSt' | 'wakeTiming' | 'receipt' | 'clock'
> & {
  streamSt?: Outcome['streamSt'] | null;
  wakeTiming?: Outcome['wakeTiming'];
  receipt?: Outcome['receipt'] | null;
  clock?: Outcome['clock'];
} & Pick<TurnMaps, 'v2TurnStartAt' | 'sendToolSucceededSessions'> & {
    frame: Frame;
    fastSilentPreBlocked: boolean;
    activeRoamTurn?: Roam;
    isAgyBackend: boolean;
    elasticRollover?:
      | undefined
      | {
          maybeSchedulePreWash(opts: {
            key: string;
            st: State;
            convTurns: number;
            maxTurnsPerConv: number;
            rotationCount: number;
            promptTokens: number;
            maxContextTokens: number;
            sanitize: (text: string) => string;
          }): boolean;
        };
  };
export type Clearable = { clear(): void };
export type Mark = (id: string, turn: Id, seq?: number) => void;
export type Refresh = (opts: { requireOnline: true }) => Promise<unknown>;
export type Live = {
  sessionId: string;
  key: string;
  turnId?: Id;
  text?: string;
  entries?: string[];
  streamed?: boolean;
};
export type Pump = Shared &
  TurnMaps & {
    DSH_CONTROL_TIMEOUT_MS: number;
    getState(): { sessions: Record<string, string> };
    getIsAgyBackend(): boolean;
    getSocial(): { silentTurns?: Clearable; exitingSessions?: Clearable };
    speakVoiceV2?: ((...args: never[]) => unknown) | null;
    autoVoiceRng(): number;
    wakeTimings: Map<string, Timing>;
    markTurnStarted: Mark;
    markTurnDelivered: Mark;
    refreshMode: Refresh;
    refreshPresetList: Refresh;
    reconcileSessionPolicies(): void;
    fastStreamStates: Clearable;
    activeTurnIds: Clearable;
    onStreamFinally?: (() => void) | undefined;
    clearAllPendingWakeLeases(): void;
    activeWaits: Clearable;
    sleep(ms: number): Promise<void>;
    getProcessMuxEnvelope(): (env: Envelope) => Promise<unknown>;
  };
export function errorMessage(value: unknown) {
  return value && typeof value === 'object' && 'message' in value ? value.message : undefined;
}

type OptionalMuxTools = Pick<Ports, 'v2ToolEnabled' | 'botPermissions' | 'webLookupFn'>;

export function resolveMuxPorts({
  v2ToolEnabled = null,
  botPermissions = null,
  webLookupFn = null,
}: OptionalMuxTools) {
  return { v2ToolEnabled, botPermissions, webLookupFn };
}
export type MuxPorts = Omit<Ports, keyof OptionalMuxTools> & ReturnType<typeof resolveMuxPorts>;
