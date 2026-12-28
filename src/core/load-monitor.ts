type Measurement = { label: string; total: number; wait: number; model: number };
type Clock = {
  ackAt: number;
  receivedAt: number;
  slotAt?: number;
  slotRequestedAt?: number;
  textAt?: number;
  sentAt?: number;
};

import { monitorEventLoopDelay } from 'node:perf_hooks';
import { randomBytes, createHmac } from 'node:crypto';

// Process-local sampling. Never retain message bodies, account IDs or session keys.
export function createLoadMonitor(cap = 600) {
  const salt = randomBytes(16);
  const live = { slots: 0, heavy: 0, intake: 0, mux: 0, lanes: 0 };
  const peak = { ...live };
  const samples = new Map<string, number[]>();
  const turns: Measurement[] = [];
  let merged = 0,
    pauses = 0,
    promotions = 0,
    histogram: ReturnType<typeof monitorEventLoopDelay> | undefined,
    resetAt = 0;
  let trajectoryReads = 0,
    trajectoryHits = 0;
  let enabled = true;
  function enable(on = true) {
    enabled = on;
    if (!enabled) {
      histogram?.disable();
      histogram = undefined;
      return;
    }
    if (histogram) return;
    histogram = monitorEventLoopDelay({ resolution: 20 });
    histogram.enable();
    resetAt = Date.now();
  }
  function change(name: keyof typeof live, diff: number) {
    if (!enabled) return;
    live[name] += diff;
    peak[name] = Math.max(peak[name], live[name]);
  }
  function sample(name: string, value: number) {
    if (!enabled) return;
    if (!Number.isFinite(value) || value < 0) return;
    if (!samples.has(name)) samples.set(name, []);
    const list = samples.get(name)!;
    list.push(value);
    if (list.length > cap) list.shift();
  }
  function summary(values: number[]) {
    if (!values.length) return null;
    const sorted = values.slice().sort((a, b) => a - b);
    const pct = (p: number) => Math.round(sorted[Math.ceil(sorted.length * p) - 1]! * 100) / 100;
    return { n: sorted.length, p50: pct(0.5), p95: pct(0.95) };
  }
  function record(key: string, clock: Clock) {
    if (!enabled) return;
    const total = clock.ackAt - clock.receivedAt;
    if (!key || !Number.isFinite(total) || total < 0 || !(clock.receivedAt > 0)) return;
    const label =
      (/^(?:[^:]+:)?group:/.test(key) ? '群 ' : '会话 ') +
      createHmac('sha256', salt).update(String(key)).digest('hex').slice(0, 6);
    const wait = Number(clock.slotAt) - Number(clock.slotRequestedAt);
    const model = Number(clock.textAt) - Number(clock.sentAt);
    turns.push({ label, total, wait, model });
    if (turns.length > cap) turns.shift();
  }
  function snapshot() {
    if (!enabled) return null;
    const groups = new Map<string, Measurement[]>();
    for (const row of turns) {
      if (!groups.has(row.label)) groups.set(row.label, []);
      groups.get(row.label)!.push(row);
    }
    const top = Array.from(groups, ([label, rows]) => {
      const stats = (name: 'total' | 'wait' | 'model') =>
        summary(rows.map((row) => row[name]).filter((x) => Number.isFinite(x) && x >= 0));
      return { label, total: stats('total'), wait: stats('wait'), model: stats('model') };
    })
      .sort((a, b) => (b.total?.p95 ?? 0) - (a.total?.p95 ?? 0))
      .slice(0, 6);
    const loop = histogram?.count
      ? Math.max(0, Math.round((histogram.percentile(95) / 1e6 - 20) * 10) / 10)
      : null;
    if (histogram && Date.now() - resetAt >= 60000) {
      histogram.reset();
      resetAt = Date.now();
    }
    return {
      live: { ...live },
      peak: { ...peak },
      merged,
      pauses,
      promotions,
      loop,
      cap,
      top,
      trajectoryReads,
      trajectoryHits,
      stages: Object.fromEntries(Array.from(samples, ([k, values]) => [k, summary(values)])),
    };
  }
  function trajectory(reused: boolean, alreadyCounted = false) {
    if (!enabled) return;
    if (!alreadyCounted) trajectoryReads++;
    if (reused) trajectoryHits++;
  }
  return {
    enable,
    change,
    sample,
    record,
    snapshot,
    trajectory,
    promote: () => promotions++,
    merge: () => merged++,
    pause: () => pauses++,
  };
}

export const loadMonitor = createLoadMonitor();
