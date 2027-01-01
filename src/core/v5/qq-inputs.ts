import { wakeSpeaker } from './wake-intents.js';
import { fallbackChannel } from '../runtime-error-telemetry.js';
import { MAX_CLIENT_LS_PROMPT_CHARS } from '../agy-client.js';
import { canBackfillVision, classifyWakeVision } from '../async-vision-backfill.js';
import { passesMemoryQueryGate } from '../bm25-search.js';
import { isGroupSessionKey, isPrivateSessionKey, parsePlatformKey } from '../platform-key.js';

import { type BackendBase } from './qq-context.js';
import type { Conversation, Embed, Info, Inputs, Options, Owner, Plan, Snapshot } from './qq-types.js';


type WakeInputServices = Pick<BackendBase,
  | 'cfg' | 'semanticAux' | 'deps' | 'isActiveExternalBackend' | 'sqliteMemory' | 'preCacheWakeSnapshotImages'
  | 'wakeReasonSeq' | 'api' | 'getDshReady' | 'isAgyBackend' | 'extractContextQueryV2' | 'ownerContext' | 'buildWakeSnapshotV2'
>;

export function wakeInputTrigger(opts: Options, wakeReasonSeq: WakeInputServices['wakeReasonSeq']) {
  return Number(opts.retry?.triggerSeq || opts.triggerSeq || wakeReasonSeq?.(opts.wakeReason!) || 0) || 0;
}

function imageBudget(
  fast: NonNullable<WakeInputServices['cfg']['socialV2']>['fastPath'],
  explicit: boolean, external: boolean, reason: string, visionRows: Conversation['unread'],
) {
  const directed = /^(?:atMention|nameMention|quote|direct)\b/i.test(reason);
  // External turns cannot retrieve a cold image later. Only extend directed
  // media turns, keeping explicit user deadlines and passive wakes intact.
  const cold = external && directed && visionRows.some(m =>
    !m.isSelf && (m.media?.some(it => it.kind === 'image') || (m.hasMedia && !m.media?.length)));
  return explicit
    ? Number(fast?.explicitImagePreCacheTimeoutMs) || 1800
    : Number(fast?.preCacheTimeoutMs) || (cold ? 1500 : 250);
}

function createInputPlan(base: Pick<BackendBase, 'cfg' | 'semanticAux' | 'deps' | 'isActiveExternalBackend'>) {
  const { cfg, semanticAux, deps, isActiveExternalBackend } = base;

  // 预热和正式唤醒都走同一个 recallAsync，让 3.4.6 的缓存命中、超时降级和迟到向量复用生效。
  let embedWakeText: Embed;
  let embedBackend: string | undefined;
  function currentEmbedder() {
    const aux = cfg.semanticAux;
    const backend = JSON.stringify([
      aux?.embeddingBackend,
      aux?.embeddingModel,
      aux?.embeddingBaseUrl,
      aux?.openaiBaseUrl,
    ]);
    if (backend !== embedBackend) {
      embedBackend = backend;
      embedWakeText = (txt) => semanticAux.embedText(txt);
    }
    return embedWakeText;
  }

  function wakeAccess(key: string) {
    const raw = deps.isOwnerPrivateSessionKey?.(key) ? deps.getOwnerInteropContext?.() : null;
    return raw && raw.syncEnabled !== false ? raw : null;
  }

  function accessKey(owner: Owner | null) {
    return JSON.stringify([!!owner, owner?.ownerQq ?? owner?.ownerQQ, owner?.ownerWechatId]);
  }

  function inputPlan(
    key: string,
    st: Conversation,
    context: string,
    reason: string,
    visionRows = st?.unread,
    triggerSeq = 0,
  ): Plan {
    // Context includes sender names and earlier replies. Classify only new user text.
    const incoming = (st?.unread || []).filter((m) => m && !m.isSelf).slice(-8);
    const texts = incoming.map((m) => String(m.plain || m.text || '').trim());
    const query = texts.join(' ').trim() || context;
    const idle =
      texts.length &&
      texts.every((t) => t && !passesMemoryQueryGate(t)) &&
      !incoming.some((m) => m.hasMedia || m.media?.length || m.hasForward);
    const recallQuery = idle ? texts.at(-1)! : context;
    const fast = cfg.socialV2?.fastPath;
    const history = /记得|以前|之前|上次|去年|当时|说过|聊过|回忆|旧账|档案|谁是|印象/i.test(query);
    const deepFactCue =
      history || /喜欢|最爱|讨厌|爱好|生日|约定|答应|叫什么|忌口|过敏|在哪|什么梗/i.test(query);
    const hasAnyMedia = incoming.some((m) => m.hasMedia || m.media?.length || m.hasForward);
    const skipRemoteEmbed = Boolean(
      fast?.shortChatSkipRemoteEmbed !== false &&
      !deepFactCue &&
      !hasAnyMedia &&
      query.length > 0 &&
      query.length <= 24,
    );
    // Later interjections cannot change the trigger's vision deadline.
    const trigger = triggerSeq > 0 ? visionRows.findIndex(row => row.seq === triggerSeq) : -1;
    if (trigger >= 0 && trigger < visionRows.length - 1) visionRows = visionRows.slice(0, trigger + 1);
    const { explicit, defer } = classifyWakeVision({
      isGroup: isGroupSessionKey(key),
      wakeReason: reason,
      unreadMessages: visionRows,
    });
    const recall = history
      ? Number(cfg.semanticAux?.historyEmbedTimeoutMs) || 1200
      : Number(cfg.semanticAux?.wakeEmbedTimeoutMs) || 150;
    const external = isActiveExternalBackend();
    const image = imageBudget(fast, explicit, external, reason, visionRows);
    const cap = Number(fast?.wakePrepareTimeoutMs) || Math.max(recall, image);
    const ownerInterop = wakeAccess(key);
    const deferVision = defer && !external && canBackfillVision(cfg);
    return {
      start: Date.now(),
      deferVision,
      access: accessKey(ownerInterop),
      ownerInterop,
      recallQuery,
      skipRemoteEmbed,
      recall: Math.max(1, Math.min(cap, recall)),
      image: Math.max(1, Math.min(cap, image)),
    };
  }

  // Both deadlines start at prewarm. Reusing a ticket never restarts the clock.

  return { currentEmbedder, wakeAccess, accessKey, inputPlan };
}

function createInputTasks(base: WakeInputServices & ReturnType<typeof createInputPlan>) {
  const { sqliteMemory, currentEmbedder, preCacheWakeSnapshotImages } = base;

  function timedInput<T>(
    plan: Plan,
    kind: 'recall' | 'image',
    run: (remaining: number, info: Info) => Promise<T>,
    fallback: T,
  ) {
    const start = Date.now();
    const remaining = Math.max(0, plan.start + plan[kind] - start);
    const info: Info = {};
    let timer: NodeJS.Timeout;
    const deadline = new Promise<T>((resolve) => {
      timer = setTimeout(() => {
        info.expired = true;
        resolve(fallback);
      }, remaining);
    });
    // Leave the inner timeout room to return partial images or text matches.
    const work = Promise.resolve()
      .then(() => run(Math.max(1, remaining - 5), info))
      .catch(() => fallback);
    const task = Promise.race([work, deadline]).finally(() => {
      clearTimeout(timer);
      info.ms = Date.now() - start;
    });
    return { task, info };
  }

  function recallWakeFacts(key: string, st: Conversation, plan: Plan, triggerSeq = 0) {
    const { speakerId, recentHumanLines, signature } = wakeSpeaker(st.recentMessages, st.unread, triggerSeq);
    const current = () => signature === wakeSpeaker(st.recentMessages, st.unread, triggerSeq).signature;
    const facts = timedInput(
      plan,
      'recall',
      (embedTimeoutMs, info) => {
        const isPriv = isPrivateSessionKey(key) || key === 'desktop:pet';
        const speaker = speakerId.replace(/\D/g, '');
        return sqliteMemory.recallAsync({
          scope: key,
          query: plan.recallQuery,
          limit: 4,
          includeDm: isPriv,
          recentContext: recentHumanLines,
          ownerUid: speaker || (isPriv ? parsePlatformKey(key)?.id : '') || '',
          historyBudgetMs: 30,
          ownerInterop: plan.ownerInterop,
          embedFn: currentEmbedder(),
          embedTimeoutMs,
          skipRemoteEmbed: Boolean(plan.skipRemoteEmbed),
          timing: info,
        });
      },
      null,
    );
    return { ...facts, current };
  }

  function cacheWakeImages(key: string, snapshot: Snapshot, plan: Plan, triggerSeq = 0) {
    // The loader walks backwards. Give the trigger and preceding image first
    // choice without changing model text order, read watermarks or fact locks.
    const rows = snapshot.messages;
    const index = triggerSeq > 0 ? rows.findIndex(row => row.seq === triggerSeq) : -1;
    if (index >= 0 && index < rows.length - 1) {
      snapshot = { ...snapshot, messages: [...rows.slice(index + 1), ...rows.slice(0, index + 1)] };
    }
    return timedInput(
      plan,
      'image',
      (timeoutMs, timing) => preCacheWakeSnapshotImages(key, snapshot, { timeoutMs, timing }),
      [],
    );
  }

  return { recallWakeFacts, cacheWakeImages };
}

function createPrewarmer(
  base: WakeInputServices & ReturnType<typeof createInputPlan> & ReturnType<typeof createInputTasks>,
) {
  const {
    cfg,
    api,
    getDshReady,
    isAgyBackend,
    extractContextQueryV2,
    ownerContext,
    sqliteMemory,
    inputPlan,
    recallWakeFacts,
    buildWakeSnapshotV2,
    preCacheWakeSnapshotImages,
    cacheWakeImages,
    isActiveExternalBackend,
  } = base;

  // 每次合并计时器独享一个票据。改期或取消后，不会把旧结果交给下一条唤醒。
  const preparedByTimer = new WeakMap<
    object,
    { key: string; reason: string; inputs: Inputs; startedAt: number }
  >();

  function prewarmWakeTransport() {
    if (typeof getDshReady === 'function' && !getDshReady()) return;
    if (isActiveExternalBackend()) {
      try {
        api?.prewarmExternalConnection?.();
      } catch (cause) {
        fallbackChannel.publish(
          'bridge.qq-send-chain-and-prompt-queue:fallback:prewarmWakeTransport.prewarmExternalConnection', cause,
        );
      }
    }
  }

  function prewarmWakeInputs(key: string, reason: string, st: Conversation, ticket: object) {
    const liveReady = typeof getDshReady === 'function' ? getDshReady() : true;
    if (
      !liveReady ||
      cfg.socialV2?.fastPath?.enabled === false ||
      cfg.socialV2?.fastPath?.debouncePrewarm === false
    )
      return;
    prewarmWakeTransport();
    const defaultBudget = typeof MAX_CLIENT_LS_PROMPT_CHARS === 'number' ? MAX_CLIENT_LS_PROMPT_CHARS : 28000;
    const limit = Math.min(defaultBudget, Math.max(8000, Number(cfg.agy?.maxPromptChars) || defaultBudget));
    const snapshotLimit = isAgyBackend || isActiveExternalBackend() ? limit - 2400 : Infinity;
    const triggerSeq = st.pendingWakeTriggerSeq || base.wakeReasonSeq?.(reason) || 0;
    const inputs = startWakeInputs(key, reason, st, snapshotLimit, triggerSeq);
    if (inputs) preparedByTimer.set(ticket, { key, reason, inputs, startedAt: Date.now() });
  }

  function takeWakeInputs(key: string, opts: Options, st: Conversation, snapshotLimit: number) {
    const triggerSeq = wakeInputTrigger(opts, base.wakeReasonSeq);
    const slot = opts.prepTicket && preparedByTimer.get(opts.prepTicket);
    if (slot && opts.prepTicket) preparedByTimer.delete(opts.prepTicket);
    if (
      slot &&
      slot.key === key &&
      slot.reason === opts.wakeReason &&
      Date.now() - slot.startedAt < 2000 &&
      slot.inputs.triggerSeq === triggerSeq &&
      slot.inputs.st === st &&
      slot.inputs.seq === st.lastUnreadSeq &&
      slot.inputs.token === st.agentToken &&
      slot.inputs.query === extractContextQueryV2(st)
    )
      return slot.inputs;
    return startWakeInputs(key, opts.wakeReason!, st, snapshotLimit, triggerSeq);
  }

  function startWakeInputs(
    key: string,
    reason: string,
    st: Conversation,
    snapshotLimit: number,
    triggerSeq: number,
  ): Inputs | null {
    const recall =
      !ownerContext?.isTargetKey?.(key) &&
      cfg.semanticAux?.enabled &&
      cfg.semanticAux?.embeddingEnabled &&
      cfg.socialV2?.memoryV2?.enabled !== false &&
      typeof sqliteMemory?.recallAsync === 'function';
    const hasMedia = st.unread?.some((m) => m?.hasMedia || m?.media?.length);
    if (!recall && !hasMedia) return null;
    const query = extractContextQueryV2(st);
    const plan = inputPlan(key, st, query, reason, st.unread, triggerSeq);
    const wantImage = hasMedia && !plan.deferVision;
    if (!recall && !wantImage) return null;
    const facts = recall ? recallWakeFacts(key, st, plan, triggerSeq) : null;
    const snapshot = wantImage
      ? buildWakeSnapshotV2(key, {
          snapshotLimit,
          wakeReason: reason,
          ...(triggerSeq > 0 ? { triggerSeq } : {}),
        })
      : null;
    const images =
      snapshot && typeof preCacheWakeSnapshotImages === 'function'
        ? cacheWakeImages(key, snapshot, plan, triggerSeq)
        : null;
    return {
      st,
      triggerSeq,
      access: plan.access,
      token: st.agentToken,
      seq: st.lastUnreadSeq,
      query,
      facts,
      images,
      messages: snapshot?.messages,
    };
  }

  return { prewarmWakeTransport, prewarmWakeInputs, takeWakeInputs };
}

export function createWakeInputs(base: WakeInputServices) {
  const plan = createInputPlan(base);
  const tasks = createInputTasks({ ...base, ...plan });
  return { ...plan, ...tasks, ...createPrewarmer({ ...base, ...plan, ...tasks }) };
}
interface DeliveryTransport {
  checkOwnerChat(key: string): boolean;
  reportTurnFailure(key: string, kind: string, error?: unknown, notify?: boolean): Promise<boolean>;
  errorDetail(error: unknown): unknown;
  shouldAuditKey(key: string): boolean;
  lastSendSucceeded(key: string): boolean;
}

export type DeliveryServices = BackendBase & DeliveryTransport & ReturnType<typeof createWakeInputs>;
