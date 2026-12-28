import { fallbackChannel } from '../runtime-error-telemetry.js';
type Id = string | number;
type Embedding = number[] | null;
type Embed = (query: string) => Embedding | Promise<Embedding>;
type VectorHit = { vector: Float32Array };
interface Store {
  prepareCached(sql: 'PRAGMA data_version'): { get(): { data_version: number } };
  prepareCached(sql: string): {
    all(ids: string): { fact_id: Id; vector_blob: Uint8Array | null; vector_json: string | null }[];
  };
}
function normalizedVector(raw: unknown) {
  if ((!Array.isArray(raw) && !(ArrayBuffer.isView(raw) && 'length' in raw)) || !raw.length) return null;
  const input = raw as ArrayLike<unknown>;
  const len = input.length;
  const values = new Float32Array(len);
  let sum = 0;
  for (let i = 0; i < len; i++) {
    const v = Number(input[i]) || 0;
    values[i] = v;
    sum += v * v;
  }
  const norm = Math.sqrt(sum);
  if (!Number.isFinite(norm) || !norm) return null;
  const inv = 1 / norm;
  for (let i = 0; i < len; i++) values[i] = values[i]! * inv;
  return values;
}

function decodeNormalizedVectorRow(blob: unknown, rawJson: unknown) {
  if (blob instanceof Uint8Array && blob.byteLength >= 4 && (blob.byteLength & 3) === 0) {
    const dim = blob.byteLength >>> 2;
    const aligned =
      (blob.byteOffset & 3) === 0
        ? new Float32Array(blob.buffer, blob.byteOffset, dim)
        : new Float32Array(Uint8Array.from(blob).buffer, 0, dim);
    const out = normalizedVector(aligned);
    if (out) return out;
  }
  if (typeof rawJson === 'string' && rawJson.length > 0) {
    try {
      return normalizedVector(JSON.parse(rawJson));
    } catch (cause) {
      fallbackChannel.publish('memory.vector-recall:lookup:decodeNormalizedVectorRow.parse', cause);
    }
  }
  return null;
}

// One instance per database. Visibility filtering stays in the caller.
export function createVectorRecall(db: Store, isClosed: () => boolean) {
  const RECENT_EMBED_QUERY_CACHE_MAX = 64;
  const RECENT_EMBED_QUERY_TTL_MS = 5 * 60_000;
  const recentEmbedQueryCache = new Map<string, { vec: number[]; at: number }>();
  const pendingQueries = new Map<string, { task: Promise<Embedding>; at: number }>();
  const factVectors = new Map<Id, VectorHit>();
  const embedIds = new WeakMap<Embed, number>();
  let nextEmbedId = 0;

  const FACT_VECTOR_CACHE_MAX = 2048;

  // Keep the visibility query independent of the vector cache. A warm lookup
  // should not transfer megabytes of JSON from SQLite just to compare strings.
  const readVersion = db.prepareCached('PRAGMA data_version');
  const readVectors = db.prepareCached(`
    SELECT fact_id, vector_blob, CASE WHEN vector_blob IS NULL THEN vector_json ELSE NULL END AS vector_json
    FROM memory_embeddings
    WHERE fact_id IN (SELECT value FROM json_each(?))
  `);
  let vectorVersion: number | undefined;

  function loadFactVectors(
    rows: readonly { id: Id }[],
    timing?: { vectorHits?: number; vectorReads?: number },
  ) {
    // Our only writer, upsertFactEmbedding, evicts by ID. A commit from another
    // connection invalidates even a replacement with the same ID, model and time.
    const version = readVersion.get().data_version;
    if (version !== vectorVersion) {
      factVectors.clear();
      vectorVersion = version;
    }
    const vectors = new Map<Id, VectorHit>();
    const missing = [];
    for (const { id } of rows) {
      const hit = factVectors.get(id);
      if (hit) {
        factVectors.delete(id);
        factVectors.set(id, hit);
        vectors.set(id, hit);
      } else {
        missing.push(id);
      }
    }
    if (timing) {
      timing.vectorHits = vectors.size;
      timing.vectorReads = missing.length;
    }
    if (missing.length) {
      for (const { fact_id: id, vector_blob: blob, vector_json: raw } of readVectors.all(
        JSON.stringify(missing),
      )) {
        const vector = decodeNormalizedVectorRow(blob, raw);
        if (!vector) continue;
        const hit = { vector };
        vectors.set(id, hit);
        if (vector.byteLength <= 65536) {
          factVectors.set(id, hit);
          if (factVectors.size > FACT_VECTOR_CACHE_MAX)
            factVectors.delete(factVectors.keys().next().value!);
        }
      }
    }
    return vectors;
  }

  function scoreFact(vector: Float32Array | undefined, query: Float32Array) {
    if (query.length !== vector?.length) return 0;
    let dot = 0;
    for (let i = 0; i < query.length; i++) dot += query[i]! * vector[i]!;
    return dot;
  }

  function requestEmbedding(key: string, q: string, embedFn: Embed) {
    const previous = pendingQueries.get(key);
    if (previous && Date.now() - previous.at < 15000) return previous.task;
    const pending = Promise.withResolvers<Embedding>();
    const task = pending.promise
      .then((vec) => {
        if (isClosed() || !Array.isArray(vec) || !vec.length) return null;
        if (pendingQueries.get(key)?.task === task) rememberQueryEmbedding(key, vec);
        return vec;
      })
      .finally(() => {
        if (pendingQueries.get(key)?.task === task) pendingQueries.delete(key);
      });
    pendingQueries.set(key, { task, at: Date.now() });
    if (pendingQueries.size > RECENT_EMBED_QUERY_CACHE_MAX)
      pendingQueries.delete(pendingQueries.keys().next().value!);
    // 先登记共享任务再启动请求，同步异常与异步失败都降级为文本召回。
    try {
      pending.resolve(embedFn(q));
    } catch (err) {
      pending.reject(err);
    }
    return task;
  }

  function getCachedQueryEmbedding(queryKey: string, nowMs = Date.now()) {
    const hit = recentEmbedQueryCache.get(queryKey);
    if (!hit) return null;
    if (nowMs - hit.at > RECENT_EMBED_QUERY_TTL_MS) {
      recentEmbedQueryCache.delete(queryKey);
      return null;
    }
    recentEmbedQueryCache.delete(queryKey);
    recentEmbedQueryCache.set(queryKey, hit);
    return hit.vec;
  }

  function rememberQueryEmbedding(queryKey: string, vec: number[]) {
    if (!queryKey || !Array.isArray(vec) || vec.length === 0) return;
    if (recentEmbedQueryCache.has(queryKey)) recentEmbedQueryCache.delete(queryKey);
    while (recentEmbedQueryCache.size >= RECENT_EMBED_QUERY_CACHE_MAX) {
      const oldestKey = recentEmbedQueryCache.keys().next().value;
      if (oldestKey === undefined) break;
      recentEmbedQueryCache.delete(oldestKey);
    }
    recentEmbedQueryCache.set(queryKey, { vec, at: Date.now() });
  }

  function queryKey(embedFn: Embed, text: string) {
    if (!embedIds.has(embedFn)) embedIds.set(embedFn, ++nextEmbedId);
    return embedIds.get(embedFn) + ':' + text;
  }

  function clear() {
    pendingQueries.clear();
    factVectors.clear();
    recentEmbedQueryCache.clear();
  }

  return {
    queryKey,
    getCachedQueryEmbedding,
    requestEmbedding,
    normalizedVector,
    scoreFact,
    loadFactVectors,
    clear,
    isPending: (key: string) => pendingQueries.has(key),
    invalidate: (id: Id) => factVectors.delete(id),
  };
}
