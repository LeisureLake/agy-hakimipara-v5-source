import type { Reply, Data, Cred, RequestOpts } from './v5/bili-types.js';
import type { CommentOptions, UploadedImage, Play, Entries, VideoCache } from './v5/bili-types.js';
import type { Comment, Photo, cachePictures } from './bili-media.js';

export type ReadHooks = Pick<
  BiliServices,
  'throttle' | 'fetchImpl' | 'apiGetJson' | 'loadStoredCred' | 'now' | 'getNav'
> & { getStateDir: () => string };

export type BiliServices = {
  getNav: ({ cred, force, signal }?: RequestOpts) => Promise<Reply>;
  now: () => number;
  loadStoredCred: () => {
    mid: string;
    uname: string;
    face: string;
    level: number;
    savedAt: string;
    dedeUserId?: string;
    sessdata: string;
    bili_jct: string;
    buvid3: string;
  } | null;
  throttle: () => Promise<void>;
  fetchImpl: (url: string | URL, init?: RequestInit) => Promise<Response>;
  apiGetJson: (urlStr: string, { cred, referer, useCache, signal }?: RequestOpts) => Promise<Reply>;
  resolveLiveFfmpeg: () => string;
  mediaCacheDir: () => string;
  cursorFile: () => string;
  roamFile: () => string;
  banState: { until: number; streak: number; why: string };
  assertNotBanned: () => void;
  handleBiliWriteOrPollFailure: (res: Response, json: Reply | null, actionLabel: string) => void;
  buildHeaders: (cred: Cred | null, referer?: string) => Promise<Record<string, string>>;
  searchVideos: (
    keyword: unknown,
    { page, limit }?: { page?: number | undefined; limit?: number | undefined },
  ) => Promise<{
    ok: boolean;
    keyword: string;
    page: number;
    items: {
      bvid: string;
      aid: string;
      title: string;
      author: string;
      mid: string;
      play: number;
      danmaku: number;
      duration: string;
      description: string;
      url: string;
    }[];
  }>;
  getInbox: ({
    kind,
    limit,
  }?: {
    kind?: string | undefined;
    limit?: number | undefined;
  }) => Promise<{
    ok: boolean;
    count: number;
    items: {
      kind: string;
      id: string;
      ts: number;
      timeText: string;
      mid: string;
      uname: string;
      content: string;
      targetTitle: string;
      businessId: number;
      oid: string;
      root: string;
      parent: string;
      bvid: string;
      uri: string;
    }[];
  }>;
  getDmHistory: (
    talkerMid: unknown,
    { limit }?: { limit?: number | undefined },
  ) => Promise<{
    ok: boolean;
    talkerMid: string;
    selfMid: string;
    messages: {
      key: string;
      seq: string;
      ts: number;
      timeText: string;
      sender: string;
      type: number;
      text: string;
      imageUrl: string;
      share: { title: string; author: string; bvid: string } | null;
      withdrawnKey: string;
    }[];
  }>;
  uploadImage: (filePath: Buffer | string) => Promise<UploadedImage>;
  sendDm: ({
    toMid,
    text,
    imagePath,
    allowedMids,
  }?: {
    toMid?: string;
    text?: string;
    imagePath?: string | Buffer;
    allowedMids?: string[] | null;
  }) => Promise<{ ok: boolean; senderMid: string; toMid: string; receipts: string[] }>;
  fetchSafeBiliBytes: (
    rawUrl: string,
    {
      referer,
      maxBytes,
      rangeBytes,
      timeoutMs,
    }?: {
      referer?: string | undefined;
      maxBytes?: number | undefined;
      rangeBytes?: number | undefined;
      timeoutMs?: number | undefined;
      signal?: AbortSignal | undefined;
    },
  ) => Promise<{ buffer: Buffer<ArrayBuffer>; contentType: string }>;
  buildVideoVisual: ({
    bvid,
    cid,
    durationSec,
    coverUrl,
    cred,
    wbiImg,
    referer,
    mode,
  }: Play & { durationSec: number; coverUrl: string; mode?: string }) => Promise<
    | {
        mode: string;
        filePath: string;
        mimeType: string;
        bytes: number;
        transcoded: boolean;
        fromCache: boolean;
        note: string;
        base64?: never;
      }
    | {
        mode: string;
        mimeType: string;
        bytes: number;
        base64: string;
        note: string;
        filePath?: never;
        transcoded?: never;
        fromCache?: never;
      }
    | null
  >;
  loadAndPruneVideoCache: ({
    noteTtlMs,
    fileTtlMs,
  }?: {
    noteTtlMs?: number | undefined;
    fileTtlMs?: number | undefined;
  }) => { entries: Entries };
  saveVideoCache: (cacheObj: VideoCache) => void;
  saveVideoWatchNote: (
    rawInput: unknown,
    {
      page,
      note,
      title,
      sessionKey,
      noteCacheTtlMs,
      fileCacheTtlMs,
    }?: {
      page?: number | undefined;
      note?: string | undefined;
      title?: string | undefined;
      sessionKey?: string | undefined;
      noteCacheTtlMs?: number | undefined;
      fileCacheTtlMs?: number | undefined;
    },
  ) => Promise<{
    fileExpiresAt?: string;
    ok: boolean;
    key: string;
    bvid: string;
    aid: string;
    page: number;
    clipMode: string;
    title: string;
    watchNote: string;
    noteUpdatedAt: string;
    noteExpiresAt: string;
    fileCached: boolean;
  }>;
  requestPlayUrl: ({
    bvid,
    aid,
    cid,
    params,
    cred,
    wbiImg,
    referer,
  }: Play & { aid: string; params?: Data }) => Promise<Reply>;
  resolveShortUrlIfNeeded: (rawInput: unknown) => Promise<string>;
  cacheDmPictures: (messages: Parameters<typeof cachePictures>[1]) => Promise<void>;
  readComments: (
    type: number,
    oid: string,
    { limit, query, picturesOnly, cacheImages, cred, referer }?: CommentOptions,
  ) => Promise<{ commentImageHint?: string; commentsPartial?: boolean; comments: Comment[] }>;
  getUserDynamics: (
    mid: string,
    { limit, cacheImages }?: Pick<CommentOptions, 'limit' | 'cacheImages'>,
  ) => Promise<{
    dynamics: {
      dynamicId: string;
      publishedAt: number;
      summary: string;
      commentType: number;
      commentOid: string;
      pictures: Photo[];
    }[];
  }>;
  getTodayQuota: (dailyLimit?: number) => { date: string; commentsUsed: number; commentsLimit: number };
  hasCommentedVideo: (bvid: string) => boolean;
  incrementCommentQuota: () => void;
  markCommentedVideo: (bvid: string) => void;
  getCommentQuotaStatus: (dailyLimit?: number) => {
    date: string;
    used: number;
    limit: number;
    remaining: number;
  };
};
