import { fallbackChannel } from '../runtime-error-telemetry.js';
import {
  type Counts,
  currentVector,
  requestVector,
  type VectorOptions,
  hashTextShort,
  normalizeToFloat32,
  resolveActiveModel,
} from './vector-math.js';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const MAX_QUERY_CACHE = 128;

type IndexReader = {
  reload(): boolean;
  model(): string;
  refresh(): void;
};
export function createVectorQueries(
  semanticAux: VectorOptions['semanticAux'],
  isReadyForActiveModel: () => string,
  scoreWithQueryVec: (vector: Float32Array) => Map<string, number> | null,
) {
  const queryVecCache = new Map<string, Float32Array>();
  const inFlight = new Map<string, Promise<Float32Array | null>>();
  function getCachedQueryVec(cacheKey: string) {
    if (!queryVecCache.has(cacheKey)) return null;
    const val = queryVecCache.get(cacheKey)!;
    queryVecCache.delete(cacheKey);
    queryVecCache.set(cacheKey, val);
    return val;
  }

  function setCachedQueryVec(cacheKey: string, vec: Float32Array) {
    queryVecCache.delete(cacheKey);
    queryVecCache.set(cacheKey, vec);
    while (queryVecCache.size > MAX_QUERY_CACHE) {
      const oldest = queryVecCache.keys().next().value;
      if (oldest === undefined) break;
      queryVecCache.delete(oldest);
    }
  }

  async function query(input = '', { timeoutMs = 1200 } = {}) {
    const q = String(input || '').trim();
    if (!q) return null;
    const activeModel = isReadyForActiveModel();
    if (!activeModel || !semanticAux) return null;
    const cacheKey = `${activeModel}\0${q.toLowerCase().slice(0, 160)}`;
    const cached = getCachedQueryVec(cacheKey);
    if (cached) return scoreWithQueryVec(cached);

    let pending = inFlight.get(cacheKey);
    if (!pending) {
      pending = (async () => {
        try {
          const vec = await requestVector(
            semanticAux,
            q.slice(0, 240),
            Math.max(100, Math.min(5000, Number(timeoutMs) || 1200)),
          );
          const norm = normalizeToFloat32(vec);
          if (norm) setCachedQueryVec(cacheKey, norm);
          return norm;
        } catch {
          return null;
        } finally {
          inFlight.delete(cacheKey);
        }
      })();
      inFlight.set(cacheKey, pending);
    }
    const qVec = await pending;
    return qVec ? scoreWithQueryVec(qVec) : null;
  }

  function getSync(input = '') {
    const q = String(input || '').trim();
    if (!q) return null;
    const activeModel = isReadyForActiveModel();
    if (!activeModel || !semanticAux) return null;
    const cacheKey = `${activeModel}\0${q.toLowerCase().slice(0, 160)}`;
    const cached = getCachedQueryVec(cacheKey);
    if (cached) return scoreWithQueryVec(cached);
    // 热路径零阻塞：未命中时后台异步预热，本次直接回退原词法逻辑
    void query(q, { timeoutMs: 1200 }).catch((cause) => fallbackChannel.publish('vector-index:query:prewarm', cause));
    return null;
  }

  return {
    query,
    getSync,
    clear() {
      queryVecCache.clear();
      inFlight.clear();
    },
  };
}
interface SyncPolicy<Entry> {
  defaultLimit: number;
  yieldEvery?: number;
  eligible: (entry: Entry) => boolean;
  textOf: (entry: Entry) => string;
  diagnostic: (stage: string, action: string) => string;
}
export function createVectorSync<Entry extends { id: string }>(
  filePath: string,
  index: IndexReader,
  { getCfg, semanticAux }: VectorOptions,
  { defaultLimit, yieldEvery, eligible, textOf, diagnostic }: SyncPolicy<Entry>,
) {
  let syncInFlight: Promise<Counts> | null = null;
  async function syncMissing(entries: Entry[] = [], { maxPerRun = defaultLimit, timeoutMs = 2000 } = {}) {
    if (!filePath || !Array.isArray(entries) || entries.length === 0) {
      return { processed: 0, embedded: 0, skipped: 0, failed: 0 };
    }
    const cfg = typeof getCfg === 'function' ? getCfg() : {};
    const activeModel = resolveActiveModel(cfg);
    if (!activeModel || !semanticAux || typeof semanticAux.embedText !== 'function') {
      return { processed: 0, embedded: 0, skipped: 0, failed: 0 };
    }
    if (syncInFlight) return syncInFlight;
    const run = (async () => {
      await Promise.resolve();
      index.reload();
      const existingItems: Record<string, unknown> = Object.create(null);
      const existingHashes: Record<string, unknown> = Object.create(null);
      // A read failure must not turn a partial batch into a replacement index.
      try {
        const disk = JSON.parse(await fs.promises.readFile(filePath, 'utf8'));
        if ((disk?.model ?? index.model()) === activeModel) {
          if (disk?.items && typeof disk.items === 'object' && !Array.isArray(disk.items)) {
            Object.assign(existingItems, disk.items);
          }
          if (disk?.hashes && typeof disk.hashes === 'object') {
            Object.assign(existingHashes, disk.hashes);
          }
        }
      } catch (cause) {
        if ((cause as NodeJS.ErrnoException)?.code !== 'ENOENT') {
          fallbackChannel.publish(diagnostic('lookup', 'parse'), cause);
          if (!(cause instanceof SyntaxError)) throw cause;
        }
      }
      const limit = Math.max(1, Math.min(200, Number(maxPerRun) || defaultLimit));
      const toEmbed = [];
      let skipped = 0;
      for (const e of entries) {
        if (!e || !eligible(e) || !e.id) continue;
        const text = textOf(e);
        if (!text) {
          skipped += 1;
          continue;
        }
        const h = hashTextShort(text);
        if (currentVector(existingItems[e.id], existingHashes[e.id], h)) {
          skipped += 1;
          continue;
        }
        toEmbed.push({ id: String(e.id), text, hash: h });
        if (toEmbed.length >= limit) break;
      }
      if (toEmbed.length === 0) {
        return { processed: 0, embedded: 0, skipped, failed: 0 };
      }
      let embedded = 0;
      let failed = 0;
      for (const [i, item] of toEmbed.entries()) {
        if (yieldEvery && i > 0 && i % yieldEvery === 0) await new Promise((r) => setImmediate(r));
        try {
          const vec = await requestVector(
            semanticAux,
            item.text,
            Math.max(200, Math.min(8000, Number(timeoutMs) || 2000)),
          );
          if (Array.isArray(vec) && vec.length > 0) {
            existingItems[item.id] = vec.map((n) => Number(Number(n).toFixed(6)) || 0);
            existingHashes[item.id] = item.hash;
            embedded += 1;
          } else {
            failed += 1;
          }
        } catch {
          failed += 1;
        }
      }
      if (embedded > 0) {
        await fs.promises.mkdir(path.dirname(filePath), { recursive: true });
        const tmp = `${filePath}.${process.pid}.${crypto.randomBytes(3).toString('hex')}.tmp`;
        try {
          await fs.promises.writeFile(
            tmp,
            JSON.stringify({
              model: activeModel,
              updatedAt: Date.now(),
              items: existingItems,
              hashes: existingHashes,
            }),
            'utf8',
          );
          await fs.promises.rename(tmp, filePath);
        } finally {
          try {
            await fs.promises.rm(tmp, { force: true });
          } catch (cause) {
            fallbackChannel.publish(diagnostic('cleanup', 'unlinkSync'), cause);
          }
        }
        index.refresh();
      }
      return { processed: toEmbed.length, embedded, skipped, failed };
    })().finally(() => {
      if (syncInFlight === run) syncInFlight = null;
    });
    syncInFlight = run;
    return run;
  }

  return syncMissing;
}
