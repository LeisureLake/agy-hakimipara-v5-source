import { truncateText } from '../core/md-to-plain.js';
import { makePlatformKey } from '../core/platform-key.js';
type Segment = { type?: string; data?: { text?: string; qq?: string | number } };
export type Event = {
  post_type?: string;
  message_type?: string;
  self_id?: string | number;
  user_id?: string | number;
  group_id?: string | number;
  message_id?: string | number;
  message?: Segment[] | string;
  notice_type?: string;
};
type Rules = { private?: unknown[]; groups?: unknown[] };
export interface Config {
  allow?: Rules;
  deny?: Rules;
  allowAllWhenEmpty?: boolean;
  consolePort?: number;
  onebot?: { mode?: string; reversePath?: string; accessToken?: string };
  agy?: { backendMode?: string; externalApi?: Record<string, unknown>; turnTimeoutMs?: number };
}
export type Line = { role: 'user' | 'assistant'; content: string; speaker?: number };
type Target = { self: string; kind: 'group' | 'private'; id: string };
export type Ports = {
  reply(lines: readonly Line[], signal: AbortSignal, target: Target): Promise<string>;
  send(target: Target, text: string): Promise<unknown>;
  fault(): void;
  overloaded?(): void;
};
const matches = (list: unknown[] | undefined, id: string) =>
  Array.isArray(list) && list.some((x) => String(x) === id);
function parse(event: Event, cfg: Config) {
  const { message_type: kind, message } = event;
  if (event.post_type !== 'message' || (kind !== 'group' && kind !== 'private')) return;
  const self = String(event.self_id ?? ''),
    user = String(event.user_id ?? '');
  const id = kind === 'group' ? String(event.group_id ?? '') : user;
  if ([self, user, id].some((x) => !(/^[1-9]\d*$/.test(x) && Number.isSafeInteger(+x))) || user === self)
    return;
  const scope = kind === 'group' ? 'groups' : 'private';
  if (matches(cfg.deny?.[scope], id) || matches(cfg.deny?.private, user)) return;
  const empty = !cfg.allow?.groups?.length && !cfg.allow?.private?.length;
  if (!(empty && cfg.allowAllWhenEmpty === true) && !matches(cfg.allow?.[scope], id)) return;
  let body = '';
  if (Array.isArray(message)) {
    if (kind === 'group' && !message.some((x) => x?.type === 'at' && String(x.data?.qq) === self)) return;
    body = message
      .filter((x) => x?.type === 'text')
      .map((x) => x.data?.text ?? '')
      .join('');
  } else if (typeof message === 'string') {
    if (kind === 'group' && !new RegExp('\\[CQ:at,qq=' + self + '(?:,|\\])').test(message)) return;
    body = message.replace(/\[CQ:[^\]]*\]/g, '');
  }
  const content = truncateText(body.trim(), 4000);
  if (!content) return;
  const key = self + ':' + makePlatformKey('qq', kind, id);
  return { target: { kind, id, self } as Target, key, content, user };
}

// A provider may keep its promise pending even after cancellation. The next
// message in this conversation must still be able to run.
async function awaitReply(ports: Ports, lines: Line[], signal: AbortSignal, target: Target) {
  signal.throwIfAborted();
  const cancelled = Promise.withResolvers<never>();
  const abort = () => cancelled.reject(signal.reason);
  signal.addEventListener('abort', abort, { once: true });
  try {
    return await Promise.race([cancelled.promise, ports.reply(lines, signal, target)]);
  } finally {
    signal.removeEventListener('abort', abort);
  }
}

export function createBasicChat(cfg: Config, ports: Ports) {
  const active = new Map<string, AbortController>();
  const done = new Set<string>();
  function remember(token: string) {
    done.add(token);
    if (done.size > 4096) done.delete(done.values().next().value!);
  }
  const queues = new Map<string, Promise<void>>();
  const history = new Map<string, { token: string; user: string; lines: Line[] }[]>();
  let closed = false,
    seq = 0;
  async function receive(event: Event) {
    if (closed) return;
    const mid = event.message_id == null ? '' : String(event.message_id);
    if (
      event.post_type === 'notice' &&
      mid &&
      ['group_recall', 'friend_recall'].includes(event.notice_type ?? '')
    ) {
      const kind = event.notice_type === 'group_recall' ? 'group' : 'private';
      const id = kind === 'group' ? event.group_id : event.user_id;
      if (id == null || event.self_id == null) return;
      const key = event.self_id + ':' + makePlatformKey('qq', kind, String(id));
      const token = key + ':' + mid;
      active.get(token)?.abort();
      remember(token);
      const turns = history.get(key);
      if (turns)
        history.set(
          key,
          turns.filter((t) => t.token !== token),
        );
      return;
    }
    const input = parse(event, cfg);
    if (!input) return;
    const { target, key, content, user } = input;
    const token = key + ':' + (mid || '~' + ++seq);
    if (active.has(token) || done.has(token)) return;
    if (active.size >= 128) {
      if (ports.overloaded) ports.overloaded();
      else ports.fault();
      return;
    }
    const controller = new AbortController();
    active.set(token, controller);
    const job = (queues.get(key) ?? Promise.resolve())
      .then(async () => {
        if (controller.signal.aborted) return;
        const previous = history.get(key) ?? [];
        // Only the six retained turns link group senders to local labels. Never pass QQ IDs to the model.
        const line: Line = { role: 'user', content };
        if (target.kind === 'group') {
          const known = previous.find(t => t.user === user)?.lines[0]?.speaker;
          line.speaker = known ?? 1 + Math.max(0, ...previous.map(t => t.lines[0]?.speaker ?? 0));
        }
        const lines = [...previous.flatMap(t => t.lines), line];
        const timeout = Math.max(1000, Math.min(120000, Number(cfg.agy?.turnTimeoutMs) || 60000));
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(timeout)]);
        const text = truncateText((await awaitReply(ports, lines, signal, target)).trim(), 2000);
        if (!text || signal.aborted || closed) return;
        await ports.send(target, text);
        if (closed || controller.signal.aborted) return;
        const turns = history.get(key) ?? [];
        history.delete(key);
        history.set(key, [
          ...turns.slice(-5),
          {
            token,
            user,
            lines: [
              line,
              { role: 'assistant', content: text },
            ],
          },
        ]);
        if (history.size > 128) history.delete(history.keys().next().value!);
        if (mid) remember(token);
      })
      .catch(() => {
        if (!controller.signal.aborted) ports.fault();
      });
    queues.set(key, job);
    try {
      await job;
    } finally {
      active.delete(token);
      if (queues.get(key) === job) queues.delete(key);
    }
  }
  return {
    receive,
    close() {
      closed = true;
      for (const op of active.values()) op.abort();
      history.clear();
    },
    pending: () => active.size,
  };
}
