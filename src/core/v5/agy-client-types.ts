import type { ChildProcess, spawn as nodeSpawn, execFile as nodeExecFile } from 'node:child_process';
import type { performanceOptions } from '../turn-performance.js';
import type { normalizeContextGuardConfig } from '../agy/prompt-budget-and-preview.js';
import type {
  ExternalConversationStore,
  maskExternalApiConfig,
  normalizeExternalApiConfig,
} from '../external-chat-backend.js';
import type { archiveClientConversationQuietly } from '../client-ls-runner.js';
import type { createAsyncAtomicJsonWriter } from './atomic-json-writer.js';
import type { AgJob, AgSession, TurnHost } from '../agy/client-ls-and-external-turns.js';
import type { WarmEntry } from '../agy/cli-turn-executor.js';

import type { scheduleSessionRotatedArchivePrune } from '../client-ls-maintenance.js';
export type Fields = Record<string, unknown>;
export type Job = AgJob;
export type Session = AgSession & {
  _pendingRotateReason?: string;
  lastPrivateCompactAt?: number;
  workspaceId: string;
  cwd: string;
  agentPreset: string;
  queue: Job[];
  running: boolean;
  eventSeq: number;
  createdAt: number;
  rotatedArchiveIds?: string[];
  privateCompactCount?: number;
  privateCompactFailedAt?: number;
};
export type Resolver = (id: string) => string;
export type Options = {
  backendMode?: string;
  performance?: Fields;
  recordPerformance?: (clock: object, status: string) => void;
  binaryPath?: string;
  dataDir?: string;
  botAgyHome?: string;
  workspaceDir?: string;
  stateFile?: string;
  defaultModel?: string;
  defaultEffort?: string;
  turnTimeoutMs?: number;
  maxThinkingMs?: number;
  maxThinkingChars?: number;
  firstOutputStallTimeoutMs?: number;
  toolStallTimeoutMs?: number;
  toolStallSlowTimeoutMs?: number;
  contextGuard?: unknown;
  externalApi?: unknown;
  maxConcurrentTurns?: number;
  warmPoolEnabled?: boolean;
  maxWarmProcesses?: number;
  warmPool?: { followConcurrency?: boolean; disableStandbyAtOrBelow?: number } | null;
  warmIdleTtlMs?: number;
  rateLimitCooldownMs?: number;
  fatalAuthCooldownMs?: number;
  log?: (...args: unknown[]) => void;
  resolveKey?: Resolver;
  resolveSessionToken?: Resolver;
  resolveMcpProfile?: Resolver;
  onInlineHostLookup?: TurnHost['_onInlineHostLookup'];
  sqliteMemory?: TurnHost['sqliteMemory'];
  spawnImpl?: typeof nodeSpawn;
  execFileImpl?: typeof nodeExecFile;
  fetchImpl?: typeof fetch;
  homeDir?: string;
  maxLiveHistory?: number;
  modelsCacheTtlMs?: number;
};
export type Warm = WarmEntry & { sessionId: string; configSig: string };
export type WarmSpec = { turnModel: string; turnEffort: string; usedConversationId: string | null };
export type Workspace = { workspaceId: string; path: string; title: string };
export type Standby = {
  idleTimer?: NodeJS.Timeout;
  cascadeId: string;
  createdAt: number;
  requestedModel?: string;
  cascadeConfig?: object | null;
  model?: string;
  ok?: boolean;
  reason?: string;
};
export type Model = { id: string; name?: string; group?: string };
export type Models = { source: string; models: Model[]; probed?: boolean };
export type Waiter = {
  yielded?: boolean;
  settled: boolean;
  isBackground: boolean;
  priority: string;
  cost: string;
  queuedAt: number;
  orderAt: number;
  grant(): void;
  cancel(): void;
};
export type Quota = {
  ok: boolean;
  remainingFraction: number | null;
  remainingPercent: number | null;
  source: string;
  resetTime: string;
  model: string;
  family: string;
  checkedAt: number;
};
export type LiveEvent = Fields & { seq: number; ts: number; sessionId: string; key: string };
export type Consumer = { push(envelope: Fields): void; end(): void };
export type Open = (() => void) | undefined;
export type Pruner = NonNullable<Parameters<typeof scheduleSessionRotatedArchivePrune>[0]['pruneFn']>;

export type WarmTicket = { pending: boolean; until: number; promise?: Promise<{ ok: boolean; mcpReady?: boolean }> };

type ClientLsStatus = { connected: boolean; address: string; lsVersion: string; checkedAt: number };
type CircuitStatus = { open: boolean; remainingMs: number; kind: string; reason: string };
type WarmSignature = { boundKey: string; boundToken: string; mcpProfile: string; configSig: string };
type CloseOptions = { forceKill?: boolean | undefined };
type RotationResult =
  | {
      rotated: boolean;
      reason: string;
      queued?: never;
      oldConversationId?: never;
      prevTokens?: never;
      prevTurns?: never;
      rotationCount?: never;
      standbyPromoted?: never;
    }
  | {
      rotated: boolean;
      queued: boolean;
      reason: string;
      oldConversationId?: never;
      prevTokens?: never;
      prevTurns?: never;
      rotationCount?: never;
      standbyPromoted?: never;
    }
  | {
      rotated: boolean;
      oldConversationId: string | null;
      prevTokens: number;
      prevTurns: number;
      rotationCount: number;
      reason: string;
      standbyPromoted: boolean;
      queued?: never;
    };
type StandbyResult =
  | {
      prepared: boolean;
      reason: string;
      reused?: never;
      mode?: never;
      cascadeId?: never;
      standbyPromise?: never;
    }
  | {
      prepared: boolean;
      reused: boolean;
      mode: string;
      reason: string;
      cascadeId?: never;
      standbyPromise?: never;
    }
  | {
      prepared: boolean;
      reused: boolean;
      mode: string;
      cascadeId: string;
      reason: string;
      standbyPromise?: never;
    }
  | {
      prepared: boolean;
      reused: boolean;
      mode: string;
      standbyPromise: Promise<unknown>;
      reason: string;
      cascadeId?: never;
    };

// Shared contract for client operations. Operations do not import the concrete client.
export interface AgyClientHost {
  _quotaSnapshot: Quota;
  _quotaSnapshotsByFamily: Map<string, Quota>;
  _quotaProbePromisesByFamily: Map<string, Promise<Quota>>;
  _quotaThresholdActiveByFamily: Map<string, boolean>;
  _quotaProbePromise: Promise<Quota> | null;
  _standbyClientLsCascades: Map<string, Standby>;
  _standbyClientLsInFlight: Map<string, Promise<unknown>>;
  _globalSlotWaiters: Waiter[];
  _sessions: Map<string, Session>;
  _modelsCache: Model[] | null;
  _modelsInFlight: Promise<Models> | null;
  _warmPool: Map<string, Warm>;
  _standbyWarmPool: Map<string, Warm>;
  _liveListeners: Set<(event: LiveEvent) => void>;
  _liveHistory: LiveEvent[];
  _muxConsumers: Set<Consumer>;
  _desiredFollows: Set<string>;
  _pruneRotatedArchive?: Pruner;
  _archiveRotatedConversation?: typeof archiveClientConversationQuietly;
  _lsEnvWarm: WarmTicket | null;
  _slotReviewTimer: NodeJS.Timeout;
  _quotaFallbackUntil: number;
  _modelsProbed: boolean;
  _reserveUntil: number;
  _burstPausedUntil: number;
  perf: ReturnType<typeof performanceOptions>;
  recordPerformance: Options['recordPerformance'];
  contextGuard: ReturnType<typeof normalizeContextGuardConfig>;
  externalApi: ReturnType<typeof normalizeExternalApiConfig>;
  _externalConvStore: ExternalConversationStore;
  _onInlineHostLookup: TurnHost['_onInlineHostLookup'];
  sqliteMemory: TurnHost['sqliteMemory'];
  log: (...args: unknown[]) => void;
  resolveKey: Resolver;
  _spawn: typeof nodeSpawn;
  _execFile: typeof nodeExecFile;
  _fetch: typeof fetch;
  _asyncStateWriter: ReturnType<typeof createAsyncAtomicJsonWriter> | null;
  _clientLsStatus: ClientLsStatus;
  backendMode: string;
  stateFile: string;
  dataDir: string;
  botAgyHome: string;
  binaryPath: string;
  workspaceDir: string;
  defaultModel: string;
  defaultEffort: string;
  _homeDir: string;
  _circuitReason: string;
  _circuitKind: string;
  _modelsSource: string;
  maxWarmProcesses: number;
  disableStandbyAtOrBelow: number;
  warmIdleTtlMs: number;
  maxConcurrentTurns: number;
  rateLimitCooldownMs: number;
  fatalAuthCooldownMs: number;
  _globalRunningSlots: number;
  _backgroundRunningSlots: number;
  _circuitUntil: number;
  _maxLiveHistory: number;
  _modelsCacheTtlMs: number;
  _rpcSeq: number;
  _liveSeq: number;
  _modelsFetchedAt: number;
  _hasCustomExecFile: boolean;
  _hasCustomSpawn: boolean;
  warmPoolEnabled: boolean;
  _stateFileSeeded: boolean;

  // Session and process lifecycle
  _effectiveMaxWarmProcesses: () => number;
  _ok: <T>(value: T) => { rpcId: string; result: { ok: boolean; value: T } };
  _binaryExists: () => boolean;
  _resolveSessionKey: (sessionId: string) => string;
  _buildStateSnapshot: () => { version: number; updatedAt: number; sessions: Record<string, Fields> };
  _saveState: (options?: { sync?: boolean | undefined }) => void;
  flushStateSync: () => boolean;
  _scheduleRotatedArchivePrune: (session: Session) => Promise<void>;
  prewarmExternalConnection: () => boolean;
  rotateSessionConversation: (sessionId: string, reason?: string) => RotationResult;
  willRotateOnNextTurn: (sessionId: string, nowMs?: number) => { willRotate: boolean; reason: string };
  _killProcess: (
    child: (ChildProcess & { _hakimiSigtermSent?: boolean }) | null | undefined,
    options?: { force?: boolean | undefined },
  ) => void;

  // Provider routing and quota
  getExternalApiConfig: (options?: {
    maskSecret?: boolean | undefined;
  }) => ReturnType<typeof maskExternalApiConfig> | ReturnType<typeof normalizeExternalApiConfig>;
  getFallbackExternalBackend: () => string;
  getQuotaThresholdPercent: () => number;
  _getQuotaSnapshotForModel: (model?: string) => Quota;
  _storeQuotaSnapshot: (family: string, snap: Quota) => Quota;
  _isQuotaThresholdTriggered: (snapshot?: Partial<Quota> | null, model?: string) => boolean;
  refreshQuotaFallbackState: (options?: {
    force?: boolean | undefined;
    model?: string | undefined;
  }) => Promise<Quota>;
  refreshClientLsStatus: (options?: { force?: boolean | undefined }) => Promise<ClientLsStatus>;
  _canBypassCircuitViaExternal: (cbStatus?: CircuitStatus) => boolean;

  // Concurrency, circuit breaker and warm processes
  _reviewBackendSlots: () => void;
  getCircuitStatus: (nowMs?: number) => CircuitStatus;
  resetCircuitBreaker: () => void;
  _adaptiveSlotsEnabled: () => boolean;
  _scheduleSlotReview: () => void;
  _maxBackgroundSlots: () => number;
  _effectiveTotalSlotCap: (isBackground?: boolean) => number;
  _canGrantSlot: (isBackground?: boolean) => boolean;
  _pickNextEligibleWaiter: () => Waiter | null | undefined;
  _acquireGlobalSlot: (
    onCancelHook: (cancel: () => void) => void,
    options?: {
      isBackground?: boolean | undefined;
      priority?: string | undefined;
      cost?: string | undefined;
    },
  ) => Promise<unknown>;
  _releaseGlobalSlot: (options?: { isBackground?: boolean | undefined }) => void;
  _drainEligibleSlotWaiters: () => void;
  _disposeWarmEntry: (entry: Warm, options?: CloseOptions) => void;
  _closeWarmProcess: (sessionId: string, options?: CloseOptions) => void;
  _takeLsStandby: (sid: string) => Standby | undefined;
  _storeLsStandby: (sid: string, created: Standby) => void;
  _closeLsStandby: (sid: string) => void;
  _closeStandbyWarmProcess: (sessionId: string, options?: CloseOptions) => void;
  _touchWarmIdleTimer: (sessionId: string, entry: Warm) => void;
  _touchStandbyIdleTimer: (sessionId: string, entry: Warm) => void;
  _buildWarmConfigSig: (sessionId: string, spec: Pick<WarmSpec, 'turnModel' | 'turnEffort'>) => WarmSignature;
  _spawnWarmEntry: (sessionId: string, options: WarmSpec & WarmSignature) => Warm;
  _prewarmLsEnvironment: () => Promise<{ ok: boolean; mcpReady?: boolean }> | undefined;
  prepareStandbySession: (
    sessionId: string,
    options?: { reason?: string | undefined; allowFreshSession?: boolean | undefined },
  ) => StandbyResult;

  // Turn scheduling and live events
  _emitLive: (fields: Fields) => { sessionId: string; key: string; seq: number; ts: number };
  events: { follow: (sessionId: string) => void; forget: (sessionId: string) => void };
  _muxGenerator: (signal?: AbortSignal, onOpen?: Open) => AsyncGenerator<Fields | undefined, void, unknown>;
  _emitSessionEvent: (
    sessionId: string,
    type: string,
    data: Fields,
  ) => {
    rpcId: string;
    payload: {
      type: string;
      sessionId: string;
      event: { seq: number; time: number; type: string; data: Fields };
    };
  };
  _drainSessionQueue: (sessionId: string) => void;
  _runTurn: (session: AgSession, job: Job, isRetryWithoutConversation?: boolean) => Promise<void>;
  _runTurnWithSlot: (session: AgSession, job: Job, isRetryWithoutConversation?: boolean) => Promise<void>;
}
