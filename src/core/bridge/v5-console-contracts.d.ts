import type { evaluateScopedMcpAccess } from '../v5/turn-access-policy.js';
import type { Duplex } from 'node:stream';
import type { createMuxAndNoticeRuntime } from './mux-and-notice-runtime.js';
import type { Entry } from '../slang-learner.js';
import type { Sticker } from '../sticker-lib.js';
import type { parsePlatformKey } from '../platform-key.js';
import type { botConfigStore } from '../bot-credentials.js';
import type { syncLiveFfmpegPathFromDisk } from '../voice-core.js';
import type { createRoleCoCreateLlmRunner } from '../role-cocreate-and-share.js';
import type { evaluateQuotaBrake } from './quota-brake.js';
import type http from 'node:http';
export type Incoming = Pick<http.IncomingMessage, 'headers'>;
export type Conversation = { agentToken?: string };
type RoleRunner = NonNullable<Parameters<typeof createRoleCoCreateLlmRunner>[0]>;
type Id = string | number;
type AccessList = { groups?: Id[]; private?: Id[] };
type EvaluateScope = typeof evaluateScopedMcpAccess;
type Lease = NonNullable<NonNullable<Parameters<EvaluateScope>[0]>['turnPolicy']> & { expiresAt: number };
type Config = Parameters<typeof syncLiveFfmpegPathFromDisk>[0] &
  ReturnType<NonNullable<RoleRunner['getCfg']>> & {
    socialV2?: {
      privacy?: { exposeUserId?: boolean };
      fastPath?: { scopedReadOnlyMcp?: boolean | 'auto'; denyWritesWithoutLease?: boolean };
      enabled?: boolean;
      wake?: { quotaBrake?: NonNullable<Parameters<typeof evaluateQuotaBrake>[0]>['config'] };
    };
    onebot?: { reversePath?: string; mode?: string };
    wechat?: { whaleWebhook?: { allowDockerHost?: boolean; managedLauncher?: { installDir?: string } } };
    agy?: { model?: string };
    ownerQQ?: Id;
    allow?: AccessList;
    deny?: AccessList;
    accessMode?: string;
    groupAccessMode?: string;
    privateAccessMode?: string;
    bilibili?: { dailyCommentLimit?: number; enabled?: boolean; ownerMid?: Id; ownerName?: string };
    backend?: string;
    adminQQs?: Id[];
  };
type Predicate = (key: string) => boolean;
type Upgrade = {
  handleUpgrade(req: http.IncomingMessage, socket: Duplex, head: Buffer): boolean;
};
export type ReadBody = (opts?: number | { maxBytes: number }) => Promise<object>;
export type SendJson = (
  output: Record<string, unknown>,
  status?: number,
  opts?: { safeError?: boolean },
) => void;
type RequestContext = { readBody: ReadBody; sendJson: SendJson; isLoopback: boolean };
type RequestHandler<C> = (
  req: http.IncomingMessage,
  res: http.ServerResponse,
  url: URL,
  ctx: C,
) => Promise<boolean>;
type LiveStatus = { engineReady?: boolean; defaultModel?: string };
type MutableKeys = {
  StickerStoreWritable: boolean;
  ClosedAgentPreset: string;
  ConsoleToken: string;
  CurrentMode: string;
  DshReady: boolean;
  InitialPromptsWritable: boolean;
  LastMode: string;
  ModelSelectionEpoch: number;
  Pending: Parameters<typeof createMuxAndNoticeRuntime>[0]['pending'];
  RoleInjectMaxChars: number;
  SelfDisplayName: string;
  SelfNickname: string;
  SelfUserId: Id;
  SessionEpoch: number;
  SlangEntries: Entry[];
  SlangStoreWritable: boolean;
  State: { sessions: Record<string, string>; sessionPolicies: Record<string, unknown> };
  StateDirHardened: boolean | null;
  StickerEntries: Sticker[];
  StickerSyncedAt: number;
};
type Getters = { [P in keyof MutableKeys as `get${P}`]: () => MutableKeys[P] };
type Setters = { [P in keyof MutableKeys as `set${P}`]: (v: MutableKeys[P]) => void };
type ConsoleRuntimeParams = Getters &
  Setters &
  Parameters<typeof botConfigStore>[0] &
  Pick<
    Required<RoleRunner>,
    'genericChannelLocks' | 'learnerSessions' | 'learnerCollectors' | 'waitLearnerTurn' | 'ensureChatModel'
  > & {
    resolveSessionPlatform?(key:string):{ok:boolean;key?:string|null};
    isVirtualSystemFriend(v: { user_id: string }): boolean;
    proxyAwareFetch: typeof fetch;
    getCfg(): Config;
    getApi(): NonNullable<ReturnType<NonNullable<RoleRunner['getApi']>>> & {
      getLiveStatusAsync?(): Promise<LiveStatus>; getLiveStatus?(): LiveStatus;
      refreshClientLsStatus?(opts: { force: false }): Promise<unknown>;
    };
    semanticAux: NonNullable<RoleRunner['semanticAux']>;
    getIsAgyBackend(): boolean;
    getWechatLauncher(): unknown;
    onebotHealthSnapshot(): { connected?: boolean };
    wechatHealthSnapshot(): unknown;
    desktopOwnerToken: string;
    getConsoleAssetVer(): string;
    releaseLock(): void | Promise<void>;
    setConsoleServerRef(server: http.Server): void;
    selfRefShownSessions: Set<string>;
    ROOT: string;
    CODE_ROOT: string;
    STATE_DIR: string;
    onImageSearchSettingsChanged?: () => void;
    port: number;
    log(...args: unknown[]): void;
    isOwnerChatSessionKey: Predicate;
    isOwnerQqSessionKey: Predicate;
    isOwnerBiliSessionKey: Predicate;
    isSessionAllowedInCurrentMode: Predicate;
    socialV2: { paused: boolean; conversations: Map<string, Conversation> };
    biliRuntime: {
      running: boolean;
      lastPollAt: string;
      sessionTokens: Map<string, string>;
      commentTargets: Map<string, { createdAt: number }[]>;
    };
    tokenEq(a: string, b: string): boolean;
    hasActiveNonOwnerCatTurn(): boolean;
    parsePlatformKey: typeof parsePlatformKey;
    allowed(kind: string, id: string, cfg: Config, platform: string): boolean;
    desktopPetRuntime?: {
      syncManifest?(): void;
      bindServerPort?(port: number, mk: (p: number) => string): void;
    };
    resolveSessionRole(key: string): string | null;
    readRoleState(): { mode?: string; role?: string | null };
    getBot(): Upgrade;
    getWechatBot(): Upgrade | null;
    genericAdapter: Upgrade & {
      handleHttpMessage(
        req: http.IncomingMessage,
        res: http.ServerResponse,
        url: URL,
        body: ReadBody,
        json: SendJson,
      ): Promise<unknown>;
      bots: { apply(key: string, config: unknown): void; close(): void };
    };
    whaleWechatAdapter?: { handleHttpRequest: RequestHandler<RequestContext> } | null;
    createBridgeRouter(context: object): RequestHandler<RequestContext & { closedAgentMedia: boolean; consoleAuthenticated?: boolean }>;
    handleConsoleDoctorRoutes(req: http.IncomingMessage, url: URL, opts: object): Promise<boolean>;
    guardResponseAlive(res: http.ServerResponse): boolean | undefined;
    probeExistingBridgePort(port: number, cb: (res: http.IncomingMessage) => void): http.ClientRequest;
    evaluateScopedMcpAccess: EvaluateScope;
    activeTurnReadOnlyLeases: Map<string, Lease>;
    canonicalV2Key(key: string): string | null;
    renderConsoleAuthHtml(supplied: string): string;
    adminOnlyV2Paths: readonly string[];
    tokenlessAgentAllowedPrefixes: readonly string[];
    maskTtsConfig(v: object): object;
    isAgyEngineReady(status: LiveStatus | null): boolean;
    runtimeMetrics: { getSnapshot(options: object): object };
    silenceJudge: { getStats(): object };
    biliClient: { getStatus(opts: object): Promise<object> };
    probeFfmpegExecutable(opts: object): object;
    getLocalVersionInfo(root: string): object;
    readActivityTail(n: number): string | Promise<string>;
  };
export type Ports = ConsoleRuntimeParams & Record<string, unknown>;
export type ConsoleDependencies = Omit<
  ConsoleRuntimeParams,
  | 'port'
  | 'tokenEq'
  | 'desktopOwnerToken'
  | 'getConsoleToken'
  | 'setConsoleToken'
  | 'hasActiveNonOwnerCatTurn'
  | 'adminOnlyV2Paths'
  | 'tokenlessAgentAllowedPrefixes'
  | 'guardResponseAlive'
  | 'probeExistingBridgePort'
  | 'isVirtualSystemFriend'
>;

export interface ConsoleIdentity {
  isOwnerAgentToken(token: unknown): boolean;
  v2SessionAllowed(key: string): boolean;
  resolveAgentTokenIdentity(token: unknown): {
    valid: boolean;
    kind: string;
    key: string;
    mid: string | undefined;
    channel?: string;
    allowedCommentTargets?: { createdAt: number }[];
  };
  verifyDesktopOwnerCall(req: Incoming): boolean;
  agentMemberView(value: unknown, agentCall: boolean): unknown;
  lookupV2SessionByAgentToken(token: unknown): [string, Conversation] | null;
  lookupBiliSessionByAgentToken(token: unknown): [string, string] | null;
  isLiveAgentToken(token: unknown): boolean;
  isBiliAgentToken(token: unknown): boolean;
}

export type HttpPorts = Pick<Ports,
  | 'PLUGIN_VERSION'
  | 'ROOT'
  | 'CODE_ROOT'
  | 'STATE_DIR'
  | 'port'
  | 'tokenEq'
  | 'getConsoleToken'
  | 'adminOnlyV2Paths'
  | 'tokenlessAgentAllowedPrefixes'
  | 'isBlockedAvatarUid'
  | 'guardResponseAlive'
  | 'markConnectionClose'
  | 'proxyAwareFetch'
  | 'handleConsoleDoctorRoutes'
  | 'evaluateScopedMcpAccess'
  | 'probeFfmpegExecutable'
  | 'renderConsoleAuthHtml'
  | 'getConsoleAssetVer'
  | 'isVirtualSystemFriend'
  | 'getCfg'
  | 'getState'
  | 'resolveSessionPlatform'
  | 'getStateWritable'
  | 'getApi'
  | 'getIsAgyBackend'
  | 'getDshReady'
  | 'getCurrentMode'
  | 'getClosedAgentPreset'
  | 'getSelfUserId'
  | 'getSelfDisplayName'
  | 'resolveSessionRole'
  | 'getStickerStoreWritable'
  | 'getSlangStoreWritable'
  | 'socialV2'
  | 'biliRuntime'
  | 'activeTurnReadOnlyLeases'
  | 'botPermissions'
  | 'silenceJudge'
  | 'sqliteMemory'
  | 'semanticAux'
  | 'genericAdapter'
  | 'biliClient'
  | 'runtimeDb'
  | 'slowWorkerPool'
  | 'elasticRollover'
  | 'runtimeMetrics'
  | 'extensionManager'
  | 'autoHealWatchdog'
  | 'drainSlowRuntimeQueue'
  | 'canonicalV2Key'
  | 'onebotHealthSnapshot'
  | 'wechatHealthSnapshot'
  | 'isAgyEngineReady'
  | 'getLocalVersionInfo'
  | 'readActivityTail'
  | 'log'
  | 'readRoleState'
  | 'maskTtsConfig'
> & Omit<ConsoleIdentity, 'isOwnerAgentToken' | 'v2SessionAllowed' | 'verifyDesktopOwnerCall' | 'agentMemberView'> & {
  whaleWechatAdapter: Exclude<Ports['whaleWechatAdapter'], undefined>;
  bridgeRouter: ReturnType<Ports['createBridgeRouter']>;
  qqAvatarCache: Map<string, { at: number; ct: string; buf: Buffer }>;
  runtimeSidecarToken: string;
  readBridgeCookie(req: Incoming, name: string): string;
};
