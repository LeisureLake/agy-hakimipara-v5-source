export type Signal = AbortSignal | null;
export interface JobResult {
  status: number;
  stderr: string;
  aborted?: boolean;
}
export interface FfmpegOptions {
  ffmpegPath?: string;
  signal?: Signal;
  deadlineMs?: number;
  timeoutMs?: number;
}
export interface HeadTail extends FfmpegOptions {
  inputPath?: string;
  tailStartSec?: number;
  segmentSec?: number;
  outPath?: string;
  maxBytes?: number;
}
export interface ClipResult {
  ok: boolean;
  buffer: Buffer | null;
  aborted?: boolean;
  budgetExhausted?: boolean;
}
export interface CacheEntry {
  key?: string;
  contentHash?: string;
  clipMode?: string;
  durationSec?: number;
  filePath?: string;
  mimeType?: string;
  bytes?: number;
  transcoded?: boolean;
  createdAt?: number;
  fileCreatedAt?: number;
  fileExpiresAt?: number;
  lastWatchedAt?: number;
  noteExpiresAt?: number;
  expiresAt?: number;
  watchCount?: number;
  watchNote?: string;
  noteUpdatedAt?: number;
  watchedBySessions?: Record<string, number>;
  messageRefs?: string[];
}
export interface Snapshot {
  entries: Record<string, CacheEntry>;
  messageIndex: Record<string, string[]>;
}
export interface Memo {
  cacheFile: string;
  mtimeMs: number;
  size: number;
  nextExpiryAt: number;
  filePaths: string[];
  snapshot: Snapshot | null;
}
export interface Retention {
  noteTtlMs?: number | undefined;
  fileTtlMs?: number | undefined;
  nowMs?: number | undefined;
}
export interface CacheOptions extends Retention {
  stateDir: string;
}
export interface Reference extends Retention {
  stateDir?: string;
  sessionKey?: string;
  messageId?: string | number;
}
export interface Lookup extends Reference {
  expectedCount?: number;
  isOwner?: boolean;
  forceRewatch?: boolean;
  groupFullMaxSec?: number;
  ownerFullMaxSec?: number;
  targetMaxBytes?: number;
}
export interface Hit extends Lookup {
  videoKey: string;
  entry: CacheEntry | null | undefined;
  cacheObj?: Snapshot | null;
}
export interface Note extends Reference {
  videoKey?: string;
  note?: string;
}
export interface LocalVideo extends FfmpegOptions, Lookup {
  buffer?: Buffer;
  sourceFilePath?: string;
  cacheDir?: string;
  durationSec?: number;
  groupHeadTailSec?: number;
  ownerHeadTailSec?: number;
  minTranscodeBudgetMs?: number;
}
export interface NativeMedia extends FfmpegOptions {
  buffer?: Buffer;
  cacheDir?: string;
  maxSeconds?: number;
  maxBytes?: number;
  maxHeight?: number;
  fps?: number;
  startSec?: number;
}
export interface Grid extends FfmpegOptions {
  buffer: Buffer;
  tileWidth?: number;
}
