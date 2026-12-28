import type { GatewayConfig } from '../whale/send-permission-and-status.js';
import type { Conversation, WhaleInput, ContactOptions } from '../whale/parity-helpers.js';
import type { History, AdminDeps, DietState, Vision } from '../whale/extension-and-admin-dispatch.js';
import type http from 'node:http';
import type { normalizeRepeatChainConfig } from '../group-enhancements.js';
import type { executeHostLookupAsync } from '../v2-hybrid-speedup.js';
import type { createWhaleOutboxAndTransport } from '../whale/outbox-and-transport.js';
import type { dispatchWhaleExtensionInbound } from '../whale/extension-and-admin-dispatch.js';
export type Req = http.IncomingMessage;
export type Res = http.ServerResponse;
export type Fields = Record<string, unknown>;
export type Body = WhaleInput & { self_names?: string[] };
export type Shell = NonNullable<ReturnType<AdminDeps['getApi']>> & {
  sessions: {
    create(params: { sessionId: string; agentPreset: string }): Promise<unknown>;
    prompt(params: {
      sessionId: string;
      mode: 'queue';
      content: { type: 'text'; text: string }[];
      promptPreview?: string;
    }): Promise<{ result?: { ok?: boolean; error?: { message: string } } }>;
  };
  events: { follow?: (session: string) => void };
  checkAndRotateIfNeeded?: (key: string) => { rotated: boolean };
  getSessionContextStats?: (key: string) => { conversationId?: string };
  prewarmSessionForUpcomingTurn?: (id: string, options: { reason: string }) => unknown;
};
export type Lookup = NonNullable<Parameters<typeof executeHostLookupAsync>[0]>;
export type Memory = ReturnType<typeof import('../memory-sqlite.js').createSqliteMemoryEngine>;
export type Config = GatewayConfig & {
  workspaceTitle?: string;
  consolePort?: number;
  wechat?: { selfName?: string; whaleWebhook?: unknown };
  role?: { injectEveryNWakes?: number };
  slang?: { learnerPreset?: string; onlineLookup?: boolean };
  agy?: { backendMode?: string; mode?: string };
  semanticAux?: { enabled?: boolean; llmSilenceJudgeEnabled?: boolean };
  socialV2?: {
    context?: { recentLimit?: number };
    memoryV2?: {
      enabled?: boolean;
      linkedGroups?: ReturnType<typeof import('../memory/linked-groups.js').normalizeLinkedGroupsConfigList>;
    };
    tabletop?: { enabled?: boolean; aiHost?: boolean };
    trpg?: { enabled?: boolean };
    wake?: { triggers?: { keywords?: string[] } };
    fastPath?: { promptDiet?: boolean };
    repeatChain?: Parameters<typeof normalizeRepeatChainConfig>[0];
    silenceJudge?: { judgeDriver?: string };
  };
};
export type Wait = (
  id: string,
  timeout: number,
  opts?: { onDelta: (o: { fullText: string }) => void },
) => Promise<string> & { cancel?: (reason: string) => void };
export type Item = History & {
  messageId?: string;
  quotedMessageId?: string;
  media?: Fields[];
  forwardIds?: string[];
  articleMarkdown?: string;
};
export type Outbox = Parameters<typeof createWhaleOutboxAndTransport>[0];
export type Tools = {
  readBody(opts?: { maxBytes: number }): Promise<Body>;
  sendJson(body: Fields, status?: number, opts?: { safeError: boolean }): void;
  isLoopback?: boolean;
};
export interface WhaleAdapterOptions
  extends
    Partial<Omit<AdminDeps, 'getSocialV2State' | 'getApi' | 'idStore' | 'isOnline'>>,
    Omit<ContactOptions, 'idStore'> {
  stateDir: string;
  getCfg?: () => Config;
  getApi?: () => Shell | null;
  getDshReady?: () => boolean;
  getIsAgyBackend?: () => boolean;
  getSocialV2?: () => { paused?: boolean };
  getSocialV2State?: (key: string) => (Conversation & DietState & { lastIncomingAt?: number }) | null;
  sqliteMemory?: Memory | null;
  sharedMemory?: ReturnType<typeof import('../shared-memory.js').createSharedMemoryStore> | null;
  companionState?: ReturnType<typeof import('../companion-state.js').createCompanionStateManager> | null;
  agyDailySchedule?: ReturnType<typeof import('../agy-daily-schedule.js').createAgyDailySchedule> | null;
  groupStyleManager?: { buildPromptInjection?: (key: string) => string } | null;
  silenceJudge?: ReturnType<typeof import('../silence-judge.js').createSilenceJudge> | null;
  semanticAux?: Pick<
    ReturnType<typeof import('../semantic-backend.js').createSemanticAuxClient>,
    'judgeSilenceWithLlm'
  > | null;
  reminderStore?: Outbox['reminderStore'];
  trpgStore?: ReturnType<typeof import('../trpg-dice.js').createTrpgStore> | null;
  repeatChain?: ReturnType<typeof import('../group-enhancements.js').createRepeatChainTracker> | null;
  resolveSessionWakeOverride?: ((key: string) => { preset?: string } | null) | null;
  extensionManager?: Parameters<typeof dispatchWhaleExtensionInbound>[0]['extensionManager'];
  wechatHealth?: { nickname?: string; lastPacketAt?: number; accountOnline?: boolean | null } | null;
  sessionTransportMap?: Map<string, string> | null;
  allowed?: (kind: 'group' | 'private', id: string, cfg: GatewayConfig, platform: 'wechat') => boolean;
  isOwnerUser?: (id: string, platform: 'wechat') => boolean;
  getOwnerInteropContext?: () => NonNullable<Parameters<Memory['buildPromptInjection']>[0]>['ownerInterop'];
  onOwnerCrossChannelBubble?: ((key: string, dir: string, text: string) => void) | null;
  readRoleContent?: (name: string) => string;
  getRoleInjectMaxChars?: () => number;
  genericChannelLocks?: Map<string, Promise<void>>;
  learnerSessions?: Set<string>;
  waitLearnerTurn?: Wait | null;
  ensureChatModel?: (id: string, key: string) => Promise<unknown>;
  describeImageFn?: Vision['describeImageFn'];
  canDirectInlineImagesFn?: (() => boolean) | null;
  stageInboundImageFn?: ((opts: { buf: Buffer; mimeType: string; sha256: string }) => Promise<string>) | null;
  resolveStickerBufferFn?:
    ((id: string, key: string) => Promise<{ id?: string; buffer: Buffer } | null>) | null;
  getPromptStickersSummaryFn?: ((key: string) => string) | null;
  querySlangFn?: Lookup['querySlangFn'];
  webLookupFn?: Lookup['webLookupFn'];
  sanitizeDisplayName?: (s: string, max?: number) => string;
  sanitizeUntrustedText?: (s: string) => string;
  hasKnownTokenFragment?: (s: string) => boolean;
  redactKnownTokensOnly?: (s: string) => string;
  rememberProtectedCredential?: (token: string) => void;
  seenForwardIds?: Map<string, Set<string>> | null;
  rememberSelfSentMessageId?: Outbox['rememberSelfSentMessageId'];
  launcherSearchDirs?: string[];
  launcherSystemScan?: boolean;
  launcherSpawnImpl?: typeof import('node:child_process').spawn;
  appendActivity?: (s: string) => void;
  log?: (s: string) => void;
}
export type LogManager = ReturnType<typeof import('../trpg-dice.js').createTrpgStore>['logs'];

export type WhalePorts = {
  [K in Exclude<keyof WhaleAdapterOptions, 'launcherSpawnImpl'>]-?: Exclude<WhaleAdapterOptions[K], undefined>;
} & { launcherSpawnImpl: WhaleAdapterOptions['launcherSpawnImpl'] };
