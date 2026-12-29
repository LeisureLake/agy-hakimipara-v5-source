type ReplyState = { lastAiReplyAt: number; lastActionAt: number; wakeConfig?: { noActionCount: number } };
interface Receipt {
  ackAt: number;
  readyAt: number;
  sendAt: number;
  failed?: boolean;
  timedOut?: boolean;
  rateLimited?: boolean;
}
interface Clock {
  readyAt?: number;
  sendAt?: number;
  qqTextReadyAt?: number;
  ackAt?: number;
  sendFailed?: boolean | undefined;
  timedOut?: boolean;
  rateLimited?: boolean;
  silent?: boolean;
}
interface Outcome {
  receipt?: Receipt;
  sendToolHit: boolean;
  turnStart: number;
  st: ReplyState;
  streamSt?: { sentCount: number; firstSentAt: number; splitMode: string };
  fastReplyFirstSentAt: number;
  clock?: Clock;
  key: string;
  ended: { reason?: { message?: string; error?: { message?: string }; kind?: string } };
  loadMonitor: { record(key: string, clock: Clock): void };
  runtimeMetrics: {
    recordPerformance?(clock: Clock, status: string): void;
    recordTurnOutcome(details: Record<string, unknown>): void;
  };
  frame: { event?: { data?: { timings?: { totalTurnMs: number }; backend?: string } } };
  wakeTiming?: {
    receivedAt: number;
    scheduledAt: number;
    wakeAt: number;
    retryWaitMs?: number;
    retryCount?: number;
    chat: string;
    content: string;
    originalEnqueuedAt?: number;
    enqueuedAt: number;
  };
  fastEnvelopeHandled: boolean;
}

import { parsePlatformKey } from './platform-key.js';

// Called after transport acceptance. Keep first reply and final action clocks separate.
// Streaming bubbles update activity, but only the completed turn clears no-action state.
export function recordReplySuccess(
  state: ReplyState,
  replyAt: number,
  actionAt = replyAt,
  { partial = false } = {},
) {
  state.lastAiReplyAt = replyAt;
  state.lastActionAt = actionAt;
  if (!partial && state.wakeConfig) state.wakeConfig.noActionCount = 0;
}

function replyStatus(clock: Clock, kind: unknown) {
  if (kind === 'aborted') return 'cancelled';
  if (kind === 'error' || (clock.sendFailed && !clock.ackAt)) return 'failed';
  if (clock.ackAt) return 'acknowledged';
  return clock.silent ? 'silent' : 'missingReceipt';
}
export function finishReplyTurn({
  receipt,
  sendToolHit,
  turnStart,
  st,
  streamSt,
  fastReplyFirstSentAt,
  clock,
  key,
  ended,
  loadMonitor,
  runtimeMetrics,
  frame,
  wakeTiming,
  fastEnvelopeHandled,
}: Outcome) {
  const turnReplied = Boolean(
    receipt?.ackAt || sendToolHit || (turnStart > 0 && st.lastAiReplyAt >= turnStart),
  );
  const turnLatencyMs = turnStart > 0 ? Math.max(0, Date.now() - turnStart) : 0;
  const streamedFirst = Number(streamSt?.sentCount) > 0;
  const firstBubbleAt = receipt?.ackAt || streamSt?.firstSentAt || fastReplyFirstSentAt;
  const firstBubbleMs =
    turnStart > 0 && firstBubbleAt >= turnStart ? Math.max(1, firstBubbleAt - turnStart) : 0;
  if (clock) {
    if (receipt?.readyAt) clock.readyAt = Math.min(clock.readyAt || Infinity, receipt.readyAt);
    if (receipt?.sendAt) clock.sendAt = receipt.sendAt;
    if (receipt?.ackAt && !sendToolHit && parsePlatformKey(key)?.platform === 'qq') {
      clock.qqTextReadyAt = receipt.readyAt;
    }
    if (firstBubbleAt > 0) clock.ackAt = firstBubbleAt;
    const reason = ended.reason || {};
    const message = String(reason.message || reason.error?.message || '');
    clock.sendFailed ||= receipt?.failed;
    clock.timedOut = receipt?.timedOut || /timeout|timed out|超时/i.test(message);
    clock.rateLimited = receipt?.rateLimited || /\b429\b|限流|rate limit/i.test(message);
    const status = replyStatus(clock, reason.kind);
    if (status === 'acknowledged') loadMonitor.record(key, clock);
    runtimeMetrics.recordPerformance?.(clock, status);
  }
  const rawLsTimings = frame.event?.data?.timings || null;
  const retryWaitMs = wakeTiming?.retryWaitMs || 0;
  runtimeMetrics.recordTurnOutcome({
    replied: turnReplied,
    latencyMs: turnLatencyMs,
    delivery:
      wakeTiming && firstBubbleMs
        ? {
            intakeMs: wakeTiming.scheduledAt - wakeTiming.receivedAt,
            debounceMs: wakeTiming.wakeAt - wakeTiming.scheduledAt - retryWaitMs,
            retryWaitMs,
            retryCount: wakeTiming.retryCount || 0,
            chat: wakeTiming.chat,
            content: wakeTiming.content,
            prepareMs: (wakeTiming.originalEnqueuedAt ?? wakeTiming.enqueuedAt) - wakeTiming.wakeAt,
            queueMs: turnStart - wakeTiming.enqueuedAt,
            endToEndMs: firstBubbleAt - wakeTiming.receivedAt,
            ...(receipt?.ackAt
              ? {
                  beforeSendMs: receipt.readyAt - turnStart,
                  sendQueueMs: receipt.sendAt - receipt.readyAt,
                  transportMs: receipt.ackAt - receipt.sendAt,
                }
              : {}),
          }
        : null,
    key,
    backend: String(frame.event?.data?.backend || ''),
    stageTimings: rawLsTimings
      ? {
          ...rawLsTimings,
          firstBubbleMs: turnReplied ? firstBubbleMs : 0,
          totalTurnMs: turnLatencyMs || rawLsTimings.totalTurnMs || 0,
        }
      : turnReplied && turnStart > 0
        ? { firstBubbleMs, totalTurnMs: turnLatencyMs }
        : null,
    streamedFirstBubble: streamedFirst,
    streamSplitMode: streamedFirst ? String(streamSt?.splitMode || '') : '',
    fastTagUsed: Boolean(fastEnvelopeHandled),
  });
}
