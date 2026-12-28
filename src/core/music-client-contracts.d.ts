export type Data = Record<string, unknown>;

interface Artist {
  name?: string;
  alias?: string[];
  alia?: string[];
  tns?: string[];
  transNames?: string[];
}

interface Album {
  name?: string;
  mid?: string;
  picUrl?: string;
}

export interface Song extends Artist {
  title?: string;
  ar?: Artist[];
  artists?: Artist[];
  singer?: Artist[];
  album?: Album;
  al?: Album;
  dt?: number;
  duration?: number;
  interval?: number;
  id?: string | number;
  mid?: string;
  songmid?: string;
  songid?: string;
  songname?: string;
  albummid?: string;
  albumname?: string;
  pay?: { pay_play?: number; payplay?: number };
  fee?: number;
}

interface Review {
  user?: { nickname?: string };
  likedCount?: number;
  content?: string;
  Nick?: string;
  Content?: string;
  PraiseNum?: number;
}

export interface ResponseData {
  code?: number;
  songs?: Song[];
  result?: { songs?: Song[] };
  nolyric?: boolean;
  pureMusic?: boolean;
  lrc?: { lyric?: string };
  tlyric?: { lyric?: string };
  comments?: Review[];
  hotComments?: Review[];
  data?: { url?: string; freeTrialInfo?: { start?: number; end?: number }; br?: number }[];
  songinfo?: { data?: { track_info?: Song } };
  comment?: { data?: { CommentList?: { Comments?: Review[] } } };
  req_0?: { data?: { midurlinfo?: { purl?: string }[]; sip?: string[] } };
  req?: { data?: { body?: { song?: { list?: Song[] } } } };
}

export type Target = { embeddedAudioUrl?: string; url?: string } & (
  | { kind: 'empty' | 'unknown' }
  | { kind: 'redirect'; platformHint: string; url: string }
  | { kind: 'netease'; id: string }
  | { kind: 'qq'; songId: string; songMid: string }
  | { kind: 'search'; query: string }
);

export interface RequestOptions {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  attachCookie?: boolean;
  timeoutMs?: number;
  maxRedirects?: number;
}

export type MusicRuntime = {
  NE_ORIGIN: string;
  NE_IF3_ORIGIN: string;
  QQ_U_ORIGIN: string;
  QQ_C_ORIGIN: string;
  QQ_ORIGIN: string;
  QQ_I_ORIGIN: string;
  QQ_GTIMG_ORIGIN: string;
  QQ_STREAM_ORIGIN: string;
  upgradeToHttps: (rawUrl: string) => string;
  parseBilingualLyrics: (
    rawLrc?: string,
    rawTransLrc?: string,
    { maxLines, durationSec }?: { maxLines?: number | undefined; durationSec?: number | undefined },
  ) => {
    hasLyrics: boolean;
    hasTranslation: boolean;
    totalLines: number;
    truncated: boolean;
    firstVocalSec: number;
    suggestedStartSec: number;
    lines: string[];
  };
  musicHttpRequest: (
    targetUrl: string,
    { method, headers, body, attachCookie, timeoutMs, maxRedirects }?: RequestOptions,
  ) => Promise<{ ok: boolean; status: number; finalUrl: string; text: string; json(): ResponseData | null }>;
  resolveShortRedirectTarget: (shortUrl: string) => Promise<Target>;
  loadCredentials: () => { neteaseCookie: string; qqMusicCookie: string; updatedAt: number };
  saveCredentials: ({
    neteaseCookie,
    qqMusicCookie,
  }?: {
    neteaseCookie?: string;
    qqMusicCookie?: string;
  }) => {
    hasNeteaseCookie: boolean;
    neteaseMasked: string;
    hasQqMusicCookie: boolean;
    qqMasked: string;
    updatedAt: number;
  };
  getMaskedCredentialStatus: () => {
    hasNeteaseCookie: boolean;
    neteaseMasked: string;
    hasQqMusicCookie: boolean;
    qqMasked: string;
    updatedAt: number;
  };
};

export type ListenDeps = {
  searchMusic: (
    query: string,
    { platform, limit }?: { platform?: string | undefined; limit?: number | undefined },
  ) => Promise<{
    ok: boolean;
    query: string;
    platform: string;
    items: {
      platform: string;
      platformName: string;
      id: string;
      songId: string;
      songMid: string;
      title: string;
      artists: string;
      album: string;
      durationSec: number;
      isVip: boolean;
      coverUrl: string;
      shareUrl: string;
    }[];
  }>;
  fetchQqHotComments: (
    songId: string,
    limit?: number,
  ) => Promise<{ user: string; likes: number; content: string }[]>;
  resolveQqAudioStream: (songMid: string) => Promise<{ url: string; isTrialClip: boolean; trialInfo: null }>;
  fetchQqSongDetail: ({
    songMid,
    songId,
  }?: {
    songMid?: string | undefined;
    songId?: string | undefined;
  }) => Promise<{
    platform: string;
    platformName: string;
    id: string;
    songId: string;
    songMid: string;
    title: string;
    artists: string;
    album: string;
    durationSec: number;
    coverUrl: string;
    isVip: boolean;
    shareUrl: string;
  }>;
  fetchQqLyrics: (
    songMid: string,
    durationSec?: number,
    maxLines?: number,
  ) => Promise<{
    hasLyrics: boolean;
    hasTranslation: boolean;
    totalLines: number;
    truncated: boolean;
    firstVocalSec: number;
    suggestedStartSec: number;
    lines: string[];
  }>;
  fetchNeteaseHotComments: (
    songId: string,
    limit?: number,
  ) => Promise<{ user: string; likes: number; content: string }[]>;
  resolveNeteaseAudioStream: (
    songId: string,
  ) => Promise<{
    url: string;
    isTrialClip: boolean;
    trialInfo: { startSec: number; endSec: number } | null;
    br: number;
  }>;
  fetchNeteaseSongDetail: (
    songId: string,
  ) => Promise<{
    platform: string;
    platformName: string;
    id: string;
    songId: string;
    songMid: string;
    title: string;
    artists: string;
    album: string;
    durationSec: number;
    coverUrl: string;
    isVip: boolean;
    fee: number;
    shareUrl: string;
  }>;
  fetchNeteaseLyrics: (
    songId: string,
    durationSec?: number,
    maxLines?: number,
  ) => Promise<
    | {
        hasLyrics: boolean;
        hasTranslation: boolean;
        totalLines: number;
        truncated: boolean;
        firstVocalSec: number;
        suggestedStartSec: number;
        lines: string[];
      }
    | {
        hasLyrics: boolean;
        pureMusic: boolean;
        hasTranslation: boolean;
        totalLines: number;
        truncated: boolean;
        firstVocalSec: number;
        suggestedStartSec: number;
        lines: string[];
      }
  >;
} & Pick<MusicRuntime, 'resolveShortRedirectTarget'> & {
    formatDurationMmSs: (sec: number) => string;
    normalizeMusicClipSec: (value: unknown, fallback?: number) => number;
    extractMusicTargetFromInput: (value?: string) => Target;
    mediaCacheDir: string;
    log: (text: string) => void;
  };
