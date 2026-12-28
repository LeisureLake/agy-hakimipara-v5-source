import type { PollConfig } from '../bili-client.js';
import type { createReminderStore } from '../reminders.js';
import type { createBiliPollRuntime } from './bili-poll-runtime.js';
import type { Bot, Health } from './v5-onebot-health-watch.js';
import type { buildBoundGroupMemberBiliMemoryBlock } from '../bili-client.js';

type ReminderStore = ReturnType<typeof createReminderStore>;
export type Reminder = NonNullable<ReturnType<ReminderStore['get']>>;
type Poll = ReturnType<typeof createBiliPollRuntime>;
export type Delivery = {
  ok?: boolean;
  queued?: boolean;
  retried?: boolean;
  skipped?: boolean;
  deliveryState?: string;
  reason?: string;
  error?: string;
};
type Peer = { groups: Set<string>; friends: Set<string> };
type StyleMessage = { sender?: string; text?: string; isSelf?: boolean };
export type RoamVideo = {
  title: string;
  bvid: string;
  url: string;
  coverUrl: string;
  aid?: number;
  durationText: string;
  desc?: string;
  owner?: { name: string };
  subtitle?: { lan?: string; lanDoc?: string; lines: string[] };
  comments?: { like: number; uname: string; message: string }[];
};
export type Scheduler = {
  cfg: {
    agy?: { backendMode?: string };
    socialV2?: {
      enabled?: boolean;
      agentPreset?: string;
      fastPath?: { enabled?: boolean };
      voice?: { tts?: { enabled?: boolean } };
      memoryV2?: { enabled?: boolean };
    };
    agentPreset?: string;
    role?: { injectEveryNWakes?: number };
    ownerQQ?: string;
    bilibili?: unknown;
    onebot?: { silenceWarnMs?: number; httpUrl?: string; mode?: string; preset?: string };
  };
  api: {
    getLiveStatus?(): { backend?: string };
    checkAndRotateIfNeeded?(sid: string): { rotated: boolean; reason?: string };
    getSessionContextStats?(sid: string): { conversationId?: string } | null;
    events: { follow?(sid: string): void };
    sessions: {
      create(opts: { sessionId: string; agentPreset: string }): Promise<unknown>;
      prompt(opts: {
        sessionId: string;
        mode: 'queue';
        content: { type: 'text'; text: string }[];
        incomingBiliDmMid?: string;
        promptPreview?: string;
      }): Promise<{ result?: { ok: boolean } }>;
    };
  };
  isAgyBackend: boolean;
  socialV2: { paused: boolean; conversations: ReadonlyMap<string, { recentMessages: StyleMessage[] }> };
  sqliteMemory: NonNullable<Parameters<typeof buildBoundGroupMemberBiliMemoryBlock>[0]> & {
    listMemberEvents(opts: { groupId: string; limit: number }): {
      scope?: string;
      nickname?: string;
      user_id?: string | number;
      is_self?: boolean;
      text?: string;
    }[];
  };
  biliRuntime: {
    sessionTokens: Map<string, string>;
    roamBusy: boolean;
    wakeCounter: Map<string, number>;
    activeTurns: Map<string, number | { count: number; updatedAt: number }>;
    activeRoamTurns?: Map<string, { bvid: string; url: string; expiresAt: number }>;
    pendingRoamCovers?: Map<string, { bvid: string; imageUrl: string; expiresAt: number }>;
  };
  biliClient: {
    runSilentRoamPick(cfg: PollConfig, opts: { force: boolean }): Promise<{ triggered: boolean; video?: RoamVideo; keyword?: string }>;
    hasCommentedVideo(id: string): boolean;
    getCommentQuotaStatus(limit?: number): { remaining: number; limit: number; used: number };
  };
  companionState: {
    recordRealActivity(opts: { activity: string; source: string }): void;
    nudgeMood(opts: { dValence: number; dArousal: number; reason: string; source: string }): void;
  };
  sharedMemory: {
    buildPromptInjection(opts: { isOwnerSession: boolean; isGroupSession: boolean }): string;
  };
  reminderStore: Pick<ReminderStore, 'get' | 'claimDue' | 'ackDue' | 'releaseDue'>;
  onebotHealth: Health;
  qqEntityIds: Peer;
  wechatEntityIds: Peer;
  pendingCarryoverReasons: Map<string, string>;
  getBot(): Bot | null;
  getDshReady(): boolean;
  getCurrentMode(): string;
  getSelfUserId(): string;
  getSelfDisplayName(): string;
  rememberAgentToken(key: string, value: string): void;
  recordBiliCommentTarget: Poll['recordBiliCommentTarget'];
  runBiliPollTickImpl: Poll['runBiliPollTickImpl'];
  scheduleBiliWatchImpl: Poll['scheduleBiliWatch'];
  isSessionAllowedInCurrentMode(key: string): boolean;
  getSocialV2State(key: string): { agentToken: string };
  buildV2TargetTokenHeader(key: string, token: string): string;
  deliverPrompt(
    key: string,
    prompt: string,
    opts: { silent: boolean; promptPreview: string; noOfflineQueue?: boolean; beforeDispatch(): boolean },
  ): Promise<Delivery | null>;
  resolvePresetName(name: string): string | null;
  currentRoleHintV2(): string;
  isOwnerBiliSessionKey(k: string): boolean;
  ensureChatModel(sid: string): Promise<unknown>;
  v2ToolEnabled(tool: string): boolean;
  resolveSessionRole(key: string): string | null;
  roleForWake(key: string): { full: boolean; text: string };
  currentRoleHint(key: string): string;
  selfIdentityTextV2(key: string): string;
  noteReceiveHealth(good: boolean, source: string): void;
  activeTurnReadOnlyLeases?: Map<string, unknown> | null;
  canonicalV2Key?: ((key: string) => string | null) | null;
  ownerContext?: { isTargetKey?(key: string): boolean } | null;
  appendActivity(s: string): void;
  log(...args: unknown[]): void;
};
