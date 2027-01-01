import type { Sticker } from '../sticker-lib.js';
export type Patch = { note?: string; tags?: string[]; usage?: string; noteScope?: string };
export type Id = string | number;
type Media = { kind: string; [key: string]: unknown };
type Payload = { buffer: Buffer };
export type Request = {
  checkLearning?: () => void;
  messageId?: unknown;
  seq?: Id;
  imageUrl?: string;
  fallbackUrl?: string;
  imageIndex?: number;
  compress?: boolean;
  maxEdge?: number;
  tags?: string[];
  remark?: string;
  usage?: string;
  forceDuplicate?: boolean;
  maxDistance?: number;
};
export type Result = {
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
type Batch = {
  files: { name: string; buffer: Buffer }[];
  pack: string;
  userStickersDir: string;
  existingEntries: Sticker[];
  ffmpegPath: string;
};
type Imported = { imported?: { id: string }[]; skipped?: { reason: string; duplicateOf?: string }[] };
type Config = {
  socialV2?: {
    sticker?: {
      collect?: { maxBytes?:number; gifMaxBytes?:number; maxEdge?:number; gifMaxEdge?:number; maxRemarkChars?: number; shareAcrossGroups?: boolean; dedupMaxDistance?: number };
    };
    voice?: { ffmpegPath?: string };
  };
  wechat?: { whaleWebhook?: { managedLauncher?: { installDir?: string } } };
  onebot?: { httpUrl?: string };
};
export interface Services {
  USER_STICKERS_DIR: string;
  MAX_MEDIA_PIXELS: number;
  MEDIA_FETCH_ALLOW_PORTS: number[];
  getCfg(): Config;
  getBot(): {
    isConnected: boolean;
    request(
      action: string,
      args: Record<string, string>,
    ): Promise<{ status: string; retcode: number; wording?: string; data?: { emoji_id?: Id } } | null>;
  };
  getStickerEntries(): Sticker[];
  setStickerEntries(entries: Sticker[]): void;
  findSticker(items: Sticker[], id: string): Sticker | null | undefined;
  getVisibleStickerEntries(entries: Sticker[], key: string): Sticker[];
  applyStickerNote(
    entries: Sticker[],
    id: string,
    patch: Patch,
  ): { entry: Sticker | null; entries: Sticker[] };
  normalizeStickerEntry(item: Sticker): Sticker | null;
  normalizeNoteScope(key: string): string;
  getStickerPrivacyScope(item: Sticker): string;
  noteScopeVisible(scope: string, key: string): boolean;
  stickerForScope(item: Sticker | null | undefined, key: string): Sticker | null;
  importStickerBatch(opts: Batch): Imported;
  importStickerBatchAsync?(opts: Batch): Promise<Imported>;
  mergeLocalStickersIntoLibrary(entries: Sticker[]): Sticker[];
  syncStickerLibrary(
    force: boolean,
    opts?: { afterMutation: boolean },
  ): Promise<{ entries: Sticker[] } | null>;
  saveStickerStoreSafe(): void;
  canonicalV2Key(key: string): string | null;
  captureSendGuard(key: string, opts: { ai: true; explicitAllow: boolean }): () => void;
  getSocialV2State(key: string): {
    recentMessages?: { seq?: number; messageId?: Id; isSelf?: boolean; media?: Media[] }[];
  };
  safeFetchBuffer(url: string, limit: number, opts: { allowPorts: number[] }): Promise<Payload>;
  mimeFromBuffer(buf: Buffer): string;
  getImageDimensions(buf: Buffer): { width: number; height: number } | null;
  fetchOneBotImage(media: Media, opts: { maxBytes: number }): Promise<Payload | null>;
  fetchFaceMedia(media: Media): Promise<Payload | null>;
  compressImageForSticker(
    buf: Buffer,
    opts: {
      maxBytes: number;
      maxEdge: number;
      gifMaxEdge: number;
      gifMaxBytes?:number;
      force: boolean;
      ffmpegPath: string | null;
    },
  ): Promise<
    | { ok: true; buffer: Buffer; compressed?: boolean; ext?: string; note?: string; error?: string }
    | { ok: false; error?: string }
  >;
  computeImageDHash?(buf: Buffer, opts: { ffmpegPath: string }): string;
  computeImageDHashAsync?: ((buf: Buffer, opts: { ffmpegPath: string }) => Promise<string>) & {
    __isCustomMock?: boolean;
  };
  readStickerImageBuffer?: ((entry: Sticker) => Promise<Payload | null>) | null;
  shouldForkScopedSticker?(scope: string, key: string): boolean;
  log(text: string): void;
}
type CompressedSticker = Extract<Awaited<ReturnType<Services['compressImageForSticker']>>, { ok: true }>;
export type CollectionJob = {
  cfg: Config;
  bot: ReturnType<Services['getBot']>;
  opts: Request;
  key: string;
  rawBuf: Buffer;
  rawMd5: string;
  comp: CompressedSticker;
  ffmpegPath: string | null;
  collectionScope: string;
  assertSendAllowed: () => void;
  recordCollectionNotes: (id: string) => void;
  cleanRemark: string;
};
export type HashedCollection = CollectionJob & {
  imgMd5: string;
  imgHashInfo: { pixelDecoded: boolean };
  imgDhash: string;
  rawDhash: string;
};
export type ImageSource = {
  primaryUrl: string;
  altUrl: string;
  messageRef: string;
  st: ReturnType<Services['getSocialV2State']>;
  imageIndex: number;
};
