interface Receipt {
  readyAt: number;
  sendAt: number;
  ackAt: number;
  failed?: boolean;
  timedOut?: boolean;
  rateLimited?: boolean;
}
type Delivery = {
  chat?: string;
  content?: string;
  retryCount?: number;
  retryWaitMs?: number;
  endToEndMs?: number;
  [key: string]: string | number | undefined;
};
type Timings = Partial<
  Record<
    | 'rpcDispatchMs'
    | 'firstDeltaMs'
    | 'firstTextMs'
    | 'toolSteps'
    | 'toolCallsTotal'
    | 'firstBubbleMs'
    | 'totalTurnMs'
    | 'transcriptWatchErrors'
    | 'fsWatchWakes',
    number
  >
> & { firstTextSource?: string };
interface Outcome {
  replied?: boolean;
  latencyMs?: number;
  backend?: string;
  stageTimings?: Timings | null;
  delivery?: Delivery | null;
  streamedFirstBubble?: boolean;
  streamSplitMode?: string;
  fastTagUsed?: boolean;
  nowMs?: number;
}
interface SnapshotOptions {
  silenceJudgeStats?: { actuallyBlocked?: number; mode?: string };
  onebot?: { connected?: boolean; accountOnline?: boolean; mode?: string };
  agy?: { engineReady?: boolean; activeTurns?: number; backend?: string } | null;
  ffmpeg?: { available: boolean; path?: string } | null;
  sseClients?: number;
  sqliteDbPath?: string;
  activeSessions?: number;
  nowMs?: number;
}

import { fallbackChannel } from './runtime-error-telemetry.js';
import { loadMonitor } from './load-monitor.js';
import { createPerformanceWindow } from './turn-performance.js';
/**
 * 运行态可观测性指标采集模块 (src/runtime-metrics.js)
 *
 * 零外部依赖、纯内存轻量化统计：
 * 1. 回复 / 潜水比（区分实际回复回合、主动潜水回合与旁路沉默判官拦截次数）；
 * 2. P50 / P95 / 均值响应延迟（固定容量环形样本窗口）；
 * 3. 单模块内存占用（RSS / Heap / SQLite 体积）与链路就绪状态快照。
 */
import fs from 'node:fs';

// 仅驻留内存。按会话状态对象隔离，每轮持有独立回执，旧轮排队的发送不会写入新轮。
const activeTextReceipts = new WeakMap<object, Receipt>();

export function beginTextReceipt(st: object | undefined) {
  if (!st) return null;
  const receipt = { readyAt: 0, sendAt: 0, ackAt: 0 };
  activeTextReceipts.set(st, receipt);
  return receipt;
}

export function captureTextReceipt(st: object | undefined) {
  if (!st) return null;
  const receipt = activeTextReceipts.get(st);
  if (!receipt || receipt.ackAt) return null;
  const readyAt = Date.now();
  const confirm = (sendAt: number, ackAt: number) => {
    if (receipt.ackAt || activeTextReceipts.get(st) !== receipt) return;
    Object.assign(receipt, { readyAt, sendAt, ackAt });
    activeTextReceipts.delete(st);
  };
  confirm.failed = (error: unknown) => {
    if (receipt.ackAt || activeTextReceipts.get(st) !== receipt) return;
    receipt.failed = true;
    const message = String(
      (error && typeof error === 'object' && 'message' in error && error.message) || error || '',
    );
    receipt.rateLimited ||= /\b429\b|限流|rate limit/i.test(message);
    receipt.timedOut ||= /timeout|timed out|超时/i.test(message);
  };
  return confirm;
}

/**
 * 计算数值数组的分位数（线性插值，返回取整毫秒值）。
 * @param {number[]} values
 * @param {number} p 0~100 百分位（例如 50、95）
 */
export function computePercentile(values: unknown[], p: number) {
  if (!Array.isArray(values) || values.length === 0) return 0;
  const sorted = values
    .map((v) => Number(v))
    .filter((v) => Number.isFinite(v) && v >= 0)
    .sort((a, b) => a - b);
  return percentileOfSorted(sorted, p);
}

// The turn window collects valid durations and sorts each series once for both percentiles.
export function percentileOfSorted(sorted: number[], p: number) {
  if (sorted.length === 0) return 0;
  const pct = Math.min(100, Math.max(0, Number(p) || 0));
  if (sorted.length === 1) return Math.round(sorted[0]!);
  const rank = (pct / 100) * (sorted.length - 1);
  const lo = Math.floor(rank);
  const hi = Math.ceil(rank);
  if (lo === hi) return Math.round(sorted[lo]!);
  const weight = rank - lo;
  return Math.round(sorted[lo]! * (1 - weight) + sorted[hi]! * weight);
}

function readSqliteTotalKb(sqliteDbPath: string) {
  const base = String(sqliteDbPath || '').trim();
  if (!base) return 0;
  let totalBytes = 0;
  for (const suffix of ['', '-wal', '-shm']) {
    try {
      const st = fs.statSync(base + suffix);
      if (st.isFile()) totalBytes += st.size;
    } catch (cause) {
      fallbackChannel.publish('runtime-metrics:lookup:readSqliteTotalKb.statSync', cause);
    }
  }
  return Math.round(totalBytes / 1024);
}

function createMetricBuffers({ maxLatencySamples = 120, startedAt = Date.now() } = {}) {
  const cap = Math.max(10, Math.min(2000, Math.round(Number(maxLatencySamples) || 120)));
  const turns = createPerformanceWindow(Math.max(cap, 600), percentileOfSorted);
  let repliedTurns = 0;
  let silentTurns = 0;
  const latencies: number[] = [];
  let actualBackend: string | null = null;
  const deliveryDetails: {
    chat: string | undefined;
    content: string | undefined;
    ms: number;
    retries: number;
    retryWaitMs: number;
  }[] = [];
  const deliverySamples: Record<
    'intakeMs' | 'debounceMs' | 'prepareMs' | 'queueMs' | 'endToEndMs',
    number[]
  > = { intakeMs: [], debounceMs: [], prepareMs: [], queueMs: [], endToEndMs: [] };
  const outboundSamples: Record<'beforeSendMs' | 'sendQueueMs' | 'transportMs', number[]> = {
    beforeSendMs: [],
    sendQueueMs: [],
    transportMs: [],
  };
  const leadSamples: number[] = [];
  const rpcDispatchSamples: number[] = [];
  const firstDeltaSamples: number[] = [];
  const firstTextSamples: number[] = [];
  const toolUsage: { steps: number; calls: number }[] = [];
  const firstBubbleSamples: number[] = [];
  const clientLsTotalSamples: number[] = [];
  let clientLsTurns = 0;
  let fastTagTurns = 0;
  let streamedFirstBubbleTurns = 0;
  let sentenceSplitStreamTurns = 0;
  let fsWatchWakeTotal = 0;
  const transcriptSamples: { source: string; watchError: boolean }[] = [];
  let onebotConnectCount = 0;
  let onebotReconnects = 0;
  let lastTurnAt = 0;
  const optStats = { multiSlotHits: 0, mediaPrewarmHits: 0, mediaPrewarmSavedMs: 0, cotShieldBlocks: 0 };
  return {
    optStats,
    cap,
    get onebotConnectCount() {
      return onebotConnectCount;
    },
    set onebotConnectCount(value: number) {
      onebotConnectCount = value;
    },
    get onebotReconnects() {
      return onebotReconnects;
    },
    set onebotReconnects(value: number) {
      onebotReconnects = value;
    },
    get actualBackend() {
      return actualBackend;
    },
    set actualBackend(value: string | null) {
      actualBackend = value;
    },
    get repliedTurns() {
      return repliedTurns;
    },
    set repliedTurns(value: number) {
      repliedTurns = value;
    },
    get silentTurns() {
      return silentTurns;
    },
    set silentTurns(value: number) {
      silentTurns = value;
    },
    latencies,
    deliverySamples,
    outboundSamples,
    deliveryDetails,
    get fastTagTurns() {
      return fastTagTurns;
    },
    set fastTagTurns(value: number) {
      fastTagTurns = value;
    },
    get streamedFirstBubbleTurns() {
      return streamedFirstBubbleTurns;
    },
    set streamedFirstBubbleTurns(value: number) {
      streamedFirstBubbleTurns = value;
    },
    get sentenceSplitStreamTurns() {
      return sentenceSplitStreamTurns;
    },
    set sentenceSplitStreamTurns(value: number) {
      sentenceSplitStreamTurns = value;
    },
    get clientLsTurns() {
      return clientLsTurns;
    },
    set clientLsTurns(value: number) {
      clientLsTurns = value;
    },
    rpcDispatchSamples,
    firstDeltaSamples,
    firstTextSamples,
    transcriptSamples,
    toolUsage,
    firstBubbleSamples,
    leadSamples,
    clientLsTotalSamples,
    get fsWatchWakeTotal() {
      return fsWatchWakeTotal;
    },
    set fsWatchWakeTotal(value: number) {
      fsWatchWakeTotal = value;
    },
    get lastTurnAt() {
      return lastTurnAt;
    },
    set lastTurnAt(value: number) {
      lastTurnAt = value;
    },
    startedAt,
    turns,
  };
}

function createMetricRecorder(store: ReturnType<typeof createMetricBuffers>) {
  const {
    optStats,
    cap,
    latencies,
    deliverySamples,
    outboundSamples,
    deliveryDetails,
    rpcDispatchSamples,
    firstDeltaSamples,
    firstTextSamples,
    transcriptSamples,
    toolUsage,
    firstBubbleSamples,
    leadSamples,
    clientLsTotalSamples,
  } = store;

  function recordOptimizationHit(kind: string, savedMs = 0) {
    if (kind === 'multiSlot') optStats.multiSlotHits += 1;
    else if (kind === 'mediaPrewarm') {
      optStats.mediaPrewarmHits += 1;
      const ms = Number(savedMs);
      if (Number.isFinite(ms) && ms > 0) optStats.mediaPrewarmSavedMs += Math.round(ms);
    } else if (kind === 'cotShield') {
      optStats.cotShieldBlocks += 1;
    }
  }

  const pushSample = (arr: number[], rawVal: unknown) => {
    const ms = Number(rawVal);
    if (Number.isFinite(ms) && ms > 0 && ms <= 600_000) {
      arr.push(Math.round(ms));
      if (arr.length > cap) arr.splice(0, arr.length - cap);
    }
  };

  function noteOneBotOpen() {
    store.onebotConnectCount += 1;
    if (store.onebotConnectCount > 1) store.onebotReconnects += 1;
  }

  function recordTurnOutcome({
    replied = false,
    latencyMs = 0,
    backend = '',
    stageTimings = null,
    delivery = null,
    streamedFirstBubble = false,
    streamSplitMode = '',
    fastTagUsed = false,
    nowMs = Date.now(),
  }: Outcome = {}) {
    if (backend === 'client-ls' || backend === 'agy-cli') store.actualBackend = backend;
    if (replied) store.repliedTurns += 1;
    else store.silentTurns += 1;
    pushSample(latencies, latencyMs);
    if (replied && delivery) {
      for (const group of [deliverySamples, outboundSamples]) {
        if (!Object.keys(group).every((k) => Number.isFinite(delivery[k]) && Number(delivery[k]) >= 0))
          continue;
        if (group === deliverySamples) {
          deliveryDetails.push({
            chat: delivery.chat,
            content: delivery.content,
            ms: delivery.endToEndMs!,
            retries: delivery.retryCount || 0,
            retryWaitMs: delivery.retryWaitMs || 0,
          });
          if (deliveryDetails.length > cap) deliveryDetails.shift();
        }
        for (const [name, samples] of Object.entries(group)) {
          samples.push(Number(delivery[name]));
          if (samples.length > cap) samples.shift();
        }
      }
    }
    if (fastTagUsed) store.fastTagTurns += 1;
    if (streamedFirstBubble) {
      store.streamedFirstBubbleTurns += 1;
      if (streamSplitMode === 'sentence') store.sentenceSplitStreamTurns += 1;
    }
    if (backend === 'client-ls' || (stageTimings && typeof stageTimings === 'object')) {
      if (backend === 'client-ls' || stageTimings?.rpcDispatchMs !== undefined) {
        store.clientLsTurns += 1;
      }
      if (stageTimings && typeof stageTimings === 'object') {
        pushSample(rpcDispatchSamples, stageTimings.rpcDispatchMs);
        pushSample(firstDeltaSamples, stageTimings.firstDeltaMs);
        pushSample(firstTextSamples, stageTimings.firstTextMs);
        if (backend === 'client-ls' && Number.isSafeInteger(stageTimings.transcriptWatchErrors)) {
          const source = stageTimings.firstTextSource;
          transcriptSamples.push({
            source: source === 'transcript' || source === 'trajectory' ? source : 'none',
            watchError: stageTimings.transcriptWatchErrors! > 0,
          });
          if (transcriptSamples.length > cap) transcriptSamples.shift();
        }
        if (Number.isSafeInteger(stageTimings.toolSteps) && stageTimings.toolSteps! >= 0) {
          toolUsage.push({ steps: stageTimings.toolSteps!, calls: stageTimings.toolCallsTotal ?? 0 });
          if (toolUsage.length > cap) toolUsage.shift();
        }
        if (replied && stageTimings.firstBubbleMs !== undefined && stageTimings.firstBubbleMs > 0) {
          const first = stageTimings.firstBubbleMs;
          pushSample(firstBubbleSamples, first);
          const total = stageTimings.totalTurnMs || latencyMs;
          if (total >= first && total <= 600_000) {
            leadSamples.push(total - first);
            if (leadSamples.length > cap) leadSamples.shift();
          }
        }
        pushSample(clientLsTotalSamples, stageTimings.totalTurnMs || latencyMs);
        const fw = Number(stageTimings.fsWatchWakes);
        if (Number.isFinite(fw) && fw > 0) store.fsWatchWakeTotal += Math.round(fw);
      }
    }
    store.lastTurnAt = Number(nowMs) || Date.now();
  }
  return { noteOneBotOpen, recordTurnOutcome, recordOptimizationHit };
}

function createMetricReport(store: ReturnType<typeof createMetricBuffers>) {
  const { latencies, startedAt, optStats } = store;

  function getSnapshot({
    silenceJudgeStats = {},
    onebot = {},
    agy = null,
    ffmpeg = null,
    sseClients = 0,
    sqliteDbPath = '',
    activeSessions = 0,
    nowMs = Date.now(),
  }: SnapshotOptions = {}) {
    const judgeBlocked = Math.max(0, Number(silenceJudgeStats?.actuallyBlocked) || 0);
    const totalTurns = store.repliedTurns + store.silentTurns;
    const totalEvaluated = totalTurns + judgeBlocked;
    const replyRatePct = totalEvaluated > 0 ? Math.round((store.repliedTurns / totalEvaluated) * 100) : null;
    const diveRatePct = replyRatePct !== null ? 100 - replyRatePct : null;

    const p50Ms = computePercentile(latencies, 50);
    const p95Ms = computePercentile(latencies, 95);
    const avgMs =
      latencies.length > 0 ? Math.round(latencies.reduce((acc, v) => acc + v, 0) / latencies.length) : 0;

    const mem = process.memoryUsage();
    const toMb = (bytes: number) => Math.round((bytes / (1024 * 1024)) * 10) / 10;
    const sqliteSizeKb = readSqliteTotalKb(sqliteDbPath);

    const obConnected = Boolean(onebot?.connected);
    const obOnline = onebot?.accountOnline !== false;
    const engineReady = Boolean(agy?.engineReady);
    const activeTurns = Math.max(0, Number(agy?.activeTurns) || 0);
    const sseCount = Math.max(0, Number(sseClients) || 0);
    const judgeMode = String(silenceJudgeStats?.mode || 'shadow');

    const modules = [
      {
        id: 'onebot',
        name: 'OneBot 链路',
        ok: obConnected && obOnline,
        state: !obConnected ? '离线' : obOnline ? '已连接' : '账号掉线',
        detail: `${onebot?.mode || 'hybrid'} · 重连 ${store.onebotReconnects} 次`,
      },
      {
        id: 'engine',
        name: 'AI 推理引擎',
        ok: engineReady,
        state: engineReady ? (activeTurns > 0 ? `思考中(${activeTurns})` : '就绪') : '未就绪',
        detail: `${agy?.backend || 'agy'} · 会话 ${activeSessions}`,
      },
      {
        id: 'memory',
        name: 'SQLite 记忆库',
        ok: sqliteSizeKb > 0 || (sqliteDbPath ? fs.existsSync(sqliteDbPath) : true),
        state: sqliteSizeKb > 0 ? `${sqliteSizeKb} KB` : '待写入',
        detail: 'L0/L1/L2 + WAL',
      },
      {
        id: 'sse',
        name: '实时围观 SSE',
        ok: true,
        state: sseCount > 0 ? `${sseCount} 个连接` : '空闲',
        detail: `同源流 ${sseCount} 路`,
      },
      {
        id: 'silenceJudge',
        name: '旁路沉默判官',
        ok: judgeMode !== 'off',
        state: judgeMode === 'active' ? '正式拦截' : judgeMode === 'shadow' ? '影子统计' : '已关闭',
        detail: `省流跳过 ${judgeBlocked} 次`,
      },
      ...(ffmpeg && typeof ffmpeg === 'object'
        ? [
            {
              id: 'ffmpeg',
              name: 'FFmpeg 动图抽帧',
              ok: Boolean(ffmpeg.available),
              state: ffmpeg.available ? '已就绪' : '首帧降级(未装ffmpeg)',
              detail: ffmpeg.available
                ? `多帧拼图可用 · ${ffmpeg.path || 'PATH'}`
                : '未安装 ffmpeg，GIF 已自动由内置解码器提取首帧 PNG；安装 ffmpeg 可看多帧网格',
            },
          ]
        : []),
    ];

    return {
      uptimeSec: Math.max(0, Math.floor((nowMs - startedAt) / 1000)),
      turns: {
        replied: store.repliedTurns,
        silent: store.silentTurns,
        judgeBlocked,
        totalTurns,
        replyRatePct,
        diveRatePct,
        lastTurnAt: store.lastTurnAt,
      },
      latency: {
        p50Ms,
        p95Ms,
        avgMs,
        sampleCount: latencies.length,
      },
      clientLsSpeedup: clientSpeedup(store, p50Ms, p95Ms, totalTurns),
      memory: {
        rssMb: toMb(mem.rss),
        heapUsedMb: toMb(mem.heapUsed),
        heapTotalMb: toMb(mem.heapTotal),
        sqliteSizeKb,
      },
      links: {
        activeSessions,
        sseClients: sseCount,
        onebotReconnects: store.onebotReconnects,
      },
      optimizations: { ...optStats },
      modules,
    };
  }
  return { getSnapshot };
}

/**
 * 创建运行态可观测指标收集器。
 */
export function createRuntimeMetrics(options: NonNullable<Parameters<typeof createMetricBuffers>[0]> = {}) {
  const store = createMetricBuffers(options);
  const metricRecorder = createMetricRecorder(store);
  const metricReport = createMetricReport(store);
  const { turns } = store;
  const { noteOneBotOpen, recordTurnOutcome, recordOptimizationHit } = metricRecorder;
  const { getSnapshot } = metricReport;

  return {
    noteOneBotOpen,
    recordTurnOutcome,
    recordOptimizationHit,
    recordPerformance: turns.record,
    getSnapshot,
  };
}

function clientSpeedup(
  store: ReturnType<typeof createMetricBuffers>,
  p50Ms: number | null,
  p95Ms: number | null,
  totalTurns: number,
) {
  const {
    firstBubbleSamples,
    clientLsTotalSamples,
    leadSamples,
    deliveryDetails,
    turns,
    transcriptSamples,
    deliverySamples,
    outboundSamples,
    toolUsage,
    firstTextSamples,
    rpcDispatchSamples,
    firstDeltaSamples,
  } = store;
  const firstBubbleP50Ms = computePercentile(firstBubbleSamples, 50);
  const totalTurnP50Ms = computePercentile(clientLsTotalSamples, 50) || p50Ms;
  // 逐轮配对，避免把静默回合或没有文字回执的动作算入首泡提前量。
  const savedLeadMs = computePercentile(leadSamples, 50);
  const breakdown = Object.fromEntries(
    ['private', 'group', 'image', 'text'].map((kind) => {
      const values = deliveryDetails.filter((t) => t.chat === kind || t.content === kind).map((t) => t.ms);
      return [
        kind,
        {
          sampleCount: values.length,
          p50: computePercentile(values, 50),
          p95: computePercentile(values, 95),
        },
      ];
    }),
  );
  const retryWaits = deliveryDetails.filter((t) => t.retries > 0).map((t) => t.retryWaitMs);

  return {
    actualBackend: store.actualBackend,
    performance: turns.snapshot(),
    concurrency: loadMonitor.snapshot(),
    turns: store.clientLsTurns,
    fastTagTurns: store.fastTagTurns,
    streamedFirstBubbleTurns: store.streamedFirstBubbleTurns,
    sentenceSplitStreamTurns: store.sentenceSplitStreamTurns,
    fsWatchWakeTotal: store.fsWatchWakeTotal,
    transcriptSource: {
      samples: transcriptSamples.length,
      disk: transcriptSamples.filter((t) => t.source === 'transcript').length,
      trajectory: transcriptSamples.filter((t) => t.source === 'trajectory').length,
      noText: transcriptSamples.filter((t) => t.source === 'none').length,
      watchErrorTurns: transcriptSamples.filter((t) => t.watchError).length,
    },
    streamHitRatePct:
      store.repliedTurns > 0 ? Math.round((store.streamedFirstBubbleTurns / store.repliedTurns) * 100) : null,
    fastTagRatePct: totalTurns > 0 ? Math.round((store.fastTagTurns / totalTurns) * 100) : null,
    savedLeadMs,
    delivery: {
      sampleCount: deliverySamples.endToEndMs.length,
      outboundCount: outboundSamples.transportMs.length,
      breakdown,
      retryCount: deliveryDetails.reduce((n, t) => n + t.retries, 0),
      retryWaitMs: {
        sampleCount: retryWaits.length,
        p50: computePercentile(retryWaits, 50),
        p95: computePercentile(retryWaits, 95),
      },
      ...Object.fromEntries(
        Object.entries({ ...deliverySamples, ...outboundSamples }).map(([name, samples]) => [
          name,
          { p50: computePercentile(samples, 50), p95: computePercentile(samples, 95) },
        ]),
      ),
    },
    tools: {
      turns: toolUsage.length,
      noToolTurns: toolUsage.filter((t) => t.steps === 0).length,
      calls: toolUsage.reduce((sum, t) => sum + t.calls, 0),
      steps: toolUsage.reduce((sum, t) => sum + t.steps, 0),
    },
    stages: {
      firstTextCount: firstTextSamples.length,
      firstTextP50Ms: computePercentile(firstTextSamples, 50),
      firstTextP95Ms: computePercentile(firstTextSamples, 95),
      rpcDispatchP50Ms: computePercentile(rpcDispatchSamples, 50),
      rpcDispatchP95Ms: computePercentile(rpcDispatchSamples, 95),
      firstDeltaP50Ms: computePercentile(firstDeltaSamples, 50),
      firstDeltaP95Ms: computePercentile(firstDeltaSamples, 95),
      firstBubbleCount: firstBubbleSamples.length,
      firstBubbleP50Ms,
      firstBubbleP95Ms: computePercentile(firstBubbleSamples, 95),
      totalTurnP50Ms,
      totalTurnP95Ms: computePercentile(clientLsTotalSamples, 95) || p95Ms,
      sampleCount: Math.max(clientLsTotalSamples.length, firstBubbleSamples.length),
    },
  };
}
