import type { validateRouteSessionTarget } from '../platform-key.js';
import type { AgyApiClient } from '../agy-client.js';
import type { Request, Fields } from './http.js';
import type { Send } from './http.js';

export type RouteFailure = { code?: string; message?: string; statusCode?: number; audit?: unknown };

type Catalog = {
  groups?: Array<{
    id: string;
    name?: string;
    models?: Array<{
      id: string;
      name?: string;
      reasoning?: {
        defaultEffort?: string;
        efforts?: Array<{ id: string; name?: string; description?: string; label?: string }>;
      };
    }>;
  }>;
};

type Override = { model: string; effort: string };

export type Overrides = Record<string, Override>;

type Config = {
  socialV2?: { fastPath?: { enabled?: boolean; scopedReadOnlyMcp?: boolean | 'auto'; denyWritesWithoutLease?: boolean } };
  agy?: {
    backendMode?: string;
    model?: string;
    effort?: string;
    externalApi?: object;
    contextGuard?: object;
    privateCompact?: object;
    sessionModelOverrides?: Overrides;
  };
  dsh?: { provider?: string; model?: string; reasoningEffort?: string };
  backend?: string;
  ownerQQ?: string | number;
  allow?: { groups?: unknown[]; private?: unknown[] };
};

export type Contacts = {
  friendMap: Map<string, unknown>;
  groupMap: Map<string, unknown>;
  groups?: unknown[];
};

type Api = Omit<AgyApiClient, 'stopSessionWork'> & {
  stopSessionWork(
    id: string,
  ): Promise<
    boolean | { result?: { ok: boolean; value?: { stopped: boolean } }; stopped?: boolean; removed?: number }
  >;
};

type Deletable = { delete(key: string): unknown };

type Pending = Fields & { timer?: NodeJS.Timeout };

type CleanupStores = Partial<
  Record<
    | 'modelAppliedSessions'
    | 'pendingWakeKeys'
    | 'queued'
    | 'queuedHintAt'
    | 'sessionPromises'
    | 'messageMediaStore'
    | 'slangWindows'
    | 'slangExtractionCooldowns'
    | 'slangSubmitTimes'
    | 'selfRefShownSessions'
    | 'hostLookupUsedKeys'
    | 'factCheckAutoCooldown'
    | 'pendingFactCheckPrevCooldown'
    | 'pendingFactCheckByKey'
    | 'feedbackTimes'
    | 'wakeConfigUpdatedKeys'
    | 'markReadCalledKeys'
    | 'wakeConfigMissCount'
    | 'seenForwardIds'
    | 'reverse'
    | 'sendToolSucceededSessions'
    | 'pendingSendToolCalls'
    | 'v2TurnStartAt'
    | 'turnLeaseNoted'
    | 'toolCallNames',
    Deletable
  >
>;

type Resolver = NonNullable<Parameters<typeof validateRouteSessionTarget>[2]>;

export interface Context extends CleanupStores, Resolver {
  activeTurnReadOnlyLeases?: Deletable & { get?(key: string): { expiresAt: number; enforceTextReadOnly?: boolean } | undefined };
  ROOT: string;
  DSH_CONTROL_TIMEOUT_MS: number;
  api: Api;
  cfg: Config;
  state: { sessions: Record<string, string>; sessionPolicies?: Fields };
  currentMode: string;
  isAgyBackend: boolean;
  dshReady: boolean;
  canonicalV2Key?(k: string): string;
  memContactsCache: Contacts;
  seedContactsCacheFromDisk(): void;
  getMemContactsCached(): Promise<Contacts>;
  ensureMissingGroupNames(ids: string[]): Promise<unknown>;
  resolveSessionDisplayMeta(k: string, c: Contacts, ref: object): { displayName?: string };
  readConfigObject(p: string): Config;
  atomicWriteJson(p: string, o: Config): void;
  log(s: string, ...d: unknown[]): void;
  appendActivity(s: string): void;
  withTimeout<T>(p: Promise<T>, ms: number, label: string): Promise<T>;
  unwrap(raw: unknown, label: string): Catalog;
  pendingCarryoverReasons: Map<string, string>;
  pending: Map<string, Pending>;
  agyEffortOptions(): string[];
  fetchModelCatalog(): Promise<unknown>;
  normalizeReasoningEffort(s: unknown): string;
  modelSelectionEpoch: number;
  collectors: Deletable & { size: number };
  buildLiveSessionDisplayPayload(
    status: object,
    history: unknown[],
    contacts: Contacts,
  ): { status: object; sessionNames: object };
  fetchImpl?: typeof fetch;
  extensionManager?: { interruptReplyDelivery?(): void };
  dispatchBiliWakePrompt(k: string, s: string, opts: Fields): Promise<unknown>;
  modeAllowed(k: string, kind: string, id: number, c: Config, mode: string, p: string): boolean;
  allowed(kind: string, id: number, c: Config, p: string): boolean;
  ownerContext?: { isTargetKey?(k: string): boolean; resetSession?(k: string): void };
  resolveSessionRole?(k: string): string;
  readRoleState(): { role?: string };
  roleForWake(k: string): { text: string; full: boolean };
  selfIdentityTextV2(k: string): string;
  getSocialV2State(k: string): { agentToken: string };
  buildV2TargetTokenHeader(k: string, token: string, opts?: { readOnlyFastTurn?: boolean }): string;
  isCliProcessIdentityBound?(): boolean;
  deliverPrompt(k: string, p: string, o: Fields): Promise<{ queued?: boolean; ok: boolean; error?: string }>;
  disarmPendingWakeLease?(k: string): void;
  resetSendChain?(k: string): void;
  ensureSession(k: string): Promise<string>;
  socialV2?: { conversations?: Map<string, unknown> };
  social: {
    silentTurns: Map<string, Array<{ id: string; ts: number }>>;
    recentMessages?: Deletable;
    pendingSummaries?: Deletable;
    states?: Deletable;
    silentContext?: Deletable;
    exitingSessions?: Deletable;
  };
  __isDomainContextFacade?: boolean;
  setSessionEpoch?(v: number): void;
  getSessionEpoch?(): number;
  sessionEpoch: number;
  cancelPendingEntry?(entry: Pending): Promise<unknown>;
  drainPromptQueue?(k: string, msg: string): void;
  cancelSocialTimers?(k: string): void;
  clearSocialV2Timers?(k: string): void;
  forgetAgentToken?(k: string): void;
  sessionRegistry?: { cleanupSession?(o: Fields): void; sweepBoundedStores?(): void };
  forgetDeliveryCursor?(k: string): void;
  saveSocialV2State?(): void;
  saveState?(): void;
}

export interface SessionsAndLiveRoutesInputs {
  req: Request;
  sendJson: Send;
  isAgyBackend: boolean;
  api: Context['api'];
  cfg: Context['cfg'];
  readBody: (options?: { maxBytes: number }) => Promise<Fields>;
  ROOT: Context['ROOT'];
  readConfigObject: Context['readConfigObject'];
  atomicWriteJson: Context['atomicWriteJson'];
  log: Context['log'];
  state: Context['state'];
  appendActivity: Context['appendActivity'];
  ctx: Context;
  collectOverriddenSessionIds: () => Set<string>;
  liveTranslateCache: Map<string, { text: string; provider: string }>;
  withTimeout: Context['withTimeout'];
  DSH_CONTROL_TIMEOUT_MS: Context['DSH_CONTROL_TIMEOUT_MS'];
}
