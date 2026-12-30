import type { Send } from './http.js';
import type { Request, Fields } from './http.js';
import type { WakeContext, Body as WakeBody } from './social-v2-wake-and-wait-contracts.js';
import type { evaluateStickerTurnGate } from '../sticker-lib.js';
import type { evaluateKaomojiTurnGate } from '../kaomoji-lib.js';
import type { InspectContext } from '../v5/inspect-contracts.js';
import type { MediaContext } from './social-v2-media-contracts.js';
import type { createSocialV2RouteHelpers } from '../v5/session-presets.js';

export type Id = string | number;

export type Sent = string[] & {
  messageIds?: (Id | null)[];
  tailScheduled?: boolean;
  queuedTailCount?: number;
};

export type RouteError = Error & { sent?: Sent; code?: string; statusCode?: number };

export type Body = WakeBody & {
  affectionTarget?: string;
  affectionFriendlyBanter?: boolean;
  atUserId?: Id;
  replyToMessageId?: Id;
  messages?: string[];
  gapMs?: number;
  gaps?: number[];
};

type Session = ReturnType<WakeContext['getSocialV2State']> &
  Parameters<typeof evaluateStickerTurnGate>[0] &
  NonNullable<Parameters<typeof evaluateKaomojiTurnGate>[0]> & { lastAutoStickerId?: string };

type SendSettings = ReturnType<typeof import('../send-limits.js').sessionSendConfig>;
type SendCallbacks = {
  onFirstBubbleSent?(at: number): void;
  onTextAck?(index: number, visible: string, id: string | null): void;
  forwardMode?: string;
  returnAfterFirst?: boolean;
  afterTail?(): Promise<unknown> | void;
  onTailFinish?(): Promise<unknown> | void;
  onTailBubbleSent?(message: string, id: string | null, index: number): Promise<unknown> | void;
  onTailBubbleFailed?(reason: unknown, message: string, index: number): Promise<unknown> | void;
};

interface Sender {
  computeGapsV2(messages: string[], mode: string, gap: number | undefined, gaps: number[] | undefined, settings: SendSettings): number[];
  sendMessagesV2(key: string, messages: string[], delays: number[], replyId?: Id | null, atId?: Id | null, options?: SendCallbacks | null): Promise<Sent>;
}

type Memory = ReturnType<typeof import('../memory-sqlite.js').createSqliteMemoryEngine>;

export type CoreContext = {
  getSocialV2State(key: string): Session;
  cfg: {
    slang?: Fields & { injectMax?: number };
    socialV2?: { kaomoji?: NonNullable<Parameters<typeof evaluateKaomojiTurnGate>[1]> };
  };
  canonicalV2Key(key: string): string;
  scheduleReplyCheckV2(key: string): void;
  ownerContext: ReturnType<typeof import('../owner-context.js').createOwnerContext>;
  sqliteMemory: Pick<
    Memory,
    | 'searchHistory'
    | 'listHistoryPage'
    | 'getHistoryContext'
    | 'applyAffectionDelta'
    | 'applyRoleBondTagsForSession'
  >;
  recordSentMessagesV2(key: string, messages: Sent): void;
  readRoleState(): Fields;
  currentRoleHint(key: string): string;
  currentRoleHintV2(key: string): string;
  formatParticipationV2(st: Fields, key: string): string;
  selfIdentityTextV2(key: string): string;
  replyTimingV2(st: Session): Fields;
  extractContextQueryV2?(st: Session): string;
  resolveAgentTokenIdentity?(token: unknown): { key?: string } | null;
  onOwnerRawSleepTagV2?(key: string): void;
  findCjkSpaceWarning(messages: string[]): unknown;
  findSplitBoundaryWarning(messages: string[]): unknown;
} & WakeContext &
  Sender &
  Pick<
    InspectContext,
    | 'confirmedSlangListV2'
    | 'formatMemoryV2'
    | 'hasKnownTokenFragment'
    | 'noteModelMessagesV2'
    | 'resolveReplyTargetV2'
    | 'slangEntries'
  > &
  Pick<
    MediaContext,
    | 'getVisibleStickerEntries'
    | 'refImageStore'
    | 'sendStickerV2'
    | 'speakVoiceV2'
    | 'stickerEnabled'
    | 'stickerEntries'
    | 'syncStickerLibrary'
    | 'voiceCfg'
    | 'voiceLibrary'
  >;

export interface SocialV2CoreRoutesInputs {
  url: URL;
  sendJson: Send;
  req: Request;
  ctx: CoreContext;
  readBody: (options?: { maxBytes: number }) => Promise<Body>;
  resolveAffectionTargetFromSession: ReturnType<
    typeof createSocialV2RouteHelpers
  >['resolveAffectionTargetFromSession'];
}
