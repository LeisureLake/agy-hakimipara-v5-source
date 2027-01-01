import { isIP } from 'node:net';
import { looksLikeImageBuffer } from './safe-fetch.js';

const ENDPOINT = 'https://vision.googleapis.com/v1/images:annotate';
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const MAX_REPLY_CHARS = 900;
const TOO_LARGE = 'Google 搜图结果过大，请换张图片再试。';
const CANCELLED = 'Google 搜图已取消。';

type Row = Record<string, unknown>;
type SearchOptions = {
  buffer?: unknown;
  apiKey?: unknown;
  source?: string;
  timeoutMs?: number;
  maxResults?: number;
  signal?: AbortSignal | undefined;
  fetchImpl?: ((url: string, init: RequestInit) => Response | Promise<Response>) | undefined;
};

export class GoogleWebDetectionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GoogleWebDetectionError';
  }
}

// Only this module can create errors whose messages are safe to show in chat.
class PublicFailure extends GoogleWebDetectionError {}

function serviceError(code?: unknown) {
  switch (Number(code)) {
    case 7: case 16: case 401: case 403:
      return new PublicFailure('Google 搜图未获授权，请管理员检查密钥和 Cloud Vision API 的启用状态。');
    case 8: case 429:
      return new PublicFailure('Google 搜图请求受限，请稍后再试或检查配额。');
    case 3: case 400:
      return new PublicFailure('Google 未接受搜图请求，请检查图片格式和密钥配置。');
    default:
      return new PublicFailure('Google 搜图暂时不可用，请稍后再试。');
  }
}

function isRow(value: unknown): value is Row {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function annotation(raw: unknown): Row {
  if (!isRow(raw) || !Array.isArray(raw.responses)) throw serviceError();
  const first: unknown = raw.responses[0];
  if (!isRow(first)) throw serviceError();
  if (first.error) throw serviceError(isRow(first.error) ? first.error.code : undefined);
  return isRow(first.webDetection) ? first.webDetection : {};
}

function discard(stream: { cancel(): Promise<void> }) {
  // Cleanup failure must not obscure a timeout or disclose the upstream message.
  void stream.cancel().catch(() => undefined);
}

export async function readSearchJson(response: Response, signal: AbortSignal, maximum = MAX_RESPONSE_BYTES): Promise<unknown> {
  const body = response.body;
  if (!body) throw serviceError(response.status);
  if (signal.aborted || response.redirected || !response.ok || Number(response.headers.get('content-length')) > maximum) {
    discard(body);
    if (!response.ok) throw serviceError(response.status);
    throw new PublicFailure(signal.aborted ? CANCELLED : TOO_LARGE);
  }
  const reader = body.getReader();
  const cancel = () => discard(reader);
  signal.addEventListener('abort', cancel, { once: true });
  let bytes = Buffer.allocUnsafe(8192);
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      const next = size + value.byteLength;
      if (next > maximum) {
        cancel();
        throw new PublicFailure(TOO_LARGE);
      }
      if (next > bytes.length) {
        const grown = Buffer.allocUnsafe(Math.min(maximum, Math.max(next, bytes.length * 2)));
        bytes.copy(grown, 0, 0, size);
        bytes = grown;
      }
      bytes.set(value, size);
      size = next;
    }
    return JSON.parse(bytes.toString('utf8', 0, size));
  } finally {
    signal.removeEventListener('abort', cancel);
    reader.releaseLock();
  }
}

const entities: Record<string, string> = { '&amp;': '&', '&quot;': '"', '&apos;': "'", '&#39;': "'", '&nbsp;': ' ' };

function sensitive(value: string, key: string) {
  // Reject encoded secrets and control sequences without changing a displayed link.
  for (let depth = 0; depth <= 2; depth++) {
    if ((key && value.includes(key)) || /[\p{Cc}\p{Cf}<>\[\]\\]|CQ:/iu.test(value)) return true;
    if (!/%[0-9a-f]{2}/i.test(value)) return false;
    try {
      value = decodeURIComponent(value);
    } catch {
      return true;
    }
  }
  return true;
}

function cleanText(raw: unknown, key: string, limit: number) {
  if (typeof raw !== 'string' || (key && raw.includes(key))) return '';
  const value = raw.slice(0, 512)
    .replace(/<[^>]*>/g, '')
    .replace(/&(?:#\w+|[a-z]+);/gi, entity => entities[entity.toLowerCase()] ?? ' ')
    .replace(/[\p{Cc}\p{Cf}<>\[\]]/gu, ' ')
    .replace(/@/g, '＠').replace(/\s+/g, ' ').trim();
  if (sensitive(value, key) || /(?:[a-z]+:\/\/|www\.)/i.test(value)) return '';
  return [...value].slice(0, limit).join('');
}

function publicHost(host: string) {
  return !isIP(host) && host.includes('.') && !/\.(localhost|local|internal|lan|home|arpa)$/i.test(host)
    && host.split('.').every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label));
}

// These are display strings only. Never resolve, follow or attach credentials to result URLs.
function resultUrl(raw: unknown, key: string) {
  if (typeof raw !== 'string' || raw.length > 400 || !/^https?:\/\/[^/@?#]+(?:[/?#]|$)/i.test(raw)
      || /\s/.test(raw) || sensitive(raw, key)) return '';
  try {
    const url = new URL(raw);
    if (url.port || !publicHost(url.hostname.replace(/\.$/, ''))) return '';
    for (const name of url.searchParams.keys()) {
      if (/^(?:key|api[-_]?key|access_token|token|password|signature|auth)$/i.test(name)) return '';
    }
    url.hash = '';
    return url.href.length <= 400 && !sensitive(url.href, key) ? url.href : '';
  } catch {
    return '';
  }
}

function rows(value: unknown): Row[] {
  return Array.isArray(value) ? value.slice(0, 20).filter(isRow) : [];
}

export function formatDetection(data: Row, key: string, limit: number, source: string) {
  const hints = [...new Set([
    ...rows(data.bestGuessLabels).map(x => cleanText(x.label, key, 30)),
    ...rows(data.webEntities).map(x => cleanText(x.description, key, 30)),
  ].filter(Boolean))].slice(0, 3);
  let reply = hints.length ? source + ' · 可能相关：' + hints.join('、') : source;
  const note = '\n匹配结果仅供参考，无法确认首发出处。';
  const groups = [
    ['匹配网页', rows(data.pagesWithMatchingImages)],
    ['同图', rows(data.fullMatchingImages)],
    ['局部匹配', rows(data.partialMatchingImages)],
    ['相似图', rows(data.visuallySimilarImages)],
  ] as const;
  const seen = new Set<string>();
  // Round robin keeps both page and image results when a site has many mirrors.
  for (let round = 0; round < limit && seen.size < limit; round++) {
    for (const [label, items] of groups) {
      if (seen.size >= limit) break;
      for (let item = items.shift(); item; item = items.shift()) {
        const url = resultUrl(item.url, key);
        if (!url || seen.has(url)) continue;
        const title = cleanText(item.pageTitle, key, 52);
        const line = '\n' + label + (title ? ' · ' + title : '') + '\n' + url;
        if (reply.length + line.length + note.length > MAX_REPLY_CHARS) continue;
        reply += line;
        seen.add(url);
        break;
      }
    }
  }
  if (!seen.size && !hints.length) return null;
  return reply + (seen.size ? note : '\n没有找到可用的匹配链接，可以换一张更清晰的图片再试。');
}

function checkedInput({ apiKey, buffer }: SearchOptions) {
  const key = typeof apiKey === 'string' ? apiKey.trim() : '';
  if (!/^[!-~]{1,512}$/.test(key)) throw new GoogleWebDetectionError('请管理员先配置 Google 搜图密钥。');
  validateSearchImage(buffer);
  return { key, buffer };
}

export function validateSearchImage(buffer: unknown): asserts buffer is Buffer {
  if (!Buffer.isBuffer(buffer) || !looksLikeImageBuffer(buffer)) {
    throw new GoogleWebDetectionError('请发送 JPEG、PNG、WebP 或 GIF 格式的图片。');
  }
  if (buffer.length > 6 * 1024 * 1024) throw new GoogleWebDetectionError('图片超过 6 MiB，请压缩后再试。');
}

export function imageExtension(buffer: Buffer) {
  const formats: Record<number, string> = { 137: 'png', 255: 'jpeg', 71: 'gif', 82: 'webp' };
  const ext = formats[buffer.readUInt8(0)];
  if (!ext) throw new GoogleWebDetectionError('图片格式不支持。');
  return ext;
}

export async function searchGoogleWeb(options: SearchOptions = {}): Promise<string> {
  const { key, buffer } = checkedInput(options);
  const source = options.source === '备用搜图 · Google Cloud Vision' ? options.source : 'Google Cloud Vision';
  const { fetchImpl = globalThis.fetch, signal, timeoutMs, maxResults } = options;
  if (signal?.aborted) throw new PublicFailure(CANCELLED);
  const limit = Math.min(10, Math.max(1, Math.round(Number(maxResults) || 3)));
  const timeout = Math.min(30000, Math.max(1, Math.round(Number(timeoutMs) || 15000)));
  const controller = new AbortController();
  const cancel = () => controller.abort();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    controller.signal.addEventListener('abort', () => {
      reject(new PublicFailure(signal?.aborted ? CANCELLED : 'Google 搜图超时，请稍后再试。'));
    }, { once: true });
    timer = setTimeout(cancel, timeout);
  });
  signal?.addEventListener('abort', cancel, { once: true });
  try {
    // Base64 and the bounded integer are JSON-safe. Avoid a second full scan of a large image.
    const body = '{"requests":[{"image":{"content":"' + buffer.toString('base64') +
      '"},"features":[{"type":"WEB_DETECTION","maxResults":' + limit + '}]}]}';
    const response = Promise.resolve(fetchImpl(ENDPOINT, {
      method: 'POST', redirect: 'error', signal: controller.signal,
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body,
    })).then(result => readSearchJson(result, controller.signal).then(annotation));
    return formatDetection(await Promise.race([deadline, response]), key, limit, source)
      ?? source + ' 没有找到可用的匹配链接，可以换一张更清晰的图片再试。';
  } catch (cause) {
    throw cause instanceof PublicFailure ? cause : serviceError();
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', cancel);
  }
}
