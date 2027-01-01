import type { sessionSendConfig } from '../send-limits.js';
import type { buildProviderMemoryBlock } from '../owner-context.js';
import type { formatForwardResponse } from '../forward.js';
import type { isQqFaceEnabled } from '../qq-faces.js';
import type { prepareLocalVideoWithCache } from '../native-media.js';
import type { Request, Response, Fields, Tools } from '../contracts/http.js';
import type { Entry } from '../slang-learner.js';
import type { FileContext } from './routes-social-v2-wechat-file-services.js';

export type InspectCall = InspectTools & { ctx: InspectContext; req: Request; res: Response; url: URL };
export type Id = number | string;
export type RouteError = Error & {
  sent?: Fields[];
  code?: string;
  _notSentOverWs?: boolean;
  statusCode?: number;
};
export type Body = Partial<
  Record<'date' | 'start' | 'end' | 'activity' | 'scene' | 'outfit' | 'outfitNote' | 'props' | 'withWhom' | 'mood' | 'reason', string>
> &
  Fields & {
    extra?: Fields;
    newExtra?: Fields & { expiresAtMs?: number; interactionCount?: number };
    purpose?: string;
    level?: string;
    category?: string;
    messageId?: Id;
    replyToMessageId?: Id;
    atUserId?: Id;
    messages?: string[];
  };
export type InspectTools = Tools<Body> & { closedAgentMedia?: boolean };
export type Forward = ReturnType<typeof formatForwardResponse>['messages'][number] & { mediaMessageId?: string };
export type Media = {
  kind: string;
  summary?: string;
  type?: string;
  file?: string;
  url?: string;
  [key: string]: unknown;
};
export type Message = Fields & {
  seq: number;
  plain?: string;
  time?: number;
  messageId?: Id;
  forwardIds?: string[];
  media?: Media[];
};
export type Session = {
  lastActionAt: number;
  lastAiReplyAt: number;
  lastIncomingAt: number;
  lastUnreadSeq: number;
  sendTimes: number[];
  recentMessages: Message[];
  unread: Message[];
  pendingWakeFirstAt: number;
  pendingWakeDeadlineAt: number;
  pendingWakeImmediateDeadlineAt: number;
  pendingWakeTimer: NodeJS.Timeout | null;
  pendingWakeReason: string | null;
  pendingDirectSender: string;
  preSleepWaitAccumMs: number;
  preSleepWaitObservedAt: number;
  preSleepWaitSatisfiedAt: number;
  activeTopics: Fields[];
  pendingThoughts: (Fields & { expiresAt?: number })[];
  memberImpressions: Record<string, Fields>;
};
export type Members = Fields[] | { data: Fields[] };
export type MemberResponse = Members | { data: Members };
export type Bot = {
  isConnected: boolean;
  requestViaHttp(action: string, payload: Fields): Promise<MemberResponse>;
  raw(method: string, params: Fields): Promise<Parameters<typeof formatForwardResponse>[0]>;
  request(action: string, payload: Fields): Promise<MemberResponse>;
  call(action: string, payload: Fields, opts: Fields): Promise<Fields & { data?: Fields }>;
};
export type InspectConfig = Parameters<typeof isQqFaceEnabled>[0] &
  Parameters<typeof sessionSendConfig>[0] &
  Fields & {
    ownerQQ?: Id;
    slang?: Fields;
    socialV2?: Fields & {
      wake?: Fields;
      wait?: Fields;
      context?: Fields;
      feedback?: Fields;
      memoryV2?: Fields;
    };
  };
export type SessionKey = (key: string) => boolean;
export interface InspectContext extends Pick<
  FileContext,
  | 'currentMode'
  | 'STATE_DIR'
  | 'botPermissions'
  | 'hasKnownTokenFragment'
  | 'v2ToolEnabled'
  | 'shouldBlockSilentReply'
  | 'shouldAuditKey'
  | 'v2SessionAllowed'
  | 'isOwnerChatSessionKey'
  | 'isWechatKey'
  | 'resolveSessionPlatform'
  | 'modeAllowed'
  | 'appendActivity'
  | 'log'
  | 'redactKnownTokensOnly'
  | 'cancelReplyCheckV2'
> {
  cfg: InspectConfig;
  socialV2: { paused: boolean; conversations: Map<string, Session> };
  getSocialV2State(key: string): Session;
  canonicalV2Key(key: string): string | null;
  isOwnerSessionKey?: SessionKey;
  isOwnerAgentToken?(token: unknown): boolean;
  agentTokenOk(key: string, token: unknown): boolean;
  allowSlangSubmit: SessionKey;
  allowed(kind: string, id: Id, cfg: InspectConfig, platform: string): boolean;
  api: { getLiveStatus(): { backend?: string } };
  isAgyBackend: boolean;
  activeWaits: Map<string, number>;
  ACTIVE_WAIT_LEASE_MS: number;
  sleep(ms: number): Promise<void>;
  suggestQuietMsV2(st: Session): number;
  saveSocialV2State(opts?: Fields): void;
  preSleepWaitBlockedV2(st: Session, key: string): boolean;
  readThroughSeqV2(st: Session): number;
  noteModelMessagesV2(st: Session, messages: Message[]): void;
  feedbackTimes: Map<string, number[]>;
  FEEDBACK_FILE: string;
  TOOL_LOG_FILE: string;
  readToolLog(limit: number): unknown[];
  readFeedbackEntries(): unknown[];
  appendFeedbackEntry: { (entry: Fields): void; async?(entry: Fields): Promise<void> };
  atomicWriteJson(path: string, data: unknown): void;
  bot: Bot;
  getBotForKey(key: string): Bot;
  seenForwardIds: Map<string, Set<string>>;
  forwardMediaRefs: Map<string, Map<string, { media: Media; until: number }>>;
  forwardMediaKey(item: Fields): string;
  rememberForwardMedia(key: string, msgs: Forward[]): void;
  messageMediaStore: Map<string, Map<string, Media[]>>;
  findMessageMedia(key: string, id: Id): Media[];
  MAX_MEDIA_COUNT: number;
  MAX_MEDIA_STORE_PER_KEY: number;
  resolveReplyInfo(kind: string, id: Id, msgId: Id, self: Id | null, platform: string): Promise<Message | null>;
  resolveReplyTargetV2(st: Session, kind: string, id: Id, target: Id, platform: string): Promise<Message | null>;
  fetchMediaData(items: Media[], opts: Fields): Promise<(Media & { mimeType?: string; data?: string; index: number })[]>;
  fetchOneBotAvBuffer(item: Media, opts: Fields): Promise<{ bytes?: number; error?: string; buffer?: Buffer; aborted?: boolean; mimeType?: string }>;
  now?(): number;
  agentMemberView(members: Fields[], token: boolean): unknown;
  sqliteMemory: {
    addFact(input: Fields): { id?: number; ok: boolean };
    upsertProfile(input: Fields): void;
  };
  embedSingleFactQuietly(id: number, text: string): Promise<unknown>;
  appendMemoryV2(st: Session, category: string, content: string, extra: Fields): void;
  formatMemoryV2(st: Session): string;
  ownerContext?: {
    isTargetKey(key: string): boolean;
    getLatestContext(key: string): Parameters<typeof buildProviderMemoryBlock>[0];
  };
  slangEntries: Entry[];
  confirmedSlangListV2(key: string, opts: Fields): Entry[];
  publicSlangEntry(entry: Entry): object;
  saveSlangStore(): void;
  maybeQueueSlangResearch(entries: Entry[]): void;
  unquoteJsonString(text: string): string;
  getSelfAvatarThumbForSession(key: string, images: Media[], recent: unknown): Promise<{ data?: string } | null>;
  sendMessagesV2(key: string, messages: string[], delays: number[], reply?: Id | null, at?: Id | null): Promise<Fields[]>;
  recordSentMessagesV2(key: string, msgs: Fields[]): void;
  scheduleReplyCheckV2(key: string): void;
  agyDailySchedule?: ReturnType<typeof import('../agy-daily-schedule.js').createAgyDailySchedule>;
}
export type Prepared = Awaited<ReturnType<typeof prepareLocalVideoWithCache>> & {
  aborted?: boolean;
  budgetExhausted?: boolean;
  error?: string;
};
/** 多图同条消息紧凑内联原始字节总预算（78 KB raw ≈ 104 KB base64），留足余量防止触发 Antigravity 客户端 ~145 KB 截断落盘。 */
export const MULTI_IMAGE_INLINE_MCP_BYTES = 78 * 1024;

/**
 * 创建二代贴图、语音、长等待、工具日志、记忆、转发与媒体发送路由处理器。
 * @param {object} ctx - 共享桥接上下文
 */

export function resolveVideoCallerIsOwner(ctx: InspectContext, sessionKey: string, agentToken: unknown) {
  if (!agentToken && ctx.currentMode !== 'reserved2') return true;
  if (agentToken && typeof ctx.isOwnerAgentToken === 'function' && ctx.isOwnerAgentToken(agentToken)) return true;
  if (typeof ctx.isOwnerChatSessionKey === 'function' && ctx.isOwnerChatSessionKey(sessionKey)) return true;
  if (typeof ctx.isOwnerSessionKey === 'function' && ctx.isOwnerSessionKey(sessionKey)) return true;
  return false;
}

export function expandForwardScopeKeys(ctx: InspectContext, rawKey: string, targetKey = '') {
  const seeds = [
    String(rawKey || '').trim(),
    String(targetKey || '').trim(),
    typeof ctx?.canonicalV2Key === 'function' ? String(ctx.canonicalV2Key(rawKey) || '').trim() : '',
    targetKey && typeof ctx?.canonicalV2Key === 'function' ? String(ctx.canonicalV2Key(targetKey) || '').trim() : '',
  ].filter(Boolean);
  const out = new Set(seeds);
  for (const k of seeds) {
    if (/^(?:group|private):/i.test(k)) {
      out.add(`qq:${k}`);
    } else if (/^qq:(?:group|private):/i.test(k)) {
      out.add(k.slice(3));
    }
  }
  return [...out];
}
export function limitMcpWait(backend: unknown, ms: number) {
  return ['client-ls', 'agy-cli'].includes(String(backend)) ? Math.min(ms, 150_000) : ms;
}

/** Only an authorized QQ route can fall back to verified network or archived media. */
export async function resolveMessageImages(ctx:Pick<InspectContext,'findMessageMedia'|'resolveReplyInfo'>,
  key:string,kind:string,id:Id,ref:Id) {
  const local=ctx.findMessageMedia(key,ref);
  if(local?.length)return local;
  if (!/^(?:qq:)?(?:private|group):[1-9]\d*$/.test(key) || !/^-?[1-9]\d*$/.test(String(ref)) ||
      typeof ctx.resolveReplyInfo!=='function') return [];
  const reply=await ctx.resolveReplyInfo(kind,id,ref,null,'qq');
  return reply?.media??[];
}
