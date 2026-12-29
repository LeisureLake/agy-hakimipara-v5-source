import type { selectComments, dynamicSummary } from '../bili-media.js';
import type { parseBiliCookieInput } from '../bili/helpers-and-wbi.js';
export type Data = Record<string, unknown>;
export type Options = {
  dataDir?: string;
  fetchImpl?: (url: string | URL, init?: RequestInit) => Promise<Response>;
  now?: () => number;
  throttleGapMs?: number;
  ffmpegPath?: string;
  getFfmpegPath?: (() => string) | null;
  getExtraRoots?: (() => string[]) | null;
};
export type Auth = ReturnType<typeof parseBiliCookieInput>;
export type Account = {
  mid: string;
  uname: string;
  face: string;
  level: number;
  savedAt?: string;
  money?: number;
  vipLabel?: string;
};
export type Cred = Auth & Partial<Account>;
export type Session = {
  id: string;
  status: string;
  controller: AbortController;
  expiresAt: number;
  nextPollAt: number;
  key: string;
  image: string;
  account: Account | null;
  error: string;
  inFlight: Promise<QrState> | null;
};
export type QrState = {
  id: string;
  status: string;
  expiresAt: number;
  image?: string;
  account?: Account;
  error?: string;
};
export type Track = {
  size?: number;
  bandwidth?: number;
  height?: number;
  codecs?: string;
  url?: string;
  baseUrl?: string;
  base_url?: string;
  backupUrl?: string[];
  backup_url?: string[];
};
export type Replies = Parameters<typeof selectComments>[0];
export type Thread = NonNullable<Replies['replies']>[number] & {
  parent?: string;
  parent_str?: string;
  mid?: string;
};
export type DynamicItem = Parameters<typeof dynamicSummary>[0] & {
  id?: string;
  at_time?: number;
  reply_time?: number;
  user?: Data;
  item?: Data;
};
export type ApiData = Data &
  Omit<Replies, 'replies'> & {
    level_info?: Data;
    vip_label?: Data;
    wbi_img?: Data;
    durl?: Track[];
    dash?: { video?: Track[]; audio?: Track[] };
    page?: { count?: number };
    items?: DynamicItem[];
    root?: Thread;
    replies?: Thread[];
    owner?: Data;
    stat?: Data;
    pages?: { cid?: string; part?: string; page?: number; duration?: number }[];
    subtitle?: { subtitles?: { subtitle_url?: string; lan_doc?: string; lan?: string }[] };
    result?: Data[];
    messages?: Data[];
  };
export type Reply = { code?: number; message?: string; data?: ApiData };
export type RequestOpts = {
  cred?: Cred | null | undefined;
  referer?: string | undefined;
  signal?: AbortSignal | undefined;
  useCache?: boolean;
  force?: boolean;
};
export type Roam = {
  date?: string;
  count?: number;
  seenBvids?: string[];
  commentedBvids?: string[];
  lastRoamAt?: number;
  lastBvid?: string;
};
export type Play = {
  signal?: AbortSignal | undefined;
  bvid: string;
  cid: string;
  cred: Cred | null;
  wbiImg: Data | undefined;
  referer: string;
};
export type ClipLimits = {
  isOwner?: boolean;
  groupFullMaxSec?: number;
  ownerFullMaxSec?: number;
  groupHeadTailSec?: number;
  ownerHeadTailSec?: number;
};
export type ReadOptions = ClipLimits & {
  signal?: AbortSignal | undefined;
  page?: number;
  includeSubtitles?: boolean;
  includeComments?: boolean;
  visual?: string;
  maxSubtitleLines?: number;
  maxComments?: number;
  commentQuery?: string;
  picturesOnly?: boolean;
  cacheImages?: boolean;
  forceRewatch?: boolean;
  sessionKey?: string;
  videoCacheTtlMs?: number;
  noteCacheTtlMs?: number;
  fileCacheTtlMs?: number;
};
export type VideoEntry = {
  key: string;
  bvid: string;
  aid: string;
  cid?: string;
  page: number;
  clipMode: string;
  title: string;
  ownerName?: string;
  durationSec?: number;
  filePath?: string;
  mimeType?: string;
  bytes?: number;
  source?: string;
  transcoded?: boolean;
  createdAt: number;
  fileCreatedAt?: number;
  fileExpiresAt?: number;
  lastWatchedAt: number;
  noteExpiresAt: number;
  expiresAt: number;
  watchCount: number;
  watchNote: string;
  noteUpdatedAt: number;
  watchedBySessions: Record<string, number>;
};
export type Entries = Record<string, VideoEntry>;
export type VideoCache = { entries: Entries };
export type UploadedImage = {
  at: number;
  image_url: string;
  image_width: number;
  image_height: number;
  img_size: number;
  bytes: number;
  imageType: string;
};
export type Cursors = {
  dm: Record<string, { lastTs: number; seenKeys: string[] }>;
  inbox: { initialized: boolean; lastTs: number; seenIds: string[] };
};
export type VideoExtras = {
  subtitle: null | {
    lan: string;
    lanDoc: string;
    totalLines: number;
    truncated: boolean;
    lines: string[];
  };
  comments: ReturnType<typeof selectComments>;
  commentsPartial?: boolean;
  watchNote?: string;
  visual?: Data | null;
  video?: Data;
};
export type CommentOptions = Pick<RequestOpts, 'cred' | 'referer'> & {
  limit?: number;
  query?: string | undefined;
  picturesOnly?: boolean | undefined;
  cacheImages?: boolean | undefined;
};
