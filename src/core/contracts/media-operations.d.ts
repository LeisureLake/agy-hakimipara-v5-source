import type { Sticker } from '../sticker-lib.js';
import type { Fields } from './http.js';
import type { Media } from '../v5/inspect-contracts.js';

type Id = string | number;
type MessageReceipt = { messageId: Id | null };
type DeliveryTarget = {
  replyToMessageId?: Id | null | undefined;
  atUserId?: Id | null | undefined;
  inlineOnCurrentChain?: boolean;
  customDelayMs?: number | null;
};
type GeneratedImage = DeliveryTarget & {
  previewOnly?: boolean;
  requesterUserIds?: Id[];
  imageTaskId?: string;
  resendAuth?: { enabled?: boolean; requesterUserIds?: Id[]; isOwner?: boolean; now?: number };
};
type WebImage = DeliveryTarget & { imageUrl?: string; fallbackUrl?: string; caption?: string };
type CollectionInput = {
  checkLearning?: () => void;
  messageId?: unknown;
  imageUrl?: string;
  fallbackUrl?: string;
  imageIndex?: number;
  compress?: boolean;
  maxEdge?: number;
  tags?: string[];
  remark?: string;
  usage?: string;
};
type CollectionReceipt = {
  learningSkipped?: boolean;
  emojiId: string;
  entry: Sticker | null;
  remark: string;
  compressed: boolean;
  compressNote: string;
  via: string;
  deduplicated?: boolean;
  duplicateOf?: string;
  matchReason?: string;
  matchDistance?: number;
};
interface StickerOperations {
  stickerEnabled(): boolean;
  syncStickerLibrary(force?: boolean): Promise<{ entries: Sticker[]; syncedAt: number; fromCache: boolean; via?: string } | null>;
  getVisibleStickerEntries(entries?: Sticker[], key?: string): Sticker[];
  getStickerImageData(id: string, key?: string): Promise<Sticker>;
  readStickerImageBuffer(entry: Sticker): Promise<{ buffer: Buffer }>;
  sendStickerV2(key: string, ref: string, options?: DeliveryTarget): Promise<MessageReceipt & { entry: (Sticker & { desc: string; localNote: string }) | null }>;
  applyStickerNoteV2(id: string, note?: string, tags?: string[] | string, usage?: string, key?: string): Sticker | null;
  setStickerRemarkV2(id: string, remark: string, key?: string): Promise<Sticker | null>;
  collectStickerV2(key: string, input: CollectionInput): Promise<CollectionReceipt>;
}

type VoiceFile = { path: string; via: string; resolvedFrom: string };
type VoiceSettings = {
  enabled: boolean;
  dir: string;
  maxSeconds: number;
  maxBytes: number;
  maxPerMinute: number;
  maxPerHour: number;
  defaultVolume: number;
  loudness: string;
};
type Audio = { volume?: number; normalize?: boolean; loudness?: string };
type VoiceCheck = { confirmed: boolean; duration: number | null } | null;
type VoiceReceipt = Partial<MessageReceipt> & { detail: string; audioProcessing?: string; warnings?: unknown[] };
type SpeechOptions = {
  instructions?: string;
  throughSeq?: number | null;
  signal?: AbortSignal | null;
  autoVoiceGuard?: { cancelled?: boolean; textFallbackCommitted?: boolean } | null;
  isAutoVoice?: boolean;
  onBeforeSend?: (() => unknown) | null;
};
interface VoiceOperations {
  voiceCfg(): VoiceSettings;
  voiceLibrary(): { name: string; bytes: number; mtimeMs: number }[];
  resolveVoicePathForOperator(input: string): VoiceFile;
  resolveVoicePathForV2(input: string): VoiceFile;
  voiceBudgetCommit(key: string, at?: number): void;
  VoiceRateLimitError: new (message: string) => Error & { readonly statusCode: number };
  verifyVoiceMessageSent(messageId: Id | null | undefined): Promise<VoiceCheck>;
  sendVoiceV2(key: string, path: string, options: { guard: boolean; audit: boolean; audio: Audio }): Promise<
    VoiceReceipt & { audioMode: string; volume: number; loudness: string | number | null }
  >;
  sendVoiceForV2(key: string, ref: string, options: { label: string; verify: boolean | null; readback: boolean; audio: Audio | null }): Promise<
    VoiceReceipt & { file: string; verification: VoiceCheck; readback: string | null }
  >;
  speakVoiceV2(key: string, text: string, options: SpeechOptions): Promise<Fields & { ok: boolean; deduplicated?: boolean }>;
}

/** Only the media capabilities exercised by the social endpoints belong here. */
export interface MediaOperations extends StickerOperations, VoiceOperations {
  checkImageBudget(key: string): string;
  resolveSelfAvatarPath(key?: string): string;
  sendSelfImageV2(key: string): Promise<MessageReceipt>;
  sendGeneratedImageV2(key: string, imagePath: string, options: GeneratedImage): Promise<MessageReceipt | { previewOnly: boolean; mimeType: string; data: string }>;
  sendWebImageV2(key: string, options: WebImage): Promise<MessageReceipt & { usedUrl: string; usedFallback: boolean; bytes: number }>;
  fetchMediaData(items: Media[], opts?: {sessionKey:string}): Promise<{ mimeType?: string; data?: string }[]>;
  toModelMedia(buffer: Buffer, mimeType: string, label: string): Promise<
    { ok: false; error: string } | { ok: true; mimeType: string; buffer: Buffer; note?: string }
  >;
}
