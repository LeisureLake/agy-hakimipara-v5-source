import type { Send } from './http.js';
import type { Request, Fields } from './http.js';
import type { evaluateStickerTurnGate } from '../sticker-lib.js';
import type { FileContext } from '../v5/routes-social-v2-wechat-file-services.js';
import type { InspectContext } from '../v5/inspect-contracts.js';
import type {
  DOUBAO_TTS_VOICES,
  EDGE_TTS_VOICES,
  GOOGLECLOUD_TTS_VOICES,
  maskTtsConfig,
  normalizeTtsConfig,
  synthesizeSpeech,
} from '../v5/tts-core.js';
import type { handleExtDeliverVoiceRoute } from '../v5/delivery-guards.js';

export type RouteError = Error & {
  sent?: Fields[];
  code?: string;
  _notSentOverWs?: boolean;
  status?: number;
  httpStatus?: number;
  statusCode?: number;
  retryAfterMs?: number;
};

export type Body = Fields & {
  config?: Fields;
  voice?: string;
  file?: string;
  path?: string;
  volume?: number;
  loudness?: string;
  caption?: string;
  verify?: boolean;
  throughSeq?: number;
  atUserId?: string | number;
  replyToMessageId?: number | string;
};

import type { MediaOperations } from './media-operations.js';

type Session = { lastWakeOwnerCtx?: Fields; stickerCollectTimes?: number[] } & Parameters<
  typeof evaluateStickerTurnGate
>[0] &
  ReturnType<FileContext['getSocialV2State']> &
  ReturnType<InspectContext['getSocialV2State']> &
  Fields;

export type MediaContext = {
  modeAllowed(key: string, kind: string, id: number, cfg: Fields, mode: string, platform?: string): boolean;
  getSocialV2State(key: string): Session;
  cfg: {
    adminQQs?: string[];
    ownerQq?: string;
    allow?: { groups?: string[]; private?: string[] };
    socialV2?: Fields & {
      sticker?: Fields & { sendProbability?: number; collect?: Fields };
      voice?: Fields;
      tts?: Fields;
      tools?: Fields;
      send?: Fields;
    };
  };
  refImageStore?: ReturnType<typeof import('../ref-image-lib.js').createRefImageStore>;
  extensionManager?: ReturnType<typeof import('../extensions-loader.js').createExtensionManager>;
  stickerVectorIndex?: ReturnType<typeof import('../sticker-vector-index.js').createStickerVectorIndex>;
  stickerEntries: import('../sticker-lib.js').Sticker[];
  stickerSyncedAt: number;
  stickerStoreWritable: boolean;
  MAX_MEDIA_PIXELS: number;
  getMarkReadCalledKeys?(): Set<string>;
  getSendToolSucceededSessions?(): Set<string>;
  isOwnerUser?(uid: string, platform: string): boolean;
  resolveSessionRole?(key: string): string;
  decisionTrace?: NonNullable<typeof globalThis.__hakimiDecisionTrace>;
  fetchImpl?: typeof fetch;
  readConfigObject(file: string): Fields & { socialV2?: Fields & { voice?: Fields; tools?: Fields } };
  synthesizeSpeech?: typeof synthesizeSpeech;
  maskTtsConfig?: typeof maskTtsConfig;
  normalizeTtsConfig?: typeof normalizeTtsConfig;
  DOUBAO_TTS_VOICES?: typeof DOUBAO_TTS_VOICES;
  EDGE_TTS_VOICES?: typeof EDGE_TTS_VOICES;
  GOOGLECLOUD_TTS_VOICES?: typeof GOOGLECLOUD_TTS_VOICES;
} & MediaOperations &
  InspectContext &
  FileContext &
  Parameters<typeof handleExtDeliverVoiceRoute>[1];

export interface SocialV2MediaRoutesInputs {
  url: URL;
  sendJson: Send;
  req: Request;
  ctx: MediaContext;
  readBody: (options?: { maxBytes: number }) => Promise<Body>;
  closedAgentMedia: boolean;
}
