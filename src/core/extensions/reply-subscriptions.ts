type Hooks = Partial<Record<'onMessage' | 'onBeforeWake' | 'onAfterReply' | 'onReplyDelivered', unknown>>;
type Plugin = { id: string; enabled: boolean; loadFailed?: boolean; hooks: Hooks };
type Context = Record<string, unknown>;
type Input = {
  sessionKey: string;
  kind: string;
  isOwner: boolean;
  id: string | number;
  userId: string | number;
};
type Source = { receivedAt: number; messageId: string | number; current(): boolean };
type Generation = { key: string; epoch: number };
type Pending = Generation & { id: string; at: number; connected: () => boolean };
type Admission = { admitEpoch?: number };
interface Options {
  registry: Map<string, Plugin>;
  disabledIds: Set<string>;
  dispatch(
    name: 'onReplyDelivered',
    payload: { sessionKey: string; replyDelivery: string; messages: unknown[] },
    targets: Set<string>,
    meta: null,
  ): Promise<unknown>;
}
// Extension exceptions can embed both private text and the per-wake token.
// Use the same diagnostic before worker IPC and in the bridge's error history.
export const REPLY_DELIVERY_ERROR = '回复送达回调失败，已隐藏异常详情';

export const validDeliveryRequest = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(value);

const usesDelivery = (hooks: Hooks) =>
  hooks?.onMessage && hooks.onBeforeWake && hooks.onAfterReply && hooks.onReplyDelivered;

export function replyCommandContext(ctx: Context, hooks: Hooks) {
  const { verifiedOwnerInput, ...base } = ctx || {};
  if (usesDelivery(hooks)) base.verifiedOwnerInput = verifiedOwnerInput === true;
  return base;
}

export function verifiedOwnerInput(ctx: Input, source: Source) {
  const age = Date.now() - source?.receivedAt;
  return (
    ctx.kind === 'private' &&
    ctx.isOwner === true &&
    ctx.sessionKey === 'qq:private:' + ctx.userId &&
    String(ctx.id) === String(ctx.userId) &&
    /^[1-9]\d{4,12}$/.test(String(ctx.userId)) &&
    /^-?[1-9]\d*$/.test(String(source?.messageId)) &&
    age >= 0 &&
    age < 60_000 &&
    source.current?.() === true
  );
}

export function replyHookContext(name: string, ctx: Context, hooks: Hooks) {
  if (name !== 'onBeforeWake' || !ctx) return ctx;
  const { replyDeliveryAvailable, ...base } = ctx;
  if (usesDelivery(hooks)) {
    base.replyDeliveryAvailable = replyDeliveryAvailable === true;
  }
  return base;
}

// An owner message, its next wake, and the delivery must run in the same
// generation. Never keep a transcript or expose a OneBot message ID to hooks.
export function createReplySubscriptions({ registry, disabledIds, dispatch }: Options) {
  let current: Generation | Pending | null = null;
  let epoch = 0;
  const reset = (scope?: string | Admission) => {
    if (typeof scope === 'string' && scope && current && current.key !== scope) {
      return epoch;
    }
    if (
      scope &&
      typeof scope === 'object' &&
      scope.admitEpoch != null &&
      current &&
      scope.admitEpoch < current.epoch
    ) {
      return epoch;
    }
    current = null;
    return ++epoch;
  };
  const active = (rec: Plugin | undefined) =>
    rec?.enabled && !rec.loadFailed && !disabledIds.has(rec.id) && usesDelivery(rec.hooks);

  function incoming(ctx: Input, source: Source, { admitEpoch }: Admission = {}) {
    const isVerifiedOwner = verifiedOwnerInput(ctx, source);
    if (!isVerifiedOwner && admitEpoch != null && current && admitEpoch < current.epoch) {
      return;
    }
    const nextEpoch = reset();
    if (!isVerifiedOwner) return;
    current = {
      key: ctx.sessionKey,
      id: String(source.messageId),
      at: source.receivedAt,
      connected: source.current,
      epoch: nextEpoch,
    };
  }

  function wake(
    ctx: { isOwnerSession: boolean; unreadCount: number; reason: string; sessionKey: string },
    source: Source,
  ) {
    const input = current;
    reset();
    if (
      !input ||
      !('id' in input) ||
      !input.id ||
      ctx.isOwnerSession !== true ||
      ctx.unreadCount !== 1 ||
      !['private', 'bootstrap'].includes(ctx.reason) ||
      input.key !== ctx.sessionKey ||
      String(source?.messageId) !== input.id ||
      source?.receivedAt !== input.at ||
      Date.now() < input.at ||
      Date.now() - input.at >= 60_000
    )
      return null;
    const generation = { key: input.key, epoch: input.epoch };
    const subscribers = new Map<string, { rec: Plugin; token: string }>();
    current = generation;
    const valid = () =>
      current === generation &&
      Date.now() >= input.at &&
      Date.now() - input.at < 600_000 &&
      input.connected?.() === true;
    if (!valid()) return null;
    let consumed = false;
    return {
      request(id: string, token: unknown) {
        const rec = registry.get(id);
        if (valid() && rec && active(rec) && validDeliveryRequest(token))
          subscribers.set(id, { rec, token });
      },
      get deliver() {
        if (!valid() || !subscribers.size) return undefined;
        return async (messages: readonly unknown[]) => {
          if (consumed || !valid()) return;
          consumed = true;
          for (const [id, { rec, token }] of subscribers) {
            if (!valid()) return;
            if (registry.get(id) !== rec || !active(rec)) continue;
            await dispatch(
              'onReplyDelivered',
              {
                sessionKey: input.key,
                replyDelivery: token,
                messages: [...messages],
              },
              new Set([id]),
              null,
            );
          }
        };
      },
    };
  }
  return { incoming, wake, reset };
}
