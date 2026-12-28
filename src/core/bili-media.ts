export type Photo = { imageUrl: string; localImagePath?: string };
type RawPhoto = { img_src?: string; src?: string; url?: string };
type Reply = {
  rpid_str?: string;
  rpid?: number;
  member?: { mid?: number; uname?: string };
  content?: { message?: string; pictures?: RawPhoto[] };
  like?: number;
  rcount?: number;
  replies?: Reply[];
};
export type Comment = {
  rpid: string;
  mid: string;
  uname: string;
  message: string;
  like: number;
  rcount: number;
  tag?: string;
  parent?: string;
  pictures?: Photo[];
};
type Replies = { top_replies?: Reply[]; upper?: { top?: Reply }; replies?: Reply[] };
type Media = {
  archive?: { title?: string; aid?: string | number; cover?: string };
  article?: { title?: string };
  opus?: { summary?: { text?: string }; pics?: RawPhoto[] };
  draw?: { items?: RawPhoto[] };
};
type Dynamic = {
  id_str?: string;
  basic?: { comment_type?: number; comment_id_str?: string };
  modules?: {
    module_author?: { pub_ts?: number };
    module_dynamic?: { major?: Media; desc?: { text?: string } };
  };
};
import { fallbackChannel } from './runtime-error-telemetry.js';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { safeFetchBuffer } from './safe-fetch.js';
import { sniffImage } from './media-normalize.js';
import { pruneMediaCache } from './native-media.js';
import { sanitizeUntrustedText } from './qq-model-view.js';

const allowed = (host: string) => /(?:^|\.)(?:hdslb\.com|bilivideo\.com|biliimg\.com)$/i.test(host);
const clean = (v: unknown) => sanitizeUntrustedText(v).trim().slice(0, 300);
function imageUrl(raw: unknown) {
  try {
    const url = new URL(String(raw).replace(/^\/\//, 'https://'));
    if (url.protocol === 'http:' && !url.port) url.protocol = 'https:';
    if (url.protocol === 'https:' && !url.port && !url.username && !url.password && allowed(url.hostname))
      return url.href;
  } catch (cause) {
    fallbackChannel.publish('bili-media:lookup:imageUrl.URL', cause);
  }
  return '';
}

export async function cachePictures(stateDir: string, items: Photo[], download = safeFetchBuffer) {
  const dir = path.join(stateDir, 'media-cache');
  const max = 4 * 1024 * 1024;
  const pending = new Map<string, Promise<void>>();
  const done = new Map<string, string>();
  const deadline = Date.now() + 6000;
  async function load(url: string) {
    const { buffer } = await download(url, max, {
      allowPorts: [443],
      allowHostname: allowed,
      httpsOnly: true,
    });
    if (Date.now() >= deadline || !buffer?.length || buffer.length > max) return;
    const info = sniffImage(buffer);
    if (!(info && info.width > 0 && info.height > 0 && info.width * info.height <= 16000000)) return;
    const name =
      'img_' + crypto.createHash('sha256').update(buffer).digest('hex').slice(0, 32) + '.' + info.format;
    const file = path.join(dir, name);
    await fs.mkdir(dir, { recursive: true });
    if ((await fs.lstat(dir)).isSymbolicLink()) return;
    try {
      await fs.writeFile(file, buffer, { flag: 'wx', mode: 0o600 });
    } catch (e) {
      if (
        !e ||
        typeof e !== 'object' ||
        !('code' in e) ||
        e.code !== 'EEXIST' ||
        !(await fs.lstat(file)).isFile()
      )
        return;
      if ((await fs.stat(file)).size !== buffer.length || !(await fs.readFile(file)).equals(buffer))
        return;
      await fs.utimes(file, new Date(), new Date());
    }
    return file;
  }
  for (const item of items) {
    const url = imageUrl(item.imageUrl);
    if (!url) continue;
    if (!pending.has(url) && pending.size >= 3) continue;
    if (!pending.has(url))
      pending.set(
        url,
        load(url)
          .then((file) => {
            if (file) done.set(url, file);
          })
          .catch((cause) => fallbackChannel.publish('bili-media:fallback:cachePictures.then', cause)),
      );
  }
  if (!pending.size) return;
  let timer: NodeJS.Timeout | undefined;
  await Promise.race([
    Promise.all([...pending.values()]),
    new Promise((resolve) => {
      timer = setTimeout(resolve, 6000);
    }),
  ]).finally(() => clearTimeout(timer));
  for (const item of items) {
    const file = done.get(imageUrl(item.imageUrl));
    if (file) item.localImagePath = file;
  }
  try {
    pruneMediaCache(dir);
  } catch (cause) {
    fallbackChannel.publish('bili-media:fallback:cachePictures.pruneMediaCache', cause);
  }
}

function pictures(list?: RawPhoto[]): Photo[] {
  return (Array.isArray(list) ? list : [])
    .slice(0, 9)
    .map((p) => ({ imageUrl: imageUrl(p?.img_src || p?.src || p?.url) }))
    .filter((p) => p.imageUrl);
}

export function selectComments(
  data: Replies,
  {
    query = '',
    picturesOnly,
    limit = 10,
  }: { query?: string; picturesOnly?: boolean; limit?: number } = {},
) {
  const needle = clean(query).toLowerCase();
  const result: Comment[] = [];
  const seen = new Set();
  function add(r: Reply | undefined, tag: string, parent?: string) {
    if (!r || result.length >= limit) return;
    const rpid = String(r.rpid_str ?? r.rpid ?? '');
    if (rpid && seen.has(rpid)) return;
    seen.add(rpid);
    const uname = clean(r.member?.uname);
    const message = clean(r.content?.message);
    const pics = pictures(r.content?.pictures);
    if (
      (!picturesOnly || pics.length) &&
      (!needle || [uname, message].some((v) => v.toLowerCase().includes(needle)))
    ) {
      result.push({
        rpid,
        mid: String(r.member?.mid ?? ''),
        uname,
        message,
        like: Number(r.like || 0),
        rcount: Number(r.rcount || 0),
        ...(tag && { tag }),
        ...(parent && { parent }),
        ...(pics.length && { pictures: pics }),
      });
    }
    if (!parent && rpid && Array.isArray(r.replies)) for (const child of r.replies) add(child, '', rpid);
  }
  for (const r of data.top_replies || []) add(r, '置顶');
  add(data.upper?.top, 'UP置顶');
  for (const r of data.replies || []) add(r, '');
  return result;
}

export function dynamicSummary(item: Dynamic) {
  const desc = item.basic || {};
  const modules = item.modules || {};
  const main = modules.module_dynamic || {};
  const major = main.major || {};
  const archive = major.archive;
  const dynamicId = String(item.id_str || '');
  return {
    dynamicId,
    publishedAt: Number(modules.module_author?.pub_ts || 0),
    summary: clean(
      main.desc?.text || archive?.title || major.article?.title || major.opus?.summary?.text,
    ),
    commentType: Number(desc.comment_type || (archive ? 1 : 17)),
    commentOid: String(desc.comment_id_str || archive?.aid || dynamicId),
    pictures: pictures(
      major.draw?.items || major.opus?.pics || (archive?.cover ? [{ src: archive.cover }] : []),
    ),
  };
}
