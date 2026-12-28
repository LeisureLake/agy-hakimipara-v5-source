import type { z } from 'zod';
type Rules = { private?: unknown[]; groups?: unknown[] };
export type Config = Fields & {
  socialV2?: {
    tools?: Fields;
    sticker?: Fields;
    enabled?: boolean;
    fastPath?: Fields;
    wake?: Fields;
    trpg?: Fields;
    qqFace?: Fields;
    voice?: Fields;
  };
  bilibili?: Fields;
  douyin?: Fields;
  qzone?: Fields;
  remoteTask?: Fields;
  qq?: Fields;
  ncm?: Fields;
  wechat?: Fields & { whaleWebhook?: Fields };
  onebot?: Fields;
  allow?: Rules;
  deny?: Rules;
};
export type Init = {
  method?: string;
  body?: string | Buffer;
  headers?: Record<string, string>;
  timeoutMs?: number;
};

export type FoldSettings = Partial<Record<
  'enabled' | 'thresholdChars' | 'previewChars' | 'exemptOwnerPrivate' | 'exemptDirectToSelf', unknown
>>;
export interface ModelOptions {
  now?: number;
  longMessageFold?: FoldSettings;
  isOwnerPrivate?: boolean;
}

type RuntimeHttp = {
  getConfig: () => Config;
  getAccess: () => { accessMode: string; groupAccessMode: string; privateAccessMode: string; allowGroups: string[]; allowPrivate: string[]; denyGroups: string[]; denyPrivate: string[]; allowAllWhenEmpty: boolean; };
  desktopOwnerHeaders: () => Record<string, string>;
  agentApi: (apiPath: string, init?: Init) => Promise<Reply | null>;
  agentApiLongPoll: (apiPath: string, init?: Init) => Promise<Reply | null>;
  onebot: (action: string, params?: Fields) => Promise<unknown>;
};

export type Fields = Record<string, unknown>;
export type Reply = Fields & {
  selfReferenceImage?: Fields;
  image?: Fields;
  cover?: Fields;
  sticker?: Fields;
  detail?: Fields;
  visual?: Fields & { bytes?: number | undefined };
  video?: Fields & { bytes?: number | undefined };
  bytes?: number | undefined;
  messages?: Fields[];
  items?: Fields[];
  data?: Fields;
  images?: Array<Fields & { sliceRange?: Fields; originalSize?: { width: number; height: number } }>;
  videos?: Array<Fields & { bytes?: number | undefined }>;
  results?: Fields[];
  files?: Fields[];
  error?: string;
  hint?: string;
};
export type Output = { content: Array<{ type: string; [field: string]: unknown }>; isError?: boolean };
export interface ToolServer {
  tool<S extends Record<string, z.ZodType>>(
    name: string,
    description: string,
    schema: S,
    run: (
      args: { [K in keyof S as undefined extends z.output<S[K]> ? never : K]: z.output<S[K]> } & {
        [K in keyof S as undefined extends z.output<S[K]> ? K : never]?: z.output<S[K]>;
      },
    ) => Promise<Output>,
  ): unknown;
}
export interface Media {
  server: ToolServer;
  cfg: Config;
  agentApi: RuntimeHttp['agentApi'];
  agentApiLongPoll: RuntimeHttp['agentApiLongPoll'];
  serializeModelData: (data: unknown, opts?: ModelOptions) => string;
  errorText: (value: unknown, fallback: string) => string;
}
export interface Admin extends Pick<Media, 'server' | 'cfg' | 'agentApi' | 'serializeModelData'> {
  getConfig: RuntimeHttp['getConfig'];
  desktopOwnerHeaders?: RuntimeHttp['desktopOwnerHeaders'];
  RAW_SELF_KEY_ENV: string;
  SELF_KEY: string;
  SELF_KEY_DENIAL: string;
  canonicalKey: (s: unknown) => string;
  resolveBoundKey: (s: unknown) => string;
  isOwnerChatSelfKeyForMcp: () => boolean;
  detectDefaultGroupAdminActive: () => boolean;
}
export interface Read extends Omit<Media, 'cfg'> {
  ROOT: string;
  getAccess: RuntimeHttp['getAccess'];
  onebot: RuntimeHttp['onebot'];
  isAllowed: (allow: string[], deny: string[], id: unknown, empty: boolean, mode?: string) => boolean;
  unquoteJsonString: (s: string) => string;
  legacyReadToolAllowed: () => Promise<boolean>;
  TOOL_CONFIG_FLAGS: Record<string, string>;
}
export interface Video extends Omit<Media, 'cfg'> {
  desktopOwnerHeaders?: RuntimeHttp['desktopOwnerHeaders'];
  unquoteJsonString?: (s: string) => string;
}

export type Inspection = Pick<Media, 'server' | 'cfg' | 'agentApi' | 'serializeModelData'>;
export type Memory = Pick<Media, 'server' | 'agentApi' | 'serializeModelData'> & {
  RAW_SELF_KEY_ENV: string;
  BOUND_AGENT_TOKEN_ENV: string;
  SELF_KEY_DENIAL: string;
  SHARED_MEMORY_CATEGORIES: string[];
  desktopOwnerHeaders: NonNullable<Admin['desktopOwnerHeaders']>;
  sharedMemoryKeyGuard: (v: unknown) => string;
  resolveBoundKey: (v: unknown) => string;
  canonicalSharedMemoryKey: (v: unknown) => string;
};
export type MediaContext = Pick<
  Media,
  'cfg' | 'server' | 'agentApiLongPoll' | 'serializeModelData' | 'agentApi'
>;
export type AdminContext = Pick<
  Admin,
  | 'cfg'
  | 'server'
  | 'agentApi'
  | 'resolveBoundKey'
  | 'canonicalKey'
  | 'serializeModelData'
  | 'desktopOwnerHeaders'
> & { desktopOwnerHeaders: NonNullable<Admin['desktopOwnerHeaders']> };
export type VideoContext = Pick<Video, 'server' | 'agentApi' | 'serializeModelData' | 'unquoteJsonString'> & {
  callerAuthHeaders: (tok: unknown) => Record<string, string>;
  unquoteJsonString: (v: string) => string;
};
export type SearchContext = Pick<Read, 'server' | 'agentApi' | 'serializeModelData'>;
export type ReadContext = Pick<
  Read,
  | 'server'
  | 'legacyReadToolAllowed'
  | 'getAccess'
  | 'onebot'
  | 'isAllowed'
  | 'serializeModelData'
  | 'agentApi'
  | 'unquoteJsonString'
  | 'agentApiLongPoll'
> & { registerLegacyReadTools: boolean };
