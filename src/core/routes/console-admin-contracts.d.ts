import type { Request, Response, Tools, Fields } from './http.js';
import type { Send } from './http.js';
import type { createConsoleAdminTransportsAndRolesRoutes } from './console-admin-transports-and-roles.js';
import type { createSoulMarketRoutes } from './soul-market-routes.js';
import type { createSlangAdminRoutes } from './slang-admin-routes.js';
import type { spawn as spawnDetached } from 'node:child_process';
import type { createWallpaperRoutes } from './wallpaper-routes.js';

export type RouteFailure = { code?: string; message?: string; statusCode?: number; audit?: unknown };

type Transport = Parameters<typeof createConsoleAdminTransportsAndRolesRoutes>[0];

type Market = Parameters<typeof createSoulMarketRoutes>[0];

type Wallpaper = Parameters<typeof createWallpaperRoutes>[0];

type Slang = Parameters<typeof createSlangAdminRoutes>[0];

type Id = number | string;

type Access = { groups?: Id[]; private?: Id[] };

type Config = Transport['cfg'] & {
  allow?: Access;
  deny?: Access;
  adminQQs?: Id[];
  ownerQQ?: Id | null;
  proactiveGroupIds?: Id[];
  socialV2?: { voice?: { ffmpegPath?: string }; proactive?: { enabled?: boolean } };
  security?: Fields;
  social?: Fields;
  slang?: Fields;
  bilibili?: Fields;
  douyin?: Fields;
  ncm?: Fields;
  companion?: Fields;
  groupStyle?: Fields;
};

export type Payload = Awaited<
  ReturnType<Parameters<ReturnType<typeof createConsoleAdminTransportsAndRolesRoutes>>[3]['readBody']>
> &
  Awaited<ReturnType<Parameters<ReturnType<typeof createSoulMarketRoutes>>[3]['readBody']>> & {
    valence: number;
    arousal: number;
    date: string;
    situation: string;
    expression: string;
    sample: string;
    allow?: Access;
    deny?: Access;
    optics?: Fields;
    prefs?: Fields;
    sidebar?: Fields;
    wallpaper?: Fields;
    featureToggles?: Fields;
    key?: string;
  };

type Reset = { clear(): void };

type ResetTables = Record<
  | 'queued'
  | 'queuedHintAt'
  | 'sessionPromises'
  | 'messageMediaStore'
  | 'seenForwardIds'
  | 'CONVERSATION_TOKENS'
  | 'KNOWN_AGENT_TOKENS'
  | 'reverse'
  | 'collectors'
  | 'sendToolSucceededSessions'
  | 'pendingSendToolCalls'
  | 'v2TurnStartAt'
  | 'toolCallNames',
  Reset
>;

type Pending = { timer?: NodeJS.Timeout };

type StyleManager = ReturnType<typeof import('../group-style.js').createGroupStyleManager>;

type Learn = NonNullable<Parameters<StyleManager['learnFromMessages']>[0]>;

export type Context = Admin & Transport & Market & Slang & Wallpaper & ResetTables;

interface Admin {
  api: { sessions: { list(options: Fields): Promise<unknown> } };
  sqliteMemory?: { mergeOwnerAffectionNow?(): void };
  allowed(kind: string, id: Id, cfg: object, platform: string): boolean;
  cfg: Config;
  readConfigObject(file: string): Config;
  readJsonSafe(file: string, def: null): Fields | null;
  unwrap(v: unknown, label: 'session.list'): { items?: Array<Fields & { sessionId: string }> };
  _soulMarketHandler?: ReturnType<typeof createSoulMarketRoutes>;
  _slangAdminHandler?: ReturnType<typeof createSlangAdminRoutes>;
  _transportsAndRolesHandler?: ReturnType<typeof createConsoleAdminTransportsAndRolesRoutes>;
  PRESET_NAMES: Record<string, string>;
  PRESET_BACKUP_DIR: string;
  knownPresetName(raw: unknown): string;
  readPresetPromptText(n: string): { prefix: string };
  presetPromptWarnings(v: string): unknown[];
  presetStatus(n: string): object;
  backupPresetFile(n: string): void;
  catAgentsMdPath(): string;
  invalidateRolePresetCache?(): void;
  listPresetBackups(n: string): { file: string }[];
  seedContactsCacheFromDisk(): void;
  resolveSessionDisplayMeta(k: string): { groupName?: string } | null;
  cancelProactiveCheckV2(k: string): void;
  scheduleProactiveCheckV2(k: string): void;
  normalizeOwnerQQ(v: unknown): Id | null;
  normalizeAdminQQs?(v: unknown, id: Id | null, opts: { strict: boolean }): Id[];
  stateDirHardened: boolean | null;
  hardenStateDirAcl(): void;
  consoleToken: string;
  shouldAuditKey?(k: string): boolean;
  hasKnownTokenFragment?(s: string): boolean;
  modeAllowed(key: string, kind: string, id: number, c: Config, mode: string, platform: string): boolean;
  escapeCqText(s: string): string;
  redactKnownTokensOnly(s: string): string;
  getBotForKey?(k: string): Transport['bot'];
  enterActive(k: string): void;
  leaveActive(k: string): void;
  social: {
    pendingSummaries: Map<string, { items: unknown[] }>;
    states: Map<string, { phase?: string }>;
    recentMessages: Map<string, unknown>;
    silentContext: Reset;
    silentTurns: Reset;
    exitingSessions: Reset;
  };
  flushSummaries(k: string | null): Promise<unknown>;
  sessionEpoch: number;
  pending: Map<string, Pending>;
  cancelPendingEntry(p: Pending): Promise<unknown>;
  cancelAllSocialTimers(): void;
  saveSocialV2State(opts?: { immediate: boolean }): void;
  state: { sessions: Record<string, string>; sessionPolicies: Fields };
  saveState(): void;
  ACTIVITY_LOG: string;
  scheduleBiliWatch(): void;
  releaseLock(): void;
  CODE_ROOT?: string;
  spawnDetached?: typeof spawnDetached;
  companionState?: ReturnType<typeof import('../companion-state.js').createCompanionStateManager>;
  agyDailySchedule?: ReturnType<typeof import('../agy-daily-schedule.js').createAgyDailySchedule>;
  groupStyleManager?: StyleManager;
  getBiliShareCandidates?(): Array<{ kind: string; key: string; name: string }>;
  getGroupRecentMessagesForStyle?(scope: string): NonNullable<Learn['messages']>;
  getRoleName?(scope: string): string;
  learnStyleChatJsonFn: NonNullable<Learn['chatJsonFn']>;
  douyinWatch?: { stopAutonomousWatch?(msg: string, o: Fields): void; syncChatPoller?(): void };
  ncmTogether?: { syncProcessHook?(): void };
  refreshClientLsOnebotMcp?(opts: Fields): Promise<unknown>;
}

export interface ConsoleAdminRoutesInputs {
  req: Request;
  sendJson: Send;
  readBody: (options?: { maxBytes: number }) => Promise<Payload>;
  ctx: Context;
  STATE_DIR: Context['STATE_DIR'];
  ROOT: Context['ROOT'];
  atomicWriteJson: Context['atomicWriteJson'];
  log: Context['log'];
  url: URL;
  atomicWriteText: Context['atomicWriteText'];
  cfg: Context['cfg'];
  readConfigObject: Context['readConfigObject'];
  unwrap: Context['unwrap'];
  withTimeout: Context['withTimeout'];
  api: Context['api'];
  DSH_CONTROL_TIMEOUT_MS: Context['DSH_CONTROL_TIMEOUT_MS'];
  bot: Context['bot'];
  getWallpaperHandler: () => (
    req: Request,
    res: Response,
    url: URL,
    { readBody, sendJson }: Tools,
  ) => Promise<boolean>;
  _res: Response;
  readJsonSafe: Context['readJsonSafe'];
}
