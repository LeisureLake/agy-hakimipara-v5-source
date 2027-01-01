import type { validateRouteSessionTarget } from '../platform-key.js';
import type { Request, Fields } from './http.js';
import type { normalizeOneBotLauncherConfig } from '../onebot-launcher.js';
import type { AgyApiClient } from '../agy-client.js';
import type { maskExternalApiConfig, normalizeExternalApiConfig } from '../external-chat-backend.js';
import type { OneBotClient } from '../onebot-client.js';
import type { Send } from './http.js';
import type { resolveEffectiveBotAgyHome } from '../agy-client.js';

export type RouteFailure = { code?: string; message?: string; statusCode?: number; audit?: unknown };

type Wx = Fields &
  Partial<ReturnType<typeof import('../v5/wechat-config.js').normalizeWechatConfig>>;

type Launcher = ReturnType<typeof import('../onebot-launcher.js').createOneBotLauncher>;

export type Config = Fields & {
  onebot?: Fields;
  onebotLauncher?: ReturnType<typeof normalizeOneBotLauncherConfig>;
  wechat?: Wx;
  agy?: Fields & {
    binaryPath?: string;
    workspaceDir?: string;
    backendMode?: string;
    model?: string;
    externalApi?: object;
  };
  role?: Fields;
};

type Paused = { contacts: boolean; groups: boolean };

type Entities = { groups: Set<string>; friends: Set<string> };

type RoleState = { role: string | null; mode: string; overrides?: Record<string, string> };

export type Payload = Fields & {
  accessToken: string;
  httpAccessToken: string;
  path?: string;
  preset?: string;
  config?: Fields;
  platform: string;
  scope: string;
  externalApi?: Fields;
  params?: Fields;
};

type Resolver = NonNullable<Parameters<typeof validateRouteSessionTarget>[2]>;

export interface Context extends Resolver {
  cfg: Config;
  ROOT: string;
  STATE_DIR: string;
  DSH_CONTROL_TIMEOUT_MS: number;
  boundBridgePort: number;
  api: Omit<AgyApiClient, 'agentPresets' | 'getExternalApiConfig'> & {
    agentPresets: { list(opts: Fields): Promise<unknown> };
    getExternalApiConfig(options: { maskSecret: false }): ReturnType<typeof normalizeExternalApiConfig>;
    getExternalApiConfig(options: { maskSecret: true }): ReturnType<typeof maskExternalApiConfig>;
  };
  bot: OneBotClient;
  isAgyBackend: boolean;
  readConfigObject(file: string): Config;
  readJsonSafe(filename: string, def: Fields): Fields;
  atomicWriteJson(file: string, v: object): void;
  atomicWriteText(file: string, v: string): void;
  unwrap(v: unknown, n: string): { presets: Fields[] };
  withTimeout<T>(req: Promise<T>, ms: number, label: string): Promise<T>;
  log(s: string, ...d: unknown[]): void;
  onebotHealthSnapshot(): object;
  onebotHealth: Fields;
  selfUserId: string;
  selfDisplayName: string;
  selfNickname: string;
  wechatBot?: OneBotClient | null;
  getContactsCacheControls?(): { epoch: number; paused: { qq: Paused; wechat: Paused } };
  setContactsCachePaused(platform: string, scope: string, paused: boolean): object;
  whaleWechatAdapter?: ReturnType<
    typeof import('../whale-wechat-adapter.js').createWhaleWeChatAdapter
  > | null;
  qqEntityIds?: Entities;
  wechatEntityIds?: Entities;
  applyContactsSnapshot(o: Fields): void;
  memContactsCache: { at: number };
  resolveOwnerWechatUid?(entries: Fields): string;
  allowed?(kind: string, id: string, cfg: Config, channel: string, snapshot: object): boolean;
  wechatHealthSnapshot?(): object;
  normalizeWechatConfig?(cfg: Fields, existing?: Fields): Wx;
  wechatLauncher?: Launcher | null;
  onebotLauncher?: Launcher | null;
  rememberProtectedCredential?(token: string): void;
  safeResolveAgyBinary(raw: string): string;
  modelSelectionEpoch: number;
  checkDsh(): Promise<unknown>;
  proxyAwareFetch?: typeof fetch;
  fetchImpl?: typeof fetch;
  normalizeModeInput(mode: unknown): string;
  VALID_MODES: readonly string[];
  closedAgentPreset: string;
  cleanupSocialForModeChange(): void;
  clearAllSocialV2Timers(): void;
  drainAllPromptQueues(reason: string): void;
  lastMode: string;
  currentMode: string;
  reconcileSessionPolicies(): void;
  socialV2: { conversations: Map<string, unknown> };
  setupSleepTimerV2(k: string): void;
  syncProactiveTimersV2?(): void;
  readRoleState(): RoleState;
  writeRoleState(role: string | null, mode: string, overrides?: Record<string, string>, pendingRoleChange?: { from: string; to: string | null; active: boolean; keys: string[] }): void;
  sanitizeRoleName(n: unknown): string;
  roleFilePath(n: string): string;
  roleSummaries: { (): { name: string }[]; forConsole?(): Promise<{ name: string }[]> };
  ROLE_NAME_MAX: number;
  ROLE_CONTENT_MAX_BYTES: number;
  roleInjectMaxChars: number;
  ROLE_SNAPSHOTS_DIR: string;
  setSessionRoleOverride(k: string, role: unknown): { key: string; role?: string };
  validateRoleName(raw: unknown): string;
  invalidateRolePresetCache?(roleName?: string): void;
  readRoleContent(n: string, options: { fresh: true; async: true }): string | Promise<string>;
  readRoleContent(n: string, options?: { fresh?: boolean }): string;
  roleWarnings(v: string): unknown[];
  applyRoleInjectLimit(v: unknown): number;
  validateRoleContent(v: unknown): string;
  writeRoleContent(n: string, c: string): void;
}

export type BotHome = ReturnType<typeof resolveEffectiveBotAgyHome> & { defaultHome: string };

export type Inspection = Fields & { credentialFiles: string[] };

export type SyncOutcome = Fields & { targetHomeDir: string };

export type SpawnSpec = {
  command: string;
  args: string[];
  options: import('node:child_process').SpawnOptions;
};

export interface ConsoleAdminTransportsAndRolesRoutesInputs {
  cfg: Context['cfg'];
  sendJson: Send;
  ctx: Context;
  bot: Context['bot'];
  api: Context['api'];
  readConfigObject: Context['readConfigObject'];
  ROOT: Context['ROOT'];
  readBody: (options?: { maxBytes: number }) => Promise<Payload>;
  log: Context['log'];
  atomicWriteJson: Context['atomicWriteJson'];
  req: Request;
  contactsCacheControls: () => { epoch: number; paused: { qq: Paused; wechat: Paused } };
  url: URL;
  unwrap: Context['unwrap'];
  readJsonSafe: Context['readJsonSafe'];
  STATE_DIR: Context['STATE_DIR'];
}
