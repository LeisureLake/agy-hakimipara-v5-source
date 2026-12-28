type Event = {
  message_id?: unknown;
  msg_id?: unknown;
  group_id?: unknown;
  groupId?: unknown;
  user_id?: unknown;
  _channel?: string;
  notice_type?: string;
};
type Ports = {
  convKey(kind: 'group' | 'private', id: string, platform: 'qq' | 'wechat'): string;
  extensionManager?: { interruptReplyDelivery?(key: string): void };
  loadMonitor: {
    change(name: 'intake', delta: number): void;
    sample(name: 'intakeQueueMs', ms: number): void;
  };
};
export interface Ticket {
  id?: string;
  previous?: Promise<void> | null;
  lane?: Lane;
  release?: () => void;
  recalled?: boolean;
  dispatching?: boolean;
  waiting?: boolean;
  textWaiting?: boolean;
  pressure?: AbortController | null;
  quotes?: Set<string>;
  resolvedQuotes?: Set<string>;
  staleQuote?: boolean;
}

// Only the head may advance. Removing a middle entry never opens the next gate.
class Lane {
  readonly pending = new Set<Ticket>();
  private readonly gates = new Map<Ticket, () => void>();
  waiting = 0;
  get head() {
    return this.pending.values().next().value;
  }
  add(ticket: Ticket) {
    if (this.pending.has(ticket)) throw Error('Ticket already reserved');
    ticket.previous = this.pending.size
      ? new Promise<void>((open) => this.gates.set(ticket, open))
      : null;
    ticket.lane = this;
    this.pending.add(ticket);
  }
  private open(ticket: Ticket) {
    this.gates.get(ticket)?.();
    this.gates.delete(ticket);
  }
  private signalPressure() {
    const head = this.head;
    if (head && !head.dispatching && this.waiting > Number(!!head.waiting)) {
      head.textWaiting = true;
      head.pressure?.abort();
    }
  }
  wait(ticket: Ticket) {
    if (ticket.waiting || ticket === this.head || !this.pending.has(ticket) || this.head?.dispatching)
      return;
    this.waiting++;
    ticket.waiting = true;
    this.signalPressure();
  }
  remove(ticket: Ticket) {
    const first = this.head === ticket;
    if (!this.pending.delete(ticket)) return false;
    if (ticket.waiting) this.waiting--;
    this.open(ticket);
    if (first && this.head) this.open(this.head);
    this.signalPressure();
    return true;
  }
}
export function createMessageIntake({ convKey, extensionManager, loadMonitor }: Ports) {
  const lanes = new Map<string, Lane>();
  function reserve(ticket: Ticket, key: string, event: Event) {
    const lane = lanes.get(key) ?? new Lane();
    lanes.set(key, lane);
    ticket.id = String(event.message_id ?? event.msg_id ?? '');
    lane.add(ticket);
    loadMonitor.change('intake', 1);
    ticket.release = () => {
      if (!lane.remove(ticket)) return;
      if (!lane.pending.size) lanes.delete(key);
      loadMonitor.change('intake', -1);
    };
  }
  function recallIncoming(event: Event) {
    const group = event.group_id ?? event.groupId;
    const key = convKey(
      group == null ? 'private' : 'group',
      String(group ?? event.user_id),
      event._channel === 'wechat' ? 'wechat' : 'qq',
    );
    if (event.notice_type === 'friend_recall') extensionManager?.interruptReplyDelivery?.(key);
    const id = String(event.message_id ?? event.msg_id ?? '');
    if (!id) return;
    for (const ticket of lanes.get(key)?.pending ?? []) {
      if (!ticket.dispatching && ticket.quotes?.delete(id) && ticket.resolvedQuotes?.has(id))
        ticket.staleQuote = true;
      if (ticket.id !== id) continue;
      ticket.recalled = true;
      if (!ticket.dispatching) ticket.release?.();
    }
  }
  async function waitForTurn(ticket: Ticket, hasText: unknown) {
    if (!ticket.recalled && hasText) ticket.lane?.wait(ticket);
    const start = performance.now();
    await ticket.previous;
    loadMonitor.sample('intakeQueueMs', performance.now() - start);
  }
  return { reserve, recallIncoming, waitForTurn, isClear: (key: string) => !lanes.has(key) };
}
type Row = { isSelf?: boolean; recalled?: boolean; messageId?: unknown; userId?: unknown };
const controllers = new WeakMap<Row, AbortController>();
export function watchWakeMessages(rows: readonly Row[]) {
  const signals: AbortSignal[] = [];
  for (const row of rows) {
    if (!row || row.isSelf || row.recalled || row.messageId == null) continue;
    const control = controllers.get(row) ?? new AbortController();
    controllers.set(row, control);
    signals.push(control.signal);
  }
  return signals.length ? AbortSignal.any(signals) : null;
}
export function cancelRecalledMessage(row: Row) {
  controllers.get(row)?.abort();
}
const correction =
  /^(?:不对|等等|等一下|慢着|先别回|别回|撤回|当我没说|算了不用了|我说错了|刚才(?:那个|那句|说的)(?:不算|发错了|搞错了|说错了|作废))/;
export function isExplicitCorrectionCancelText(raw: unknown = '') {
  const s = String(raw ?? '').trim();
  return s.length <= 48 && correction.test(s);
}
export function cancelPendingRowsByCorrection(
  rows: readonly Row[] = [],
  senderId: unknown = '',
  incomingText: unknown = '',
) {
  const uid = String(senderId ?? '').trim();
  if (!uid || !Array.isArray(rows) || !isExplicitCorrectionCancelText(incomingText)) return 0;
  let count = 0;
  for (const row of rows) {
    if (!row || row.isSelf || row.recalled || String(row.userId ?? '').trim() !== uid) continue;
    if (controllers.has(row)) {
      cancelRecalledMessage(row);
      count++;
    }
  }
  return count;
}
