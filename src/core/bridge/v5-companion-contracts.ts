import {memoryReady} from '../v5/semantic-memory-channel.js';
import type { watchBotTurn } from '../chat-bots.js';
import type { normalizeCompanionConfig } from '../companion-state.js';
import type { normalizeGroupStyleConfig } from '../group-style.js';
import type { createQzoneClient, normalizeQzoneConfig } from '../qzone-client.js';
import type { processVisionBackfillTask } from '../async-vision-backfill.js';

export type Id = string | number;
export type Fields = Record<string, unknown>;
export type SocialRow = {
  seq?: number;
  messageId?: Id;
  visionStatus?: string;
  visionSummary?: string;
  text?: string;
  plain?: string;
};
export type Conversation = { recentMessages: SocialRow[]; unread: SocialRow[] };
export type Timer = NodeJS.Timeout | null;
export type Studio = ReturnType<
  ReturnType<typeof import('../ref-image-lib.js').createRefImageStore>['getStudioConfig']
>;
export type Semantic = ReturnType<typeof import('../semantic-backend.js').createSemanticAuxClient>;
export type Sqlite = ReturnType<typeof import('../memory-sqlite.js').createSqliteMemoryEngine>;
export type Options = {
  force?: boolean;
  nowMs?: number;
  rng?: () => number;
  isCurrent?: () => boolean;
  onHistorySaved?(id: string): void;
};
export type Chat = Parameters<typeof watchBotTurn>[0] & {
  emitLive?(event: { type: 'fast_reply'; sessionId: string; key: string; turnId: string; text: string; entries: string[]; streamed: boolean }): void;
  sessions: {
    create(input: object): Promise<unknown>;
    prompt(input: object): Promise<{ result?: { ok: boolean; error?: { message?: string } } }>;
  };
  events: { follow?(sid: string): void };
  checkAndRotateIfNeeded?(sid: string): { rotated: boolean };
  getSessionContextStats?(sid: string): { conversationId?: string };
  stopSessionWork?(sid: string): Promise<unknown>;
};
export type Input = {
  sessionKey: string;
  channelId: string;
  threadId?: Id | undefined;
  senderName: string;
  isGroup: boolean;
  text: string;
  owner?: string;
  row?: Parameters<typeof watchBotTurn>[2] & { text: string };
  proactive?: boolean;
  channelMessage?: unknown;
  timeoutMs?: number;
  loadImage?: (() => Promise<unknown>) | null;
};
export type InputOptions = { token?: string; replyTimeoutMs?: number; injectSharedMemoryPublic?: boolean };
export function memoryTaskReady(sc:Config['semanticAux'],allowBuiltin=false){
  return memoryReady({
    enabled:allowBuiltin||!!sc?.enabled,backend:sc?.backend??'antigravity',openaiBaseUrl:sc?.openaiBaseUrl??'',
    memoryModelBackend:sc?.memoryModelBackend??'inherit',memoryAntigravityModel:sc?.memoryAntigravityModel??'',
    memoryOpenaiBaseUrl:sc?.memoryOpenaiBaseUrl??'',memoryOpenaiModel:sc?.memoryOpenaiModel??'',
  });
}
export type Config = {
  liteRuntime?: boolean;
  genericChannel?: object;
  ownerQQ: Id;
  slang?: { learnerPreset?: string };
  role?: { injectEveryNWakes?: number };
  socialV2?: {
    memoryV2?: { enabled?: boolean; sleepHour?: number; sleepMinute?: number; sleepMaxScopes?: number; sleepBatchSize?: number;
      sleepMaxBatchesPerScope?: number; sleepMaxTotalBatches?: number };
    voice?: { tts?: { enabled?: boolean } };
    smartChime?: object;
  };
  semanticAux?: Partial<ReturnType<Semantic['getConfig']>> & {
    apiKey?: string;
    embeddingApiKey?: string;
    openaiFallbacks?: readonly { apiKey?: string }[];
  };
  agy?: { model?: string; externalApi?: { openaiApiKey?: string; geminiApiKey?: string } };
  doctor?: { autoHeal?: boolean; autoHealIntervalMin?: number };
  updater?: object;
  douyin?: { syncToSharedMemory?: boolean };
  qzone?: object;
  ncm?: object;
  studioImage?: Partial<Studio>;
  companion?: ReturnType<typeof normalizeCompanionConfig>;
  groupStyle?: ReturnType<typeof normalizeGroupStyleConfig>;
};
export type Slot = { activity?: string; scene?: string; mood?: string };
export type ImageOptions = {
  current?:()=>boolean;
  slot?: Slot;
  roleName?: string;
  content?: string;
  studioText?: string;
  imagePrompt?: string;
  forceDynamic?: boolean;
  qCfg?: QzonePolicy;
};
export type Ports = {
  extensionManager: {
    runHook(
      name: string,
      input: object,
      details: object,
    ): Promise<{ skip?: boolean; extraPrompts?: { extensionId: string; text: string }[] }>;
  };
  ROOT: string;
  CODE_ROOT: string;
  STATE_DIR: string;
  getCfg(): Config;
  getApi(): Chat;
  getBot(): {
    isConnected: boolean;
    call(
      action: string,
      args: object,
      opts: object,
    ): Promise<{ cookies?: string; data?: { cookies?: string } }>;
  };
  getIsAgyBackend(): boolean;
  getDshReady(): boolean;
  getCurrentMode(): string;
  getSocialV2(): { paused: boolean; conversations: Map<string, Conversation> };
  getSelfDisplayName(): string;
  getSelfUserId(): string;
  getSemanticAux(): Semantic | null;
  getFetchMediaData(): NonNullable<Parameters<typeof processVisionBackfillTask>[0]>['fetchMediaFn'];
  proxyAwareFetch: typeof fetch;
  genericWakeCounter: Map<string, number>;
  genericChannelLocks: Map<string, Promise<void>>;
  pendingNcmEventByKey: Map<string, object>;
  learnerSessions: Set<string>;
  learnerCollectors: Map<string, unknown>;
  waitLearnerTurn(sid: string, ms: number): Promise<string> & { cancel?(reason: string): void };
  ensureChatModel(sid: string): Promise<unknown>;
  currentRoleHintV2(): string;
  resolveSessionRole?: ((key: string) => string) | null;
  sharedMemory: ReturnType<typeof import('../shared-memory.js').createSharedMemoryStore>;
  refImageStore: ReturnType<typeof import('../ref-image-lib.js').createRefImageStore> & {
    resolveFilePath?(id: string): string;
  };
  runtimeDb: ReturnType<typeof import('../runtime-db.js').createRuntimeDb>;
  slowWorkerPool: ReturnType<typeof import('../slow-worker-pool.js').createSlowWorkerPool>;
  sqliteMemory: Sqlite;
  readRoleState(): { role: string | null };
  readRoleContent(name: string): string;
  readJsonSafe(file: string, fallback: Fields): Fields;
  atomicWriteJson(file: string, data: unknown): void;
  convKey(kind: string, id: Id, platform: string): string;
  canonicalV2Key(key: string): string | null;
  isSessionAllowedInCurrentMode(key: string): boolean;
  ensureWakeableV2(st: Conversation, opts: object): void;
  getSocialV2State(key: string): Conversation;
  saveSocialV2State(options?: { key: string }): void;
  sendWakePromptV2(key: string, reason: string): Promise<unknown>;
  isSilentMarker(text: string): boolean;
  hasKnownTokenFragment(text: string): boolean;
  rememberProtectedCredential(value: string): void;
  resolveSelfAvatarPath(): string;
  redactKnownTokensOnly(text: string): string;
  isOwnerUpdateNotifyDisabled(): boolean;
  appendActivity(text: string): void;
  log(...args: unknown[]): void;
};
export type QzonePolicy = ReturnType<typeof normalizeQzoneConfig>;
export type Feed = {
  tid: string;
  uin: string;
  nickname?: string;
  content?: string;
  imageCount?: number;
  alreadyLiked?: boolean;
  unikey?: string;
  curkey?: string;
  createdTime?: number;
  createTimeText?: string;
  imageUrls?: string[];
};
export type Result = {
  ok: boolean;
  error?: string;
  paused?: boolean | undefined;
  historyRunId?: string;
  skipped?: boolean;
  uncertain?: boolean;
  [key: string]: unknown;
};
export type Action = {
  type: string;
  tid: string;
  uin: string;
  nickname?: string;
  content?: string;
  commentId?: string;
};
export type Llm = {
  status: string;
  error?: string;
  model?: string | undefined;
  latencyMs?: number;
  rawOutput?: unknown;
  reasoning?: unknown;
};
export type Item = {
  tid: string;
  uin: string;
  imageUrls?: string[] | undefined;
  llm: Llm;
  actions: {
    type: string;
    ok: boolean;
    content: string;
    uncertain?: boolean | undefined;
    error: string;
  }[];
  allowCommentRoll?: boolean;
  commentRoll?: number | null;
  seen?: boolean;
  outcome?: string;
  fallbackLike?: boolean;
  savedSighting?: string;
  commentId?: string;
  [k: string]: unknown;
};
export type Run = {
  ts: number;
  trigger: string;
  models: Set<string>;
  items: Item[];
  commentReplies: Item[];
  summary: Record<
    'fetched' | 'inspected' | 'liked' | 'commented' | 'skipped' | 'errors' | 'repliedComments',
    number
  >;
  configuredModel?: string;
  strategy?: string;
  commentProbability?: number;
  stage?: string;
  error?: string;
  model?: string;
  paused?: boolean | undefined;
};
export type Qzone = ReturnType<typeof createQzoneClient> & {
  runAutonomousBrowse?: (opts: Options) => Promise<Result>;
};
export type BrowsePorts = Pick<
  Ports,
  | 'ROOT'
  | 'getCfg'
  | 'getSocialV2'
  | 'getSemanticAux'
  | 'getSelfUserId'
  | 'getSelfDisplayName'
  | 'readRoleState'
  | 'currentRoleHintV2'
  | 'sharedMemory'
  | 'hasKnownTokenFragment'
> & { qzoneClient: Qzone; log?: Ports['log'] };
export type ChatMeta = {
  data?: unknown;
  latencyMs?: number;
  model?: string;
  rawText?: string;
  reasoning?: unknown;
};
export type BrowseError = {
  uncertain?: boolean;
  paused?: boolean;
  reason?: string;
  status?: number;
  statusCode?: number;
  code?: string;
  cause?: { code?: string };
  name?: string;
  timedOut?: boolean;
  toolStallTripped?: boolean;
  auxModel?: string;
  chatMeta?: ChatMeta;
};
export function browseError(e: unknown): BrowseError {
  return e && typeof e === 'object' ? e : {};
}
export function messageOf(e: unknown) {
  return e && typeof e === 'object' && 'message' in e ? String(e.message ?? e) : String(e);
}
export function record(value: unknown): value is Fields {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}
declare global {
  var __qqCatStopNcm: (() => void) | undefined;
}
// 上游错误消息可能包含响应正文或模型原文，只记录可诊断的错误类别。
export function describeBrowseError(input: unknown) {
  const err = browseError(input);
  if (err instanceof SyntaxError) return '模型返回的 JSON 或决策无效';
  if (err?.uncertain) return '发送结果待确认，已暂停自动重发';
  if (err?.paused) return '触发风控，已暂停';
  if (err?.reason === 'auth_unavailable') return '空间凭据不可用';
  if (err?.reason === 'cookie_expired') return '空间凭据已过期';
  if (err?.reason === 'network_error') return '网络连接失败';
  if (err?.reason === 'daily_limit') return '今日互动已达上限';
  const status = String(err?.status ?? err?.statusCode ?? '');
  if (/^[45]\d\d$/.test(status)) return `HTTP ${status}`;
  const code = err?.code || err?.cause?.code || '';
  if (
    ['TimeoutError', 'AbortError'].includes(err?.name || '') ||
    err?.timedOut ||
    err?.toolStallTripped ||
    /^(?:ETIMEDOUT|UND_ERR_.*_TIMEOUT)$/.test(code)
  )
    return '请求超时';
  if (/^(?:ECONN|ENOTFOUND|EAI_AGAIN|UND_ERR_SOCKET|NETWORK_ERROR)/.test(code)) return '网络连接失败';
  return '调用异常';
}
