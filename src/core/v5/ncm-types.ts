import { spawn } from 'node:child_process';
export type Data = Record<string, unknown>;
export interface Candidate {
  id?: unknown;
  songId?: unknown;
  name?: unknown;
  title?: unknown;
  artist?: unknown;
  artists?: unknown;
  ar?: Artist[];
  album?: unknown;
  aliases?: unknown;
  isVip?: boolean;
}
export interface Artist {
  name?: string;
  alias?: string[];
  alia?: string[];
  tns?: string[];
  transNames?: string[];
}
export interface Song extends Artist {
  id?: number;
  ar?: Artist[];
  artists?: Artist[];
  al?: { name?: string; picUrl?: string };
  album?: { name?: string };
  fee?: number;
  dt?: number;
  duration?: number;
}
export interface Detail {
  songId: string;
  name: string;
  artist: string;
  album: string;
  coverUrl: string;
  durationSec: number;
  fee?: number;
}
export interface Card extends Detail {
  mood: string;
  style: string;
  vocals: string;
  rhythm: string;
  highlight: string;
  summary: string;
  listenedAt: number;
}
export interface Room extends Detail {
  roomId: string;
  inviteUrl: string;
  active: boolean;
  positionSec: number;
  positionSyncedAt: number;
  playing: boolean;
  userCount: number;
  soloEmptySince: number;
  playMode: string;
  queueIds?: string[];
}
export interface LocalTrack {
  title: string;
  artist: string;
  playing: boolean;
}
export interface State {
  cookie: string;
  account: { userId: string; nickname: string; avatarUrl: string; vipType: number } | null;
  room: Room | null;
  songCards: Record<string, Card>;
  lyricsCache: Data;
  logs: { ts: number; time: string; text: string }[];
  lastSoloNotifyAt: number;
  clientRunning: boolean;
  clientStartedAt: number;
  localTrack: LocalTrack | null;
}
export interface Line {
  timeSec: number;
  text: string;
}
export interface Options {
  stateFile?: string;
  cacheDir?: string;
  getConfig?: () => unknown;
  fetchImpl?: typeof fetch;
  spawnImpl?: typeof spawn;
  platformOverride?: NodeJS.Platform;
  idleFallbackPollMs?: number;
  log?: (text: string) => void;
  onTrackChanged?: ((info: { songId: string; room: Room; cachedCard: Card | null }) => unknown) | null;
  onSoloClientOpened?: ((info: { openedAt: number; track: LocalTrack | null }) => unknown) | null;
  onClientStopped?: (() => unknown) | null;
}
export interface ApiResult {
  code?: number;
  msg?: string;
  message?: string;
  _emptyBody?: boolean;
  unikey?: string;
  profile?: { userId?: number; nickname?: string; avatarUrl?: string; vipType?: number };
  account?: { vipType?: number };
  songs?: Song[];
  result?: { songs?: Song[] };
  yrc?: { lyric?: string };
  lrc?: { lyric?: string };
  data?: {
    roomId?: string;
    inRoom?: boolean;
    roomInfo?: { roomId?: string; songId?: number; roomUsers?: unknown[] };
    status?: { songId?: number; progress?: number; status?: string; playing?: boolean };
    playlist?: { playMode?: string; randomList?: unknown[]; displayList?: { result?: unknown[] } };
    playCommand?: { targetSongId?: number; playStatus?: string; progress?: number; serverSeq?: number };
  };
}
export interface RequestOptions {
  cookieOverride?: string | null;
  timeoutMs?: number;
  retries?: number;
}
export function isData(v: unknown): v is Data {
  return v !== null && typeof v === 'object';
}
export function message(err: unknown) {
  return err instanceof Error ? err.message : String(err);
}
