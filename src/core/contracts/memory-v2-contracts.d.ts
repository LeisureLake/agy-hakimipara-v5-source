import type { Request, Send, Fields, Tools } from './http.js';
import type { ConfigFiles } from './http.js';
import type {
  inspectLinkedGroupDiagnostics,
  normalizeLinkedGroupsConfigList,
} from '../memory/linked-groups.js';
import type { normalizeIdentityLinks } from '../identity-links.js';
import type { normalizeAffectionConfig } from '../affection-system.js';
import type { normalizeSilenceJudgeConfig } from '../silence-judge.js';
import type { SemanticAuxConfig } from '../semantic-backend.js';
import type {
  maskSemanticAuxConfig as maskSemanticConfig,
  normalizeSemanticAuxConfig as normalizeSemanticConfig,
} from '../semantic-backend.js';
import type { applyAffectionMood } from '../affection-mood.js';

export type RouteFailure = { code?: string; message?: string; statusCode?: number; audit?: unknown };

export type Memory = ReturnType<typeof import('../memory-sqlite.js').createSqliteMemoryEngine>;

export type Sem = SemanticAuxConfig;

export type SemPatch = Partial<Record<keyof SemanticAuxConfig | 'openaiFallbacksRevision', unknown>>;

export type Links = ReturnType<typeof normalizeIdentityLinks>;

export type Rules = ReturnType<typeof normalizeLinkedGroupsConfigList>;

type Social = {
  memoryV2?: { enabled?: boolean; groupEpisodes?: boolean; linkedGroups?: Rules };
  identityLinks?: Links;
  affection?: NonNullable<Parameters<typeof normalizeAffectionConfig>[0]>;
  contextGovernance?: Fields;
  silenceJudge?: Partial<ReturnType<typeof normalizeSilenceJudgeConfig>>;
};

export type Config = Fields & {
  allow?: {
    owner?: string;
    owners?: string[];
    users?: string[];
    groups?: string[];
    private?: string[];
    privates?: string[];
  };
  ownerQQ?: string;
  ownerQq?: string;
  wechat?: { ownerWechatId?: string };
  socialV2?: Social;
  semanticAux?: Sem;
};

export type Friend = Fields & {
  platform?: string;
  nickname?: string;
  remark?: string;
  user_id?: string | number;
};

export type Contacts = {
  hydrated?: boolean;
  friendMap?: ReadonlyMap<string, Friend>;
  friendPlatformMap?: ReadonlyMap<string, Friend>;
  groupMap?: ReadonlyMap<string, string>;
  groupPlatformMap?: ReadonlyMap<string, string>;
  friends?: Friend[];
  groups?: Fields[];
  dismissedFriendUids?: ReadonlySet<string>;
};

type Aux = ReturnType<typeof import('../semantic-backend.js').createSemanticAuxClient>;

export type Input = Fields &
  SemPatch &
  Partial<
    Record<
      | 'scope'
      | 'action'
      | 'content'
      | 'category'
      | 'kind'
      | 'factKey'
      | 'eventDate'
      | 'visibility'
      | 'relation'
      | 'dmNickname'
      | 'dmRelation'
      | 'dmSummary'
      | 'affinityNote'
      | 'reason'
      | 'note',
      string
    >
  > & {
    affinity?: number;
    trust?: number;
    intimacy?: number;
    importance?: number;
    locked?: boolean;
    affinityLocked?: boolean;
    mode?: string;
    semanticAux?: SemPatch;
    silenceJudge?: Fields;
    tasks?: Fields;
    item?: Fields | string;
    groupId?: string;
    userId?: string;
    links?: Fields[];
    id?: string | number;
    enabled?: boolean;
  };

export interface Context extends Omit<ConfigFiles<Config>, 'cfg'> {
  getCfg(): Config;
  botPermissions: { getConfig(): object; updateConfig: { (body: Fields): object; async?(body: Fields): Promise<object> } };
  silenceJudge: ReturnType<typeof import('../silence-judge.js').createSilenceJudge>;
  sqliteMemory: Memory;
  semanticAux: Aux & { consolidateSleepWithLlm?: Aux['consolidateEventsWithLlm'] };
  atomicWriteJson(path: string, data: Config, opts?: { allowInPlace: boolean }): void;
  normalizeSemanticAuxConfig?: typeof normalizeSemanticConfig;
  maskSemanticAuxConfig?: typeof maskSemanticConfig;
  runSleepWithSemantic?: () => Promise<object>;
  embedSingleFactQuietly?: (id: string | number, text: string) => unknown;
  currentEmbeddingModelLabel?: () => string;
  getMemContactsCached(force?: boolean): Promise<Contacts>;
  dismissFriendProfile?: (key: string, opts?: { allowMissing: boolean }) => boolean;
  undismissFriendProfile?: (key: string) => boolean;
  sanitizeDisplayName(raw: unknown, max: number): string;
  getRoleName?: (key?: string) => string;
  STATE_DIR?: string;
  rememberProtectedCredential: (key: string) => void;
  fetchImpl?: typeof fetch;
  log(msg: string): void;
  selfUserId?: string;
  bot?: { selfInfo?: Fields };
  wechatBot?: { selfInfo?: Fields };
  resolveOwnerWechatUid?(): string;
  resolveSessionRole?(scope: string): string | null;
  selfDisplayName?: string;
  getResolvedIdentityLinks?(opts?: {
    includeUnresolved: boolean;
  }): Array<{ wechat: string; qq: string; label?: string; isOwner?: boolean }>;
  resolveWechatUid?: NonNullable<Parameters<typeof inspectLinkedGroupDiagnostics>[0]>['resolveWechatUid'];
  memContactsCache?: Contacts;
  runtimeDb?: {
    queryDailyBill?(opts: { sessionKey: string; days: number }): {
      totals?: { inputTokens?: number; cacheReadTokens?: number };
    };
  };
  companionState: Parameters<typeof applyAffectionMood>[0];
  getSelfDisplayName?: () => string;
  resolveLinkedPeer?: (uid: string, platform: string) => { peerPlatform: string; peerUid: string } | null;
}

export type ReplayTask = Parameters<
  NonNullable<NonNullable<Parameters<Memory['replayAllPendingDlq']>[0]>['llmConsolidate']>
>[0];

export interface MemoryV2RoutesInputs {
  req: Request;
  sendJson: Send;
  ctx: Context;
  ROOT: Context['ROOT'];
  url: URL;
  readBody: (options?: { maxBytes: number }) => Promise<Input>;
  sqliteMemory: Context['sqliteMemory'];
  getMemContactsCached: Context['getMemContactsCached'];
  sanitizeDisplayName: Context['sanitizeDisplayName'];
  cfg: Config;
  embedSingleFactQuietly: Context['embedSingleFactQuietly'];
  restorePrivateFriend: (
    gid: string,
    uid: string,
  ) => '档案已写入，但未能解除隐藏。请检查通讯录快照写权限后重试。' | undefined;
  semanticAux: Context['semanticAux'];
  formatRouteMemberScope: (gid: string, uid: string) => string;
  getRoleName: (key?: string) => string;
  dismissFriendProfile: (key: string, opts?: { allowMissing: boolean }) => boolean;
  embedRecentMemberFacts: (
    gid: string,
    uid: string,
    addedFacts?: Array<{ id?: string | number; content?: string }> | null,
  ) => void;
  summarizeWordGraph: (
    sc?: string,
    wgQuery?: string,
  ) => {
    scope: string;
    hasGraph: boolean;
    wordCount: number;
    edgeCount: number;
    builtAt: number;
    topEdges: { a: string; b: string; co: number; dayCount: number; weight: number }[];
    expanded: { word: string; weight: number }[];
  };
}

/** Per-request dependencies shared by the identity and model handlers. */
export type MemoryRouteRequest = Pick<Context,
  'ROOT' | 'readConfigObject' | 'atomicWriteJson' | 'sqliteMemory'
> & Pick<Tools<Input>, 'sendJson' | 'readBody'> & {
  ctx: Context;
  cfg: Config;
  req: Request;
  url: URL;
  log(message: string): void;
};

export type MemoryModelRequest = MemoryRouteRequest & Pick<Context,
  'getCfg' | 'botPermissions' | 'silenceJudge' | 'semanticAux'
> & {
  normFn: typeof normalizeSemanticConfig;
  currentEmbeddingModelLabel: Context['currentEmbeddingModelLabel'];
};
