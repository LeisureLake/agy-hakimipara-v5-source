export interface Media {
  kind: string;
  emojiId?: string;
  file?: string;
  url?: string;
  subType?: string | number;
  fileId?: string | number;
  resolvedFile?: string;
  base64?: string;
  faceId?: string | number;
  summary?: string;
  _displayIndex?: number;
}
import type { AnimationInfo } from './image-plan.js';
export type ModelLimits = {
  preferAnimatedVideo?: boolean;
  maxModelBytes?: number | undefined;
  maxLongEdge?: number | undefined;
  gifTile?: number | undefined;
  gifFrames?: number | undefined;
  sliceIndex?: number;
  autoSliceLongImage?: boolean;
};
type Adaptive = {
  visualCount?: number;
  remainingCount?: number;
  remainingTotalBytes?: number;
  baseLimits?: ModelLimits;
};
type SliceMeta = {
  isLongImage?: boolean;
  originalSize?: { width: number; height: number } | undefined;
  aspectRatio?: number | undefined;
  sliceAxis?: string | undefined;
  sliceCount?: number | undefined;
  sliceOverlapPx?: number | undefined;
  sliceIndex?: number;
  sliceRange?: object;
  hasMoreSlices?: boolean;
  nextSliceIndex?: number;
  autoSlicedFirstPage?: boolean;
};

export type Binary = { buffer: Buffer };
export function animationFields(item: AnimationInfo): AnimationInfo {
  if (!item.mediaType) return {};
  const { mediaType, recommendedFps, note, isContactSheet } = item;
  return { mediaType, ...(note ? {note} : {}), ...(isContactSheet ? {isContactSheet} : {}),
    ...(recommendedFps ? {recommendedFps} : {}) };
}
export type MediaData = SliceMeta & AnimationInfo & {
  index: number;
  kind: 'image' | 'sticker' | 'face';
  faceId?: string | undefined;
  file?: string;
  url?: string;
  summary?: string;
  subType?: string;
  emojiId?: string;
  mimeType?: string;
  data?: string;
  sha8?: string;
  text: string;
};
export type MediaPart = { type: 'image'; mediaType: string; data: string; name: string } | { type: 'text'; text: string };
export type FetchOptions = {
  preferAnimatedVideo?: boolean;
  sessionKey?: string;
  messageId?: string | number;
  maxBytes?: number;
  failureInfo?: { reason?: string };
  maxTotalModelBytes?: number;
  sliceIndex?: number;
  autoSliceLongImage?: boolean;
  onImage?(data: MediaData): void | Promise<void>;
};
export type AvOptions = FetchOptions & { timeoutMs?: number; signal?: AbortSignal | null };
export type RpcData = { data?: string; base64?: string; file?: string; url?: string; path?: string };
type Bot = {
  getImage(opts: { file: string }): Promise<RpcData>;
  call(
    method: 'get_record' | 'get_file',
    payload: { file: string; out_format?: string; file_id?: string },
    options: { timeoutMs: number },
  ): Promise<RpcData>;
  getMessage(id: number): Promise<{ message?: unknown[] }>;
  fetchFaceEntity(id: number): Promise<{ q_des?: string; emoji_name_alias?: string[]; url?: string } | null>;
};
type Config = {
  wechat?: { whaleWebhook?: { managedLauncher?: { installDir?: string } } };
  socialV2?: {
    voice?: { ffmpegPath?: string };
    media?: ModelLimits & {
      maxBytes?: number;
      maxCount?: number;
      maxPixels?: number;
      normalize?: boolean;
      normalizeTimeoutMs?: number;
    };
  };
};
type Message = { messageId?: string | number; seq?: number; media?: Media[] };
export interface MediaPipelineOptions {
  rootDir?: string;
  getCfg?(): Config;
  getCurrentMode(): string;
  getBot(): Bot | null;
  getBotForMedia?: ((media: Media, opts: FetchOptions) => Bot | null) | null;
  getSocialV2(): { conversations: ReadonlyMap<string, unknown> };
  getSocialV2State(key: string): { unread: Message[]; recentMessages: Message[] } | null;
  getMessageMediaStore(): ReadonlyMap<string, ReadonlyMap<string | number, Media[]>>;
  extractMediaFromSegments(segments: unknown[]): Media[];
  log?(line: string): void;
}

/**
 * QQ 媒体（图片 / 表情 / 音视频）抓取、校验与模型归一化管线 (src/bridge/media-pipeline.js)
 */
import { fallbackChannel } from '../runtime-error-telemetry.js';
import { createHash } from 'node:crypto';

/**
 * Antigravity 客户端 MCP 工具内联返回总原始字节安全预算（120 KB raw ≈ 160 KB base64）：
 * 留足 JSON 包裹与 selfReferenceImage 余量，防止多图消息超过客户端 ~200 KB 内联阈值被转存至工作区外临时文件。
 */
export const DEFAULT_INLINE_MCP_TOTAL_BYTES = 120 * 1024;

function hasGifHeader(buf: Buffer) {
  const signature = buf.toString('ascii', 0, 6);
  return signature === 'GIF87a' || signature === 'GIF89a';
}

export function computeAdaptiveInlineMediaLimits({ visualCount = 1, remainingCount = 1, remainingTotalBytes = 0, baseLimits = {} }: Adaptive = {}) {
  const count = Math.max(1, Math.round(Number(visualCount) || 1));
  const remCnt = Math.max(1, Math.round(Number(remainingCount) || 1));
  const totalBudget = Number(remainingTotalBytes) > 0 ? Math.round(Number(remainingTotalBytes)) : 0;
  if (!totalBudget) return {};
  const baseEdge = Number(baseLimits.maxLongEdge) > 0 ? Number(baseLimits.maxLongEdge) : 1280;
  const baseBytes = Number(baseLimits.maxModelBytes) > 0 ? Number(baseLimits.maxModelBytes) : 1024 * 1024;
  if (count <= 1) {
    return {
      maxModelBytes: Math.min(baseBytes, Math.max(24 * 1024, totalBudget)),
      maxLongEdge: Math.min(baseEdge, 1152),
    };
  }
  const perItemBytes = Math.max(18 * 1024, Math.floor(totalBudget / remCnt));
  const edgeCap = count === 2 ? 800 : count === 3 ? 640 : 512;
  return {
    maxModelBytes: Math.min(baseBytes, perItemBytes),
    maxLongEdge: Math.min(baseEdge, edgeCap),
    gifTile: count >= 3 ? 140 : 176,
  };
}

export function mimeFromBuffer(buf: Buffer) {
  if (!buf || buf.length < 12) return 'image/jpeg';
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (hasGifHeader(buf)) return 'image/gif';
  if (
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50
  )
    return 'image/webp';
  return 'image/jpeg';
}

export function mimeFromUrl(url: unknown, fallback = 'image/jpeg') {
  try {
    const pathname = new URL(String(url)).pathname.toLowerCase();
    if (pathname.endsWith('.png')) return 'image/png';
    if (pathname.endsWith('.webp')) return 'image/webp';
    if (pathname.endsWith('.gif')) return 'image/gif';
    if (pathname.endsWith('.jpg') || pathname.endsWith('.jpeg')) return 'image/jpeg';
  } catch (cause) {
    fallbackChannel.publish('bridge.media-pipeline:lookup:mimeFromUrl.URL', cause);
  }
  return fallback;
}

export function getImageDimensions(buf: Buffer) {
  if (!buf || buf.length < 24) return null;
  try {
    if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
      return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
    }
    if (hasGifHeader(buf)) {
      return { width: buf.readUInt16LE(6), height: buf.readUInt16LE(8) };
    }
    if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
      let offset = 2;
      while (offset + 9 < buf.length) {
        if (buf[offset] !== 0xff) {
          offset += 1;
          continue;
        }
        const marker = buf[offset + 1]!;
        if (marker === 0xd8 || marker === 0xd9 || (marker >= 0xd0 && marker <= 0xd7)) {
          offset += 2;
          continue;
        }
        const len = buf.readUInt16BE(offset + 2);
        if (len < 2) return null;
        if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
          return { height: buf.readUInt16BE(offset + 5), width: buf.readUInt16BE(offset + 7) };
        }
        offset += 2 + len;
      }
    }
    if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
      const fourcc = buf.toString('ascii', 12, 16);
      if (fourcc === 'VP8X' && buf.length >= 30) {
        const width = 1 + buf[24]! + (buf[25]! << 8) + (buf[26]! << 16);
        const height = 1 + buf[27]! + (buf[28]! << 8) + (buf[29]! << 16);
        return { width, height };
      }
      if (fourcc === 'VP8L' && buf.length >= 25) {
        const bits = [buf[21], buf[22], buf[23], buf[24]];
        const width = 1 + (((bits[1]! & 0x3f) << 8) | bits[0]!);
        const height = 1 + (((bits[3]! & 0x0f) << 10) | (bits[2]! << 2) | ((bits[1]! & 0xc0) >> 6));
        return { width, height };
      }
      if (fourcc === 'VP8 ' && buf.length >= 30) {
        const width = buf.readUInt16LE(26) & 0x3fff;
        const height = buf.readUInt16LE(28) & 0x3fff;
        return { width, height };
      }
    }
  } catch (cause) {
    fallbackChannel.publish('bridge.media-pipeline:lookup:getImageDimensions.readUInt32BE', cause);
  }
  return null;
}

export function base64FromMaybe(value: unknown) {
  if (typeof value !== 'string') return null;
  const s = value.trim();
  if (!s) return null;
  if (s.startsWith('base64://')) return s.slice('base64://'.length).replace(/\s/g, '');
  if (s.startsWith('data:image/')) {
    const idx = s.indexOf(',');
    if (idx >= 0) return s.slice(idx + 1).replace(/\s/g, '');
  }
  if (/^[A-Za-z0-9+/=\s]+$/.test(s)) return s.replace(/\s/g, '');
  return null;
}

export function isProbablySafeImageFileRef(file: unknown) {
  const s = String(file ?? '').trim();
  if (!s || s.length > 512) return false;
  if (/[\u0000-\u001f\u007f]/.test(s)) return false;
  if (/[\\/]/.test(s)) return false;
  if (/^[a-zA-Z]:/.test(s)) return false;
  if (/^(file|https?|base64|data):/i.test(s)) return false;
  if (s.includes('..')) return false;
  return /^[\w.+=@-]+$/.test(s);
}

export function isSafeOneBotAvRpcRef(file: unknown) {
  const s = String(file ?? '').trim();
  if (!s || s.length > 512) return false;
  if (/[\u0000-\u001f\u007f]/.test(s)) return false;
  if (s.includes('\\') || s.includes('..')) return false;
  if (/^[a-zA-Z]:/.test(s)) return false;
  if (/^(file|https?|base64|data):/i.test(s)) return false;
  return /^\/?[\w.{}+=@-]+$/.test(s);
}

export function emojiCdnCandidates(emojiId: unknown) {
  const id = String(emojiId ?? '').trim();
  if (!/^[0-9a-f]{16,64}$/i.test(id)) return [];
  return [`https://gxh.vip.qq.com/club/item/parcel/item/${id.slice(0, 2)}/${id}/raw300.gif`];
}

export function emojiIdFromFileName(file: unknown) {
  const match = /(?:^|[^0-9a-f])([0-9a-f]{32})\.(?:gif|png|jpe?g|webp)$/i.exec(String(file ?? '').trim());
  return match ? match[1]! : '';
}

export function isSafeLocalMediaPath(_filePath: unknown) {
  return false;
}
import type { normalizeImageForModel } from '../media-normalize.js';
type Prepared = Awaited<ReturnType<typeof normalizeImageForModel>> | null;
export function appendFace(
  prep: Prepared,
  totalBytes: number,
  effectiveTotalCap: number,
  out: MediaData[],
  displayIndex: number,
  media: Media,
  face: { text?: string | undefined },
) {
  if (prep?.ok) {
    if (totalBytes + prep.buffer.length > effectiveTotalCap) {
      out.push({
        index: displayIndex,
        kind: 'face',
        faceId: media.faceId ? String(media.faceId) : undefined,
        text: `（图片总大小超限，已跳过；可传 imageIndex=${displayIndex} 单独查看）`,
      });
      return null;
    }
    totalBytes += prep.buffer.length;
    out.push({
      index: displayIndex,
      kind: 'face',
      faceId: media.faceId ? String(media.faceId) : undefined,
      ...animationFields(prep),
      mimeType: prep.mimeType,
      data: prep.buffer.toString('base64'),
      sha8: createHash('sha256').update(prep.buffer).digest('hex').slice(0, 8),
      text: [face.text || '', prep.note ? `（${prep.note}）` : ''].filter(Boolean).join(' '),
    });
  } else if (prep && !prep.ok) {
    out.push({
      index: displayIndex,
      kind: 'face',
      faceId: media.faceId ? String(media.faceId) : undefined,
      text: `（获取失败：${prep.error}）`,
    });
  } else {
    out.push({
      index: displayIndex,
      kind: 'face',
      faceId: media.faceId ? String(media.faceId) : undefined,
      text: face.text || `[表情#${media.faceId}]`,
    });
  }
  return totalBytes;
}
export function appendImage(
  prep: Prepared,
  totalBytes: number,
  effectiveTotalCap: number,
  out: MediaData[],
  displayIndex: number,
  base: Omit<MediaData, 'text'>,
  noun: string,
  failInfo: { reason?: string },
) {
  if (prep?.ok) {
    if (totalBytes + prep.buffer.length > effectiveTotalCap) {
      out.push({
        ...base,
        text: `（${noun}总大小超限，已跳过；可传 imageIndex=${displayIndex} 单独查看）`,
      });
      return null;
    }
    totalBytes += prep.buffer.length;
    out.push({
      ...base,
      ...animationFields(prep),
      mimeType: prep.mimeType,
      data: prep.buffer.toString('base64'),
      text: prep.note ? `（${prep.note}）` : '',
      ...(prep.isLongImage === true
        ? {
            isLongImage: true,
            originalSize: prep.originalSize,
            aspectRatio: prep.aspectRatio,
            sliceAxis: prep.sliceAxis,
            sliceCount: prep.sliceCount,
            sliceOverlapPx: prep.sliceOverlapPx,
            ...(prep.sliceIndex ? { sliceIndex: prep.sliceIndex } : {}),
            ...(prep.sliceRange ? { sliceRange: prep.sliceRange } : {}),
            ...(typeof prep.hasMoreSlices === 'boolean' ? { hasMoreSlices: prep.hasMoreSlices } : {}),
            ...(prep.nextSliceIndex != null ? { nextSliceIndex: prep.nextSliceIndex } : {}),
            ...(prep.autoSlicedFirstPage ? { autoSlicedFirstPage: true } : {}),
          }
        : prep.isLongImage === false
          ? { isLongImage: false, originalSize: prep.originalSize, sliceCount: 1, sliceIndex: 1 }
          : {}),
    });
  } else if (prep && !prep.ok) {
    out.push({ ...base, text: `（${noun}获取失败：${prep.error}）` });
  } else {
    out.push({
      ...base,
      text: `（${noun}获取失败${failInfo.reason ? `：${failInfo.reason}` : ''}）`,
    });
  }
  return totalBytes;
}
