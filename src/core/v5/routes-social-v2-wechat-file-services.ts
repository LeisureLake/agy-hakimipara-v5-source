import { validateRouteSessionTarget } from '../platform-key.js';
import type { Fields, Response, Tools } from '../contracts/http.js';
import { recordReplySuccess } from '../reply-completion.js';
import type { normalizeBiliConfig } from '../bili-client.js';
import type { extractVideoFromSocialUrl } from './public-video.js';

export function reserveGroupImageQuotaSync(
  ctx: FileContext,
  kind: string,
  id: Id,
  key: string,
  hasAt = false,
) {
  if (kind !== 'group') return { allowed: true, committed: false, reservation: null };
  if (hasAt) {
    const preAt = ctx.botPermissions.evaluate({
      action: 'atMention',
      actorRole: 'autonomous',
      groupId: String(id),
      sessionKey: key,
      atCount: 1,
      commit: false,
    });
    if (!preAt.allowed) return { allowed: false, reason: preAt.reason, committed: false, reservation: null };
  }
  const pImg = ctx.botPermissions.evaluate({
    action: 'sendImage',
    actorRole: 'autonomous',
    groupId: String(id),
    sessionKey: key,
    commit: true,
  });
  if (!pImg.allowed) return { allowed: false, reason: pImg.reason, committed: false, reservation: null };
  if (hasAt)
    ctx.botPermissions.evaluate({
      action: 'atMention',
      actorRole: 'autonomous',
      groupId: String(id),
      sessionKey: key,
      atCount: 1,
      commit: true,
    });
  return { allowed: true, committed: true, reservation: pImg.reservation || null };
}

type Id = string | number;

export type RouteError = Error & {
  httpStatus?: number;
  statusCode?: number;
  code?: string;
  _notSentOverWs?: boolean;
  title?: string;
  author?: string;
  durationSec?: number;
};

export type FileTools = Tools<Body> & {
  reserveGroupImageQuotaSync: typeof reserveGroupImageQuotaSync;
  res?: Response | null;
};

type Session = Parameters<typeof recordReplySuccess>[0] & {
  recentMessages: Fields[];
  unread: Fields[];
  wakeConfig: Fields & { noActionCount: number };
};

type Permission = ReturnType<typeof import('../bot-permissions.js').createBotPermissionsManager>;

type Resolver = NonNullable<Parameters<typeof validateRouteSessionTarget>[2]>;

interface VideoActions {
  sendExtractedVideoV2(key: string, videoFilePath: string, options?: {
    replyToMessageId?: Id | null | undefined;
    atUserId?: Id | null | undefined;
    inlineOnCurrentChain?: boolean;
    customDelayMs?: number | null;
    ai?: boolean;
    caption?: string;
  }): Promise<{ messageId: Id | null; bytes: number }>;
}

type Probes = NonNullable<Parameters<typeof extractVideoFromSocialUrl>[1]>;

export interface FileContext extends Resolver, VideoActions {
  sendBiliDigestForwardV2(key: string, opts: Fields): Promise<Fields>;
  ROOT: string;
  STATE_DIR: string;
  currentMode: string;
  cfg: Fields &
    import('../imagegen-guard.js').ImageOwnerConfig & {
      workspaceTitle?: string;
      agy?: Fields;
      wechat?: { whaleWebhook?: { managedLauncher?: Fields } };
      socialV2?: { voice?: { ffmpegPath?: string }; context?: Fields };
    };
  socialV2: { conversations: Map<string, Session>; paused: boolean };
  state: { sessions: Record<string, string> };
  getSocialV2State(key: string): Session;
  agentTokenOk(key: string, token: string): boolean;
  v2SessionAllowed(key: string): boolean;
  v2ToolEnabled(flag: string): boolean;
  shouldAuditKey?(key: string): boolean;
  modeAllowed(key: string, kind: string, id: Id, cfg: object, mode: string, platform: string): boolean;
  shouldBlockSilentReply(key: string): boolean;
  hasKnownTokenFragment(text: string): boolean;
  redactKnownTokensOnly(text: string): string;
  botPermissions: Permission;
  refImageStore?: Pick<ReturnType<typeof import('../ref-image-lib.js').createRefImageStore>, 'imagegenGuard'>;
  isOwnerSession?(key: string): boolean;
  isOwnerAgentToken?(token: string): boolean;
  isOwnerChatSessionKey?(key: string): boolean;
  recordSentMessagesV2(key: string, messages: string[]): void;
  requestedReadThroughSeqV2(st: Session, body: Fields, strict: boolean): number | null;
  acknowledgeMessagesV2(st: Session, seq: number | null): number;
  isSleepingConfigV2(cfg: unknown): boolean;
  preSleepWaitBlockedV2(st: Session, key: string): boolean;
  ensureWakeableV2(st: Session, opts: { key: string }): void;
  cancelReplyCheckV2(key: string): void;
  saveSocialV2State(opts: { key: string }): void;
  markReadCalledKeys: Set<string>;
  sendToolSucceededSessions: Set<string>;
  assertGroupMember(groupId: Id, userId: Id, platform: string): Promise<string | null>;
  resolveReplyTargetV2(
    st: Session,
    kind: string,
    id: Id,
    target: Id,
  ): Promise<(Fields & { messageId?: Id }) | null>;
  normalizeBiliConfig?: typeof normalizeBiliConfig;
  biliClient: ReturnType<typeof import('../bili-client.js').createBiliClient>;
  enforceDigestTurnIntent?: boolean;
  activeTurnReadOnlyLeases?: Map<string, Fields & { expiresAt?: number }>;
  whaleWechatAdapter?: {
    isTransportReady(): boolean;
    enqueueFileSend(key: string, path: string, opts: Fields): Promise<Fields & { bytes: number }>;
    enqueueAsyncTextMessage(key: string, text: string, opts?: Fields): Fields;
  };
  captureSendGuard(key: string, opts: Fields): () => void;
  getSelfDisplayName?(): string;
  socialVideoFetchFn?: Probes['fetchFn'];
  socialVideoLookupFn?: Probes['lookupFn'];
  publicVideoResolver?: Probes['resolver'];
  appendActivity(line: string): void;
  log(message: string, ...details: unknown[]): void;
}

export type Body = Fields & { atUserId?: Id | null; replyToMessageId?: Id | null };

export type Quota = {
  allowed: boolean;
  committed: boolean;
  reservation: Exclude<NonNullable<Parameters<Permission['releaseImageQuota']>[0]>['reservation'], undefined>;
  reason?: string | undefined;
};
