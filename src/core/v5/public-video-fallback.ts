import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { sniffVideoContainer } from './social-video-format.js';
import { ssrfSafeRequest, videoTooLarge, type RequestHooks } from './public-video-request.js';

export type YtDlpFallback = (
  url: string, outFile: string, maxBytes: number, maxDurationSec: number,
) => boolean | Promise<boolean>;

export interface FallbackOptions extends RequestHooks {
  signal?: AbortSignal;
  ytDlpFallbackFn?: YtDlpFallback | null;
  allowYtDlpFallback?: boolean;
}

type Video = { url?: string; has_drm?: boolean; availability?: string; protocol?: string; is_live?: boolean };
type Listing = Video & { formats?: Video[]; entries?: Listing[] };

function isPublic(video: Video) {
  return !video.has_drm && !video.is_live && (!video.availability || video.availability === 'public');
}

function selectVideo(json: string, snapshot: string, page: string) {
  let result: Listing;
  try {
    result = JSON.parse(json);
  } catch {
    return null;
  }
  if (!result || !isPublic(result)) return null;
  const item = result.entries?.[0] ?? result;
  if (!isPublic(item)) return null;
  const formats = Array.isArray(item.formats) ? [...item.formats].reverse() : [];
  for (const media of [item, ...formats]) {
    if (!media?.url || !isPublic(media) || !URL.canParse(media.url)) continue;
    if (media.protocol && !['http', 'https'].includes(media.protocol)) continue;
    const url = new URL(media.url);
    if (!['http:', 'https:'].includes(url.protocol)) continue;
    if (url.origin !== new URL(snapshot).origin) return url.href;
    if (url.href !== snapshot) return new URL(url.pathname + url.search, page).href;
  }
  return null;
}

function parseWithLocalTool(snapshot: string, relay: string, cwd: string, signal?: AbortSignal) {
  // Only parse a previously validated document. The child cannot use its network
  // client to follow a playlist or redirect outside the one-document snapshot.
  const args = [
    '--ignore-config', '--no-plugin-dirs', '--no-cache-dir', '--no-exec', '--no-playlist',
    '--skip-download', '--flat-playlist', '--no-warnings', '--dump-single-json',
    '--use-extractors', 'generic', '--force-generic-extractor', '--proxy', relay,
    '--socket-timeout', '3', '--retries', '0', '--', snapshot,
  ];
  const env: NodeJS.ProcessEnv = { NO_PROXY: '', no_proxy: '' };
  for (const name of ['PATH', 'SystemRoot', 'WINDIR', 'PATHEXT', 'TMPDIR', 'TMP', 'TEMP'])
    if (process.env[name]) env[name] = process.env[name];
  return new Promise<string>((resolve, reject) => {
    execFile('yt-dlp', args, { env, cwd, signal, timeout: 15_000, windowsHide: true, maxBuffer: 2 * 1024 * 1024 },
      (error, output) => {
        if (signal?.aborted) reject(signal.reason);
        else resolve(error ? '' : output);
      });
  });
}

// Loopback serves exactly one input document to a local, optional metadata
// extractor. No upstream forwarding, cookies, source URL or credentials.
export async function parseLocalVideoMetadata(html: string, page: string, cwd: string, signal?: AbortSignal) {
  const snapshot = 'http://video.invalid/' + randomUUID();
  const server = http.createServer((req, res) => {
    if (req.method !== 'GET' || req.url !== snapshot) {
      res.writeHead(403).end();
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', Connection: 'close' }).end(html);
  });
  server.on('connect', (_req, socket) => socket.destroy());
  try {
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    const endpoint = server.address();
    if (!endpoint || typeof endpoint === 'string') return null;
    const relay = 'http://127.0.0.1:' + endpoint.port;
    const json = await parseWithLocalTool(snapshot, relay, cwd, signal);
    return json ? selectVideo(json, snapshot, page) : null;
  } finally {
    server.close();
    server.closeAllConnections();
  }
}

async function readProvidedVideo(file: string, limit: number) {
  const info = await fs.lstat(file).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error;
    return null;
  });
  if (!info?.isFile() || info.nlink !== 1) return null;
  if (info.size > limit) throw videoTooLarge(limit);
  return fs.readFile(file);
}

function eligible(html: string, page: string) {
  if (!html.trim() || !/<(?:html|head|body|title|video|script|div|meta|!doctype)\b/i.test(html)) return false;
  if (/(?:^|[./])(?:login|accounts?|passport|signin)(?:[./?]|$)/i.test(page)) return false;
  if (/type\s*=\s*["']password|login_required|login required|requires? login|access denied|private video|members only|请先登录|仅自己可见|付费观看/i.test(html)) return false;
  return !/["'](?:is_drm|has_drm|is_pay|is_private|requires_login)["']\s*:\s*(?:true|1)/i.test(html);
}

export async function publicVideoFallback(
  html: string, original: string, page: string, cacheDir: string, opts: FallbackOptions, limit: number, maxSec: number,
) {
  const hook = opts.ytDlpFallbackFn;
  if (opts.allowYtDlpFallback === false || (!hook && opts.fetchFn) || !eligible(html, page)) return null;
  opts.signal?.throwIfAborted();
  const dir = await fs.mkdtemp(path.join(cacheDir, 'fallback-'));
  try {
    let buffer: Buffer | null;
    if (hook) {
      const file = path.join(dir, 'video.mp4');
      if (!await hook(original, file, limit, maxSec)) return null;
      opts.signal?.throwIfAborted();
      buffer = await readProvidedVideo(file, limit);
    } else {
      const target = await parseLocalVideoMetadata(html, page, dir, opts.signal);
      if (!target) return null;
      const reply = await ssrfSafeRequest(target, { ...opts, maxBytes: limit, timeoutMs: 60_000 });
      if (reply.statusCode !== 200) throw new Error('视频流返回非视频内容 (HTTP ' + reply.statusCode + ')');
      buffer = reply.buffer;
    }
    if (!buffer || !sniffVideoContainer(buffer)) return null;
    return { buffer, metadata: { platform: 'yt-dlp', title: '', author: '', durationSec: 0 } };
  } finally {
    await fs.rm(dir, { recursive: true, force: true, maxRetries: 3 });
  }
}
