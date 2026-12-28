import type {
  DEFAULT_REPEAT_CHAIN_CONFIG,
  DEFAULT_LONG_FORWARD_CONFIG,
  DEFAULT_GROUP_WELCOME_CONFIG,
  DEFAULT_SMART_CHIME_CONFIG,
} from './v5/group-defaults.js';

export type Id = string | number;

type Settings<T> = {
  [K in keyof T]?: T[K] extends number ? number : T[K] extends string ? string : boolean;
};

export type RepeatConfig = Settings<typeof DEFAULT_REPEAT_CHAIN_CONFIG>;

export type ForwardConfig = Settings<typeof DEFAULT_LONG_FORWARD_CONFIG>;

export type WelcomeConfig = Settings<typeof DEFAULT_GROUP_WELCOME_CONFIG>;

export type SmartConfig = Settings<typeof DEFAULT_SMART_CHIME_CONFIG>;

export type Segment = {
  type: string;
  data?: { text?: string; id?: Id; file?: string; url?: string; transcript?: string; asr_text?: string };
};

export type RepeatItem = { type: 'face'; id: string } | { type: 'text'; text: string };

export type RepeatState = {
  key: string;
  text: string;
  count: number;
  users: Set<string>;
  repeatedKey: string;
  lastRepeatAt: number;
};

export type Welcome = {
  groupId?: Id;
  userId?: Id;
  selfId?: Id;
  nickname?: string;
  rawCfg?: WelcomeConfig;
  nowMs?: number;
};

type AsrResult = string | { clean_text?: string; text?: string; transcript?: string; sentence?: string };

export type AsrResponse =
  string | { text?: string; result?: AsrResult[]; data?: AsrResponse; results?: AsrResult[] };

export type Media = {
  kind: string;
  file?: string;
  url?: string;
  inlineText?: string;
  transcript?: string;
  asrSource?: string;
  base64?: string;
  resolvedFile?: string;
};

export type VoiceInfo = {
  text?: string;
  data?: { text?: string };
  base64?: string;
  url?: string;
  file?: string;
} | null;

export type Bot = { call(action: string, params: Record<string, Id>): Promise<VoiceInfo> };

export type VoiceResult = { fromRecord: boolean; info: VoiceInfo };

type Fetch = (url: string, init: RequestInit) => Promise<Pick<Response, 'ok' | 'status' | 'text'>>;

export type AsrOptions = {
  audioBuffer?: Buffer;
  fileName?: string;
  mimeType?: string;
  config?: SmartConfig;
  fetchFn?: Fetch;
  enableCircuitBreaker?: boolean;
};

export type Transcribe = {
  queuePressure?: AbortSignal | null | undefined;
  stillQueued?: () => boolean;
  canReadVoice?: () => boolean;
  segments?: Segment[] | string;
  mediaList?: Media[];
  plainContent?: string;
  textContent?: string;
  messageId?: Id | null;
  sessionKey?: string;
  channel?: string;
  bot?: Bot | null;
  config?: SmartConfig | undefined;
  resolveAudioPayload?:
    | ((m: Media, idx: number) => Promise<{ buffer: Buffer; fileName?: string; mimeType?: string } | null>)
    | null;
  fetchFn?: Fetch;
  log?: ((s: string) => void) | null;
};
