export type Id = string | number;

export type BoolFn = (key: string) => boolean;

export type TextFn = (key: string) => string;

export type ResolveRole = (key: string) => string | null;

export interface RoleState {
  role?: string | null;
}

export interface Persona {
  resolveSessionRole?: ResolveRole | null | undefined;
  readRoleState?: (() => RoleState) | null;
  ownerContext?: { isTargetKey?: BoolFn } | null | undefined;
}

export type Owner = { ownerQq?: Id; ownerWechatId?: Id };

export interface PetMessage {
  seq?: number;
  text?: string;
  plain?: string;
  sender?: string;
  userId?: Id | null;
  isOwner?: boolean;
  isSelf?: boolean;
  time?: number;
  ts?: number;
  timestamp?: number;
}

export interface Social {
  conversations: Map<string, { recentMessages?: PetMessage[] }>;
}

export interface DialogOptions extends Owner {
  identity?: string[] | undefined;
  socialV2?: Social;
  currentKey?: string;
  isOwnerPrivateSessionKey?: BoolFn | null | undefined;
  resolveChannelPersona?: TextFn | null;
  sanitize?: TextFn;
  maxPerChannel?: number;
  maxTotal?: number;
  maxChars?: number;
  maxAgeMs?: number;
  nowMs?: number;
}

export interface PetState {
  lastUnreadSeq?: number;
  lastIncomingAt?: number;
  lastAiReplyAt?: number;
  recentMessages: PetMessage[];
}

export interface CompanionContext {
  circadian?: { phase: string };
  moodKey?: string;
  moodLabel?: string;
  valence?: number;
  arousal?: number;
}

export type Bubble = { id: string; sender: string; channel: string; text: string; emotion: string; ts: number };

export type Launch = (port: number) => string;

export interface AgentApi {
  sessions: {
    create(request: { sessionId: string; agentPreset: string }): Promise<unknown>;
    prompt(request: {
      sessionId: string;
      mode: 'queue';
      content: { type: 'text'; text: string }[];
      promptPreview: string;
    }): Promise<{ result?: { ok?: boolean; error?: { message?: string } } }>;
  };
  events: { follow?(sid: string): void };
  checkAndRotateIfNeeded?(sid: string): unknown;
  stopSessionWork?(sid: string): unknown;
}

export interface PetSqlite {
  recordEvent(event: {
    scope: string;
    userId: Id;
    nickname: string;
    text: string;
    isSelf: boolean;
    isDirectToBot?: boolean;
    ts: number;
  }): unknown;
  buildPromptInjection(input: {
    scope: string;
    query: string;
    speakerId: string;
    ownerInterop: Owner | null;
    maxChars: number;
    recordTrace: boolean;
  }): string;
  applyRoleBondTagsForSession?(session: string, text: string, opts: { roleName: string }): unknown;
}
