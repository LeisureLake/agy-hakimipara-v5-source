import type { Fields } from './http.js';

type Id = string | number;

export type PresetOptions = { slang?: Fields; maxConcurrentTurns?: unknown };

export interface Preset extends PresetOptions {
  id?: string;
  name?: string | undefined;
  savedAt?: number;
  socialV2?: Social;
}

export interface Social extends Fields {
  wake?: Fields;
  proactive?: Fields;
  media?: Fields & { generatedImageArchive?: Fields };
  sticker?: Fields & { collect?: Fields };
  context?: Fields & { longMessageFold?: Fields };
  voice?: Fields & { tts?: Fields };
  smartChime?: Fields;
  repeatChain?: Fields;
  longForward?: Fields;
  groupWelcome?: Fields;
  customPresets?: Preset[];
  customPreset?: Preset | null;
  activePreset?: string;
}

export interface RootConfig extends Fields {
  socialV2?: Social;
  slang?: Fields;
  agy?: Fields;
  wechat?: Fields;
}

export interface Override extends Fields {
  preset?: string;
  participationHintEnabled?: boolean;
  proactiveHintEnabled?: boolean;
  maxWakePerHour?: number;
  probability?: number;
}

export type Session = {
  lastAiReplyAt?: number;
  wakeConfig?: Fields & { triggers?: Fields };
  recentMessages?: Fields[];
  lastReadThroughSeq?: number;
  unread?: Fields[];
};

export interface HelperContext {
  ROOT: string;
  cfg: RootConfig;
  currentMode: string;
  socialV2?: { conversations: ReadonlyMap<string, Session> };
  selfUserId: Id;
  selfDisplayName: string;
  readConfigObject(file: string): RootConfig;
  atomicWriteJson(file: string, cfg: RootConfig): void;
  log(message: string): void;
  canonicalV2Key?(key: string): string | null;
  refreshAllDefaultWakeConfigsV2?(): void;
  cancelProactiveCheckV2?(key: string): void;
  syncProactiveTimersV2?(): void;
  scheduleOwnerProactiveV2?(key: string, opts: { reschedule: boolean }): void;
  resolveSessionPromptHintsV2?(key: string): {
    participationHintEnabled: boolean;
    proactiveHintEnabled: boolean;
    override?: Override | null;
    global?: Fields;
  };
  isOwnerUser?(uid: string, platform: string): boolean;
  resolveSessionRole?(key: string): string | null;
  resolveOwnerWechatUid?(): string;
  readThroughSeqV2?(st: Session): number;
  api?: { setMaxConcurrentTurns?(turns: number): void };
  silenceJudge?: { updateConfig(v: Fields): Fields };
  sqliteMemory?: { listProfiles(opts: { groupId: Id; limit: number }): Fields[] };
}
