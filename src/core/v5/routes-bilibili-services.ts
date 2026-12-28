import type { ConfigFiles } from '../contracts/http.js';
import type { Request, Tools, Fields } from '../contracts/http.js';
import type * as Bili from '../bili-client.js';
import { fallbackChannel } from '../runtime-error-telemetry.js';
import type { evaluateReplyGuard } from './reply-output-guard.js';

export { fallbackChannel };

export type RouteFailure = { code?: string; message?: string; statusCode?: number; audit?: unknown };

type State = Fields & {
  ownerQQ?: string;
  bilibili?: Partial<Bili.PollConfig>;
  socialV2?: { tools?: Record<string, boolean> };
};

export type Caller = {
  valid: boolean;
  kind: string;
  mid: string;
  key: string;
  allowedCommentTargets?: Fields[];
};

type BotCall = (
  action: string,
  opts: { group_id: number },
) => Promise<{ data?: { data?: Fields[] } | Fields[] }>;

type Bot = { request: BotCall; requestViaHttp?: BotCall };

export type Input = Fields &
  Partial<Bili.PollConfig> & {
    config?: Partial<Bili.PollConfig>;
    bvid?: string;
    oid?: string;
    type?: number;
    root?: string;
    parent?: string;
  };

export interface Context extends Omit<ConfigFiles<State>, 'cfg'> {
  getCfg(): State;
  biliClient: ReturnType<typeof Bili.createBiliClient>;
  BiliAuthError: typeof Bili.BiliAuthError;
  normalizeBiliConfig: typeof Bili.normalizeBiliConfig;
  getBiliShareCandidates?(): Fields[];
  isSessionAllowedInCurrentMode?(key: string): boolean;
  biliRuntime: { running: boolean; lastPollAt: number; lastError: string };
  scheduleBiliWatch(): void;
  triggerBiliRoamShare(cfg: Bili.PollConfig, opts: { force: boolean }): Promise<Fields>;
  getAllowedBiliMids(): string[];
  isOwnerAgentToken?(tok: string): boolean;
  resolveAgentTokenIdentity?(tok: string): Caller;
  verifyDesktopOwnerCall?(req: Request): boolean;
  resolveBiliStickerFilePath(id: string): Promise<string | Buffer>;
  SENSITIVE_RE: RegExp;
  hasKnownTokenFragment?: (value: string) => boolean;
  redactSensitiveText?: (s: string) => string;
  redactKnownTokensOnly?: (s: string) => string;
  appendActivity(text: string): void;
  log(text: string): void;
  refreshClientLsOnebotMcp?(opts: Fields): Promise<unknown>;
  homeDir?: string;
  resolveOwnerWechatUid?(): string;
  getMemContactsCached?(): Promise<{ groups?: Fields[] }>;
  whaleWechatAdapter?: { listGroups?(): Fields[] };
  sqliteMemory?: { listProfiles?(opts: { groupId?: string; limit: number }): Fields[] };
  getBotForKey?(key: string): Bot | null;
  bot?: Bot;
}

/**
 * 创建 Bilibili 路由处理器。
 * @param {object} ctx
 */

export function createBiliServices(ctx: Context, checkReply: typeof evaluateReplyGuard) {
  const {
    getCfg,
    ROOT,
    readConfigObject,
    atomicWriteJson,
    biliClient,
    BiliAuthError,
    normalizeBiliConfig,
    getBiliShareCandidates,
    isSessionAllowedInCurrentMode,
    biliRuntime,
    scheduleBiliWatch,
    triggerBiliRoamShare,
    getAllowedBiliMids,
    isOwnerAgentToken,
    resolveAgentTokenIdentity,

    verifyDesktopOwnerCall,
    resolveBiliStickerFilePath,
    SENSITIVE_RE,
    hasKnownTokenFragment = () => false,
    redactSensitiveText = (s) => String(s ?? ''),
    redactKnownTokensOnly = (s) => String(s ?? ''),
    appendActivity,
    log,
  } = ctx;

  const triggerBiliMcpRefresh = () => {
    const fn =
      ctx.refreshClientLsOnebotMcp ||
      ((opts: Fields) => import('../client-ls-runner.js').then((m) => m.refreshClientLsOnebotMcp?.(opts)));
    Promise.resolve(fn({ log, ...(ctx.homeDir ? { homeDir: ctx.homeDir } : {}) })).catch(() => {
      fallbackChannel.publish('routes.bilibili:fallback:refreshMcp');
    });
  };

  return {
    ctx,
    triggerBiliMcpRefresh,
    getCfg,
    ROOT,
    readConfigObject,
    atomicWriteJson,
    biliClient,
    BiliAuthError,
    normalizeBiliConfig,
    getBiliShareCandidates,
    isSessionAllowedInCurrentMode,
    biliRuntime,
    scheduleBiliWatch,
    triggerBiliRoamShare,
    getAllowedBiliMids,
    isOwnerAgentToken,
    resolveAgentTokenIdentity,
    verifyDesktopOwnerCall,
    resolveBiliStickerFilePath,
    SENSITIVE_RE,
    guardOutbound: (message: string) => {
      const hasLiveTok = Boolean(hasKnownTokenFragment(message));
      const guard = checkReply(message, { shouldAudit: true, hasKnownTokenFragment });
      return { hasLiveTok, guard };
    },
    redactSensitiveText,
    redactKnownTokensOnly,
    appendActivity,
    log,
  };
}

export type RouteRequest = ReturnType<typeof createBiliServices> &
  Pick<Tools<Input>, 'sendJson' | 'readBody'> & { req: Request; url: URL; cfg: State };

export type AgentRequest = RouteRequest & {
  bCfg: ReturnType<Context['normalizeBiliConfig']>;
  resolveBiliCaller: () => Caller;
  ownerOrConsoleKinds: Set<string>;
  rejectIfBiliDisabledOrInvalid: () => Caller | null;
  rejectIfReadOnlyBiliToolDisabledOrInvalid: (toolFlag: string) => Caller | null;
};
