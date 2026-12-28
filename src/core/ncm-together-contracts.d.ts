import type { Data, Detail, LocalTrack, State, Line, ApiResult, RequestOptions } from './v5/ncm-types.js';
import type { spawn } from 'node:child_process';
import type { Room, Card } from './v5/ncm-types.js';

export type Runtime = {
  lyricsMemCache: Map<string, { lines: Line[]; raw: string; isYrc?: boolean }>;
  coverMemCache: Map<string, string>;
  detailMemCache: Map<string, Detail>;
  cacheDir: string | undefined;
  getConfig: (() => unknown) | undefined;
  fetchImpl: typeof fetch;
  spawnImpl: typeof spawn;
  platformOverride: NodeJS.Platform;
  idleFallbackPollMs: number;
  log: (text: string) => void;
  onTrackChanged: ((info: { songId: string; room: Room; cachedCard: Card | null }) => unknown) | null;
  onSoloClientOpened: ((info: { openedAt: number; track: LocalTrack | null }) => unknown) | null;
  onClientStopped: (() => unknown) | null;
  NCM_UA: string;
  normalizeListenClipSec: (val: unknown, fallback?: number) => number;
  normalizeNcmConfig: (
    raw?: unknown,
    fallback?: unknown,
  ) => {
    enabled: boolean;
    clientPath: string;
    processHookEnabled: boolean;
    autoStopOnClientExit: boolean;
    autoReactOnLink: boolean;
    notifyOnSoloOpen: boolean;
    soloOpenCooldownMin: number;
    trackChangeDebounceSec: number;
    listenClipSec: number;
  };
  mergeCookies: (prevCookie: string, setCookieList?: string[]) => string;
  weapiPost: (
    endpoint: string,
    payload?: Data,
    { cookieOverride, timeoutMs, retries }?: RequestOptions,
  ) => Promise<{ ok: boolean; status: number; data: ApiResult; setCookies: string[] }>;
  refreshAccount: () => Promise<{
    userId: string;
    nickname: string;
    avatarUrl: string;
    vipType: number;
  } | null>;
  cfg: () => {
    enabled: boolean;
    clientPath: string;
    processHookEnabled: boolean;
    autoStopOnClientExit: boolean;
    autoReactOnLink: boolean;
    notifyOnSoloOpen: boolean;
    soloOpenCooldownMin: number;
    trackChangeDebounceSec: number;
    listenClipSec: number;
  };
  pushLog: (msg: string) => void;
  loadState: () => void;
  saveState: () => void;
  state: State;
};
