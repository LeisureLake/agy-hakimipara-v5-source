import { lstat, open, realpath } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { sanitizeForLive } from '../agy/prompt-budget-and-preview.js';
import { SENSITIVE_PATTERN } from '../sensitive.js';
import { cliHome } from './agy-home-runtime.js';
import type { AgSession, AgState } from './agy-turn-types.js';
import type { CliHost } from './agy-cli-types.js';

type Fields = Record<string, unknown>;
type ResultContext = {
  session: AgSession;
  turnState: AgState;
  stream: { timedOut: boolean };
  turnId: string;
  turnModel: string;
  sessionId: string;
  startedAt: number;
};
type Call = { callId: string; toolName: string };
type Completion = Call & { isError: boolean; error: string | undefined; durationSeconds: number | undefined };
const webTools = new Set(['search_web', 'read_url_content']);
const maxBytes = 16 * 1024;

function preview(value: unknown): string {
  if (value == null) return '';
  if (typeof value === 'object' && !Object.keys(value).length) return '';
  const text = typeof value === 'string' ? value : JSON.stringify(sanitizeForLive(value));
  if (!text.trim()) return '';
  const sensitive =
    /(?:authorization|cookie|password|passwd|secret|credential|api[_-]?key|token)["']?\s*[:=]\s*(?!["']?\[REDACTED\])|Bearer\s+\S+/i;
  const lines = String(sanitizeForLive(text)).split(/\r?\n/);
  return lines.map((line) => (sensitive.test(line) || SENSITIVE_PATTERN.test(line) ? '[REDACTED]' : line)).join('\n');
}

function inlineOutput(info: Fields, step: Fields) {
  for (const source of [info, step]) {
    for (const key of ['output', 'result', 'content', 'summary', 'response']) {
      const text = preview(source[key]);
      if (text) return text;
    }
  }
  return '';
}

// Only the exact, current step may contribute to the live preview. Never scan a transcript.
async function readPreview(home: string, id: string, index: string, startedAt: number) {
  const root = await realpath(home);
  const file = path.join(
    root,
    '.gemini',
    'antigravity-cli',
    'brain',
    id,
    '.system_generated',
    'steps',
    index,
    'output.txt',
  );
  if (path.relative(file, await realpath(file))) return '';
  const before = await lstat(file);
  if (!before.isFile() || before.nlink !== 1 || before.mtimeMs < startedAt) return '';
  const handle = await open(file, 'r');
  try {
    const stat = await handle.stat();
    if (stat.ino !== before.ino || stat.dev !== before.dev || stat.nlink !== 1 || !stat.isFile()) return '';
    const buf = Buffer.alloc(maxBytes);
    const { bytesRead } = await handle.read(buf, 0, maxBytes, 0);
    return preview(buf.toString('utf8', 0, bytesRead));
  } finally {
    await handle.close();
  }
}

function validStep(index: unknown, id: unknown, tool: string) {
  return (
    webTools.has(tool) &&
    typeof id === 'string' &&
    /^[\w-]{1,128}$/.test(id) &&
    (typeof index === 'number' || typeof index === 'string') &&
    /^(0|[1-9]\d*)$/.test(String(index)) &&
    Number.isSafeInteger(Number(index))
  );
}

export function createCliToolResults(host: CliHost, ctx: ResultContext) {
  const { session, turnState, sessionId, turnId, turnModel, startedAt } = ctx;
  const home = cliHome(host);
  const pending = new Map<string, { event: Completion; timer: NodeJS.Timeout }>();
  const reads = new Set<Promise<void>>();
  function emit(event: Completion, output: string) {
    clearTimeout(pending.get(event.callId)?.timer);
    pending.delete(event.callId);
    host._emitLive({ type: 'tool_result', sessionId, turnId, model: turnModel, ...event, output });
  }

  function publish(
    call: Call,
    step: Fields,
    info: Fields,
    rawName: string,
    isError: boolean,
    error: string,
    first: boolean,
  ) {
    if (!first && !pending.has(call.callId)) return;
    const message = preview(error);
    const output = inlineOutput(info, step) || message;
    const seconds = Number(step.duration_seconds);
    const event = {
      ...call,
      isError,
      error: isError ? message || output : undefined,
      durationSeconds: Number.isFinite(seconds) ? seconds : undefined,
    };
    if (output || isError) return emit(event, output);
    if (!first) return;
    // Give duplicate DONE frames a chance to fill in a blank without keeping a card busy for the whole turn.
    const timer = setTimeout(() => emit(event, ''), 750);
    timer.unref();
    pending.set(call.callId, { event, timer });
    const id = session.conversationId;
    if (!id || !validStep(step.step_index, id, rawName) || reads.size >= 8) return;
    const current = () =>
      pending.get(call.callId)?.event === event &&
      session.conversationId === id &&
      session.activeTurn === turnState &&
      !turnState.aborted &&
      !ctx.stream.timedOut;
    const read = () => readPreview(home, id, String(step.step_index), startedAt).catch(() => '');
    // Some CLI versions finish writing output.txt just after the first DONE.
    const task = (async () => {
      let text = await read();
      if (!text && current()) {
        await delay(35);
        if (current()) text = await read();
      }
      if (text && current()) emit(event, text);
    })().finally(() => reads.delete(task));
    reads.add(task);
  }

  async function flushToolResults() {
    if (reads.size) await Promise.race([Promise.allSettled(reads), delay(120, undefined, { ref: false })]);
    for (const { event } of pending.values()) emit(event, '');
  }
  return { publish, flushToolResults };
}
