import {publicKnowledgeFilter} from '../v5/sleep-knowledge.js';
import { fallbackChannel } from '../runtime-error-telemetry.js';
import type { createVectorRecall } from './vector-recall.js';
import type { createRecallScope } from './recall-scope.js';

type Id = string | number;
type Vectors = ReturnType<typeof createVectorRecall>;
type Scope = ReturnType<typeof createRecallScope>;
type Embed = Parameters<Vectors['queryKey']>[0];
type Timing = {
  cached?: boolean;
  joined?: boolean;
  expired?: boolean;
  skipped?: boolean;
  vectorReads?: number;
  vectorHits?: number;
  resultCached?: boolean;
  coalesced?: boolean;
};
type Fact = { id: Id; content: string; dim?: number; stamp?: number; [key: string]: unknown };
type ScanHit = { id: Id; stamp: number; score: number };
type ScanJob = { sql: string; args: Id[]; vector: Float32Array; limit: number };
type Search = {
  scope: string;
  query: string;
  limit: number;
  includeDm: boolean;
  includeNoInject: boolean;
  ownerUid: string;
  ownerInterop: Parameters<Scope['buildOwnerInteropPlan']>[4];
};
type Options = Partial<Search> & {
  historyBudgetMs?: number;
  recentContext?: Parameters<typeof expandQueryWithRecentContext>[1];
  embedFn?: Embed | null;
  embedTimeoutMs?: number;
  skipRemoteEmbed?: boolean;
  timing?: Timing | null;
  vectorWeight?: number;
};
type Ports = Scope & {
  db: {
    prepare(sql: string): { get(): { localWrites: number; externalVersion: number } };
    prepareCached(sql: string): { all(...params: Id[]): Fact[] };
    exec(sql: string): void;
  };
  dbPath: string;
  recall(search: Search): Fact[];
  vectorRecall: Vectors;
  getFactBm25DocKey(fact: Fact): unknown;
  metrics: { scanFallbacks: number; historical: number };
  isClosed(): boolean;
};

import { Worker } from 'node:worker_threads';
import {
  computeMemoryDecayFactor,
  fuseRrfAndMmr,
  isShortTermStateFact,
  passesMemoryQueryGate,
} from '../bm25-search.js';
import { expandQueryWithRecentContext } from '../cat-memory-v20.js';
import { createRecallCoalescer } from './recall-coalescer.js';

function createHistoryScanner(dbPath: string) {
  // One read-only scan per engine. Never queue interactive requests behind a slow scan.
  let reader: Worker | null = null,
    pendingScan: ((rows: ScanHit[] | null) => void) | null = null;
  function scanHistory(job: ScanJob, budget: number) {
    if (pendingScan || budget <= 0) return null;
    if (!reader) {
      try {
        const worker = new Worker(new URL('../memory-history-worker.js', import.meta.url), {
          workerData: dbPath,
          execArgv: [],
        });
        reader = worker;
        worker.on('message', (rows) => {
          if (reader === worker) pendingScan?.(rows);
        });
        const stop = () => {
          if (reader !== worker) return;
          reader = null;
          pendingScan?.(null);
        };
        worker.on('error', stop);
        worker.on('exit', stop);
      } catch {
        return null;
      }
    }
    const activeReader = reader;
    return new Promise<ScanHit[] | null>((resolve) => {
      activeReader.ref();
      let settled = false;
      const finish = (rows: ScanHit[] | null, timedOut = false) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        pendingScan = null;
        activeReader?.unref();
        if (timedOut && reader === activeReader) {
          reader = null;
          try {
            activeReader.terminate();
          } catch (cause) {
            fallbackChannel.publish('memory.hybrid-recall:cleanup:finish.terminate', cause);
          }
        }
        resolve(rows);
      };
      const timer = setTimeout(() => finish(null, true), budget);
      timer.unref?.();
      pendingScan = (rows) => finish(rows, false);
      try {
        activeReader.postMessage({ ...job, deadline: Date.now() + budget });
      } catch {
        finish(null, false);
      }
    });
  }

  function close() {
    pendingScan?.(null);
    reader?.terminate();
    reader = null;
  }

  return { scanHistory, close };
}
function initHybridServices({
  db,
  dbPath,
  recall,
  vectorRecall,
  isPrivateMemoryScope,
  buildOwnerInteropPlan,
  getFactBm25DocKey,
  metrics,
  isClosed,
}: Ports) {
  // Cover both writes on this connection and commits made by other connections.
  const revision = db.prepare(
    'SELECT total_changes() AS localWrites, data_version AS externalVersion FROM pragma_data_version',
  );
  function getRecallRevision() {
    if (isClosed()) return null;
    const { localWrites, externalVersion } = revision.get();
    return localWrites + ':' + externalVersion;
  }
  const recallCoalescer = createRecallCoalescer<Fact>({ ttlMs: 4000, maxEntries: 128 });
  const readMatchedFacts = db.prepareCached(`
    SELECT f.* FROM json_each(?) ids JOIN memory_facts f ON f.id = ids.value
    WHERE ${publicKnowledgeFilter("f")} ORDER BY ids.key
  `);
  const { getCachedQueryEmbedding, requestEmbedding, normalizedVector, scoreFact, loadFactVectors } =
    vectorRecall;

  const { scanHistory, close } = createHistoryScanner(dbPath);
  const stopHistoryScan = () => {
    recallCoalescer.clear();
    close();
  };
  return {
    db,
    recall,
    vectorRecall,
    isPrivateMemoryScope,
    buildOwnerInteropPlan,
    getFactBm25DocKey,
    metrics,
    isClosed,
    getRecallRevision,
    recallCoalescer,
    readMatchedFacts,
    getCachedQueryEmbedding,
    requestEmbedding,
    normalizedVector,
    scoreFact,
    loadFactVectors,
    scanHistory,
    stopHistoryScan,
  };
}
type Services = ReturnType<typeof initHybridServices>;
type HybridQuery = Omit<Search, 'query' | 'limit'> & {
  q: string;
  lim: number;
  embedFn: Embed;
  historyBudgetMs: number;
  deadline: number;
  embedTimeoutMs: number;
  timing: Timing | null;
  vectorWeight: number;
};

function resolveFilters(
  { isPrivateMemoryScope, buildOwnerInteropPlan }: Services,
  { scope, includeDm, ownerUid, ownerInterop, includeNoInject }: HybridQuery,
) {
  const isPrivate = isPrivateMemoryScope(scope);
  const allowDm = Boolean(includeDm || isPrivate);
  const cleanOwner = String(ownerUid || '').trim();
  const isWechatScope = /^wechat:/i.test(String(scope || ''));
  const interopPlan = buildOwnerInteropPlan(scope, isPrivate, cleanOwner, isWechatScope, ownerInterop);
  const scopes = interopPlan.scopes;
  const placeholders = scopes.map(() => '?').join(', ');
  const visClause = allowDm
    ? '1 = 1'
    : "(COALESCE(f.visibility, 'public') <> 'dm' AND f.scope NOT LIKE 'private:%' AND f.scope NOT LIKE '%:private:%' AND LOWER(f.scope) <> 'desktop:pet')";
  const noInjectClauseF = `${interopPlan.knowledge.fts} AND NOT (f.kind = 'habit' AND f.category = '候选习惯') AND ${includeNoInject ? '1 = 1' : 'COALESCE(f.no_inject, 0) = 0'}`;
  const { crossScopeOwnerFts: ownerClause, crossOwnerArgs: ownerArgs } = interopPlan;

  return { scopes, placeholders, visClause, noInjectClauseF, ownerClause, ownerArgs };
}

function readVectorSnapshot(
  services: Services,
  request: HybridQuery,
  unitQuery: Float32Array,
  textHits: Fact[],
  poolSize: number,
  dimension: number,
) {
  const { db, loadFactVectors, scoreFact, readMatchedFacts } = services;
  const { historyBudgetMs, timing } = request;
  const filters = resolveFilters(services, request);
  const { scopes, placeholders, visClause, noInjectClauseF, ownerClause, ownerArgs } = filters;
  let historyJob;
  const vecScoreMap = new Map<Id, number>();
  const candidateMap = new Map(textHits.map((r) => [r.id, r]));
  // Read metadata, misses and matched facts from one snapshot. Never keep a
  // transaction open across the asynchronous embedding request.
  db.exec('SAVEPOINT vector_recall');
  let vectorSnapClean = false;
  try {
    const visibleFacts = `f.archived = 0 AND ${noInjectClauseF} AND ${visClause}`;
    const vectorLimit = 150;
    let embRows;
    if (!ownerClause) {
      // 只探测排名最靠前的一批，限制稀疏向量库的随机回表次数。
      const probeLimit = 192;
      const select = `SELECT f.id, f.importance, f.updated_at, f.scope, f.visibility, f.owner_uid
          FROM memory_facts f INDEXED BY idx_facts_recall_rank WHERE ${visibleFacts} AND f.scope = ?`;
      const sql = scopes.map(() => select).join(' UNION ALL ');
      const probe = db
        .prepareCached(
          `
          SELECT ranked.id, (SELECT dim FROM memory_embeddings WHERE fact_id = ranked.id) AS dim
          FROM (${sql} ORDER BY importance DESC, updated_at DESC, scope, visibility, owner_uid, id LIMIT ?) ranked
        `,
        )
        .all(...scopes, probeLimit);
      const matched = probe.filter((row) => row.dim === unitQuery.length);
      if (probe.length < probeLimit || matched.length >= vectorLimit) embRows = matched.slice(0, vectorLimit);
    }
    // 向量稀疏或跨会话 owner 可能重叠时，完整查询保证不漏低排名有效向量。
    if (!embRows) {
      embRows = db
        .prepareCached(
          `
          SELECT f.id FROM memory_facts f
          JOIN memory_embeddings e ON f.id = e.fact_id
          WHERE ${visibleFacts} AND (f.scope IN (${placeholders}) ${ownerClause}) AND e.dim = ?
          ORDER BY f.importance DESC, f.updated_at DESC LIMIT ?
        `,
        )
        .all(...scopes, ...ownerArgs, dimension, vectorLimit);
    }
    if (!embRows.length) {
      vectorSnapClean = true;
      return null;
    }

    if (embRows.length === vectorLimit && historyBudgetMs > 0) {
      historyJob = {
        sql: `SELECT f.id,e.vector_blob,CASE WHEN e.vector_blob IS NULL THEN e.vector_json ELSE NULL END AS vector_json,e.updated_at AS stamp FROM memory_facts f
            JOIN memory_embeddings e ON e.fact_id=f.id
            WHERE ${visibleFacts} AND (f.scope IN (${placeholders}) ${ownerClause}) AND e.dim=?
              AND f.id NOT IN (SELECT value FROM json_each(?)) LIMIT 10000`,
        args: [...scopes, ...ownerArgs, dimension, JSON.stringify(embRows.map((r) => r.id))],
        vector: unitQuery,
        limit: poolSize,
      };
    }
    const vectors = loadFactVectors(embRows, timing ?? undefined);
    const extraIds = [];
    for (const { id } of embRows) {
      const sim = scoreFact(vectors.get(id)?.vector, unitQuery);
      if (sim <= 0.05) continue;
      vecScoreMap.set(id, sim);
      if (!candidateMap.has(id)) extraIds.push(id);
    }
    // Preserve tie order from the ranked query, including pinned memories.
    if (extraIds.length) {
      const facts = readMatchedFacts.all(JSON.stringify(extraIds));
      for (const row of facts) {
        row.dim = unitQuery.length;
        candidateMap.set(row.id, row);
      }
    }
    vectorSnapClean = true;
  } finally {
    try {
      if (!vectorSnapClean) db.exec('ROLLBACK TO vector_recall');
      db.exec('RELEASE vector_recall');
    } catch (cause) {
      fallbackChannel.publish('memory.hybrid-recall:fallback:recallHybrid.exec', cause);
    }
  }

  return { historyJob, candidateMap, vecScoreMap, filters };
}
type Snapshot = NonNullable<ReturnType<typeof readVectorSnapshot>>;
function applyHistoryHits(
  { db, metrics, readMatchedFacts }: Services,
  { candidateMap, vecScoreMap, filters }: Snapshot,
  textHits: Fact[],
  hits: ScanHit[] | null,
  dimension: number,
  changed: boolean,
) {
  const { scopes, placeholders, visClause, noInjectClauseF, ownerClause, ownerArgs } = filters;
  if (changed && candidateMap.size) {
    // Keep scores only for unchanged candidates. Unrelated writes (such
    // as recall traces) must not discard the whole vector ranking.
    const current = readMatchedFacts.all(JSON.stringify([...candidateMap.keys()]));
    const unchanged = new Set(
      current
        .filter((row) => {
          const old = candidateMap.get(row.id);
          return [
            'archived',
            'no_inject',
            'visibility',
            'scope',
            'owner_uid',
            'kind',
            'category',
            'content',
            'updated_at',
          ].every((key) => row[key] === old?.[key]);
        })
        .map((row) => row.id),
    );
    for (const id of candidateMap.keys()) if (!unchanged.has(id)) candidateMap.delete(id);
    textHits = textHits.filter((row) => unchanged.has(row.id));
  }
  if (!hits) metrics.scanFallbacks++;
  else if (hits.length) {
    const scores = new Map(hits.map((h) => [h.id, h]));
    const current = db
      .prepareCached(
        `SELECT f.*, e.updated_at AS stamp FROM memory_facts f
          JOIN memory_embeddings e ON e.fact_id=f.id WHERE f.archived=0 AND ${noInjectClauseF}
          AND ${visClause} AND (f.scope IN (${placeholders}) ${ownerClause}) AND e.dim=?
          AND f.id IN (SELECT value FROM json_each(?))`,
      )
      .all(...scopes, ...ownerArgs, dimension, JSON.stringify([...scores.keys()]));
    for (const row of current) {
      const hit = scores.get(row.id);
      if (!hit || row.stamp !== hit.stamp) continue;
      vecScoreMap.set(row.id, hit.score);
      candidateMap.set(row.id, row);
      metrics.historical++;
    }
  }

  return textHits;
}
function rankCandidates(
  { getFactBm25DocKey }: Services,
  { vectorWeight, lim }: HybridQuery,
  { candidateMap, vecScoreMap }: Snapshot,
  textHits: Fact[],
) {
  const vw = Math.min(0.85, Math.max(0.05, Number(vectorWeight) || 0.35));
  const tw = 1 - vw;
  const nowMs = Date.now();
  const factDecay = (row: Fact) =>
    computeMemoryDecayFactor(Number(row.updated_at) || Number(row.created_at) || 0, nowMs, {
      isTransient: isShortTermStateFact(row.content),
      importance: Number(row.importance) || 3,
    });
  const vecRanked = [...candidateMap.values()]
    .filter((r) => (vecScoreMap.get(r.id) || 0) > 0.05)
    .sort((a, b) => (vecScoreMap.get(b.id) || 0) - (vecScoreMap.get(a.id) || 0));
  const pinnedList = [...candidateMap.values()]
    .filter((r) => Number(r.importance) >= 5)
    .sort((a, b) => (Number(b.updated_at) || 0) - (Number(a.updated_at) || 0));

  return fuseRrfAndMmr(
    [
      { items: textHits, weight: tw * 2.2 },
      { items: vecRanked, weight: vw * 2.2 },
      ...(pinnedList.length ? [{ items: pinnedList, weight: 0.5 }] : []),
    ],
    {
      limit: lim,
      getId: (r) => r.id,
      getDocumentKey: getFactBm25DocKey,
      getText: (r) => r.content,
      getDecay: factDecay,
    },
  );
}
async function runHybridSearch(services: Services, request: HybridQuery) {
  const {
    vectorRecall,
    getCachedQueryEmbedding,
    requestEmbedding,
    isClosed,
    recall,
    getRecallRevision,
    normalizedVector,
    scanHistory,
  } = services;
  const {
    lim,
    embedFn,
    q,
    timing,
    embedTimeoutMs,
    scope,
    includeDm,
    includeNoInject,
    ownerUid,
    ownerInterop,
    historyBudgetMs,
    deadline,
  } = request;
  const poolSize = Math.max(12, lim * 3);
  const cacheKey = vectorRecall.queryKey(embedFn, q);
  let queryVec = getCachedQueryEmbedding(cacheKey);
  if (timing) {
    timing.cached = !!queryVec;
    timing.joined = !queryVec && vectorRecall.isPending(cacheKey);
  }
  // 将远端请求的等待与同步文本检索重叠，超时预算从请求启动计算。
  let timer: NodeJS.Timeout | undefined;
  let textHits;
  try {
    let embedding;
    if (!queryVec) {
      embedding = requestEmbedding(cacheKey, q, embedFn).catch(() => null);
      const budgetMs = Number(embedTimeoutMs);
      if (Number.isFinite(budgetMs) && budgetMs > 0) {
        const timeout = new Promise<null>((resolve) => {
          timer = setTimeout(
            () => {
              if (timing) timing.expired = true;
              resolve(null);
            },
            Math.max(1, Math.round(budgetMs)),
          );
          timer.unref?.();
        });
        embedding = Promise.race([embedding, timeout]);
      }
      // fetch 的 POST 请求体可能在下一轮才写出。给 I/O 一次轮询机会，
      // 本地向量或快速失败则直接继续，不等两次 immediate。
      const ioTurn = new Promise<void>((resolve) => setImmediate(() => setImmediate(resolve)));
      await Promise.race([embedding, ioTurn]);
      if (isClosed()) return [];
    }
    const readText = () =>
      recall({
        scope,
        query: q,
        limit: poolSize,
        includeDm,
        includeNoInject,
        ownerUid,
        ownerInterop,
      });
    const beforeText = embedding && getRecallRevision();
    textHits = readText();
    if (embedding) {
      queryVec = await embedding;
      if (isClosed()) return [];
      // Archive and visibility edits apply even when embedding times out.
      if (beforeText !== getRecallRevision()) textHits = readText();
    }
  } finally {
    if (timer) clearTimeout(timer);
  }
  if (!Array.isArray(queryVec) || queryVec.length === 0) {
    return textHits.slice(0, lim);
  }

  if (isClosed()) return [];
  const unitQuery = normalizedVector(queryVec);
  if (!unitQuery) return textHits.slice(0, lim);

  const snapshot = readVectorSnapshot(services, request, unitQuery, textHits, poolSize, queryVec.length);
  if (!snapshot) return textHits.slice(0, lim);
  const { historyJob } = snapshot;
  if (historyJob) {
    const beforeScan = getRecallRevision();
    const hits = await scanHistory(historyJob, Math.min(1000, historyBudgetMs, deadline - Date.now()));
    if (isClosed()) return [];

    textHits = applyHistoryHits(
      services,
      snapshot,
      textHits,
      hits,
      queryVec.length,
      beforeScan !== getRecallRevision(),
    );
  }
  return rankCandidates(services, request, snapshot, textHits);
}
export function createHybridRecall(ports: Ports) {
  const services = initHybridServices(ports);
  const { isClosed, getRecallRevision, recallCoalescer, recall, stopHistoryScan } = services;
  const embedders = new WeakMap<Embed, number>();
  let nextEmbedder = 0;
  async function recallHybrid({
    historyBudgetMs = 250,
    recentContext = [],
    scope = '',
    query = '',
    limit = 6,
    includeDm = false,
    includeNoInject = false,
    ownerUid = '',
    ownerInterop = null,
    embedFn = null,
    embedTimeoutMs = 0,
    skipRemoteEmbed = false,
    timing = null,
    vectorWeight = 0.35,
  }: Options = {}) {
    if (isClosed()) return [];
    const lim = Math.min(20, Math.max(1, Math.trunc(Number(limit)) || 6));
    const deadline = embedTimeoutMs > 0 ? Date.now() + Number(embedTimeoutMs) : Infinity;
    const rawQueryTrimmed = String(query ?? '').trim();
    const rawFailsGate = Boolean(
      rawQueryTrimmed && !includeNoInject && !passesMemoryQueryGate(rawQueryTrimmed),
    );
    const q = expandQueryWithRecentContext(query, recentContext);
    const hasEmbedFn = typeof embedFn === 'function' && skipRemoteEmbed !== true;
    const canCoalesce = Boolean(q && !rawFailsGate && (includeNoInject || passesMemoryQueryGate(q)));
    if (hasEmbedFn && !embedders.has(embedFn)) embedders.set(embedFn, ++nextEmbedder);
    // Only share identical in-flight work. A later lookup must recheck current visibility.
    const coalesceKey = canCoalesce
      ? recallCoalescer.buildKey(scope, {
          q,
          lim,
          includeDm: Boolean(includeDm),
          includeNoInject: Boolean(includeNoInject),
          ownerUid: String(ownerUid || '').trim(),
          revision: getRecallRevision(),
          interopKey: ownerInterop
            ? [ownerInterop.ownerQq ?? ownerInterop.ownerQQ, ownerInterop.ownerWechatId]
            : null,
          embedder: hasEmbedFn ? embedders.get(embedFn) : 0,
          embedTimeoutMs,
          historyBudgetMs,
          skipRemoteEmbed: !hasEmbedFn,
          vectorWeight: Math.min(0.85, Math.max(0.05, Number(vectorWeight) || 0.35)),
        })
      : '';
    if (!canCoalesce || !hasEmbedFn) {
      if (timing) timing.skipped = true;
      if (!canCoalesce)
        return recall({
          scope,
          query: q,
          limit: lim,
          includeDm,
          includeNoInject,
          ownerUid,
          ownerInterop,
        });
      return recallCoalescer.run(
        coalesceKey,
        () => recall({ scope, query: q, limit: lim, includeDm, includeNoInject, ownerUid, ownerInterop }),
        { timing, scope, skipCache: true },
      );
    }

    return recallCoalescer.run(
      coalesceKey,

      () =>
        runHybridSearch(services, {
          lim,
          embedFn,
          q,
          timing,
          embedTimeoutMs,
          scope,
          includeDm,
          includeNoInject,
          ownerUid,
          ownerInterop,
          historyBudgetMs,
          deadline,
          vectorWeight,
        }),
      { timing, scope, skipCache: true },
    );
  }
  return {
    recallHybrid,
    getRecallRevision,
    stopHistoryScan,
    getCoalescerStats: () => recallCoalescer.getStats(),
    invalidateRecallCache: (scope: string) => recallCoalescer.invalidateScope(scope),
  };
}
