// Keep the Set API used by bridge cleanup. Re-adding a key starts a new lease.
export class PendingWakes extends Set<string> {
  constructor(initial?: Iterable<string>) {
    super();
    if (initial) for (const key of initial) this.add(key);
  }

  readonly #owners = new Map<string, symbol>();

  // Only in-flight deliveries need to distinguish a synchronous skip from a
  // replacement that has already finished. No history of completed keys is kept.
  readonly #settling = new Map<string, symbol>();

  trackSettlement(key: string) {
    const owner = this.owner(key);
    if (owner) this.#settling.set(key, owner);
    const current = () => !!owner && this.#settling.get(key) === owner;
    return Object.assign(current, {
      dispose: () => {
        if (current()) this.#settling.delete(key);
      },
    });
  }

  override add(key: string) {
    this.#settling.delete(key);
    this.#owners.set(key, Symbol());
    return super.add(key);
  }

  override delete(key: string) {
    this.#owners.delete(key);
    return super.delete(key);
  }

  override clear() {
    this.#settling.clear();
    this.#owners.clear();
    super.clear();
  }

  owner(key: string) {
    return this.#owners.get(key);
  }
}

export function captureWake(keys: unknown, key: string, allowReleased = false) {
  if (keys instanceof PendingWakes && allowReleased) return keys.trackSettlement(key);
  const owner = keys instanceof PendingWakes ? keys.owner(key) : undefined;
  return Object.assign(() => !(keys instanceof PendingWakes) || owner === keys.owner(key), {
    dispose: () => undefined,
  });
}

type Clearable = { delete(key: string): unknown };
type Inbox = { add(key: string): unknown };

// Cleanup after a delayed completion is scoped to the original registration.
export function registerWake(keys: Inbox, key: string, arm: (key: string) => void) {
  keys.add(key);
  const owns = captureWake(keys, key);
  arm(key);
  return owns;
}

export function releaseWake(keys: Clearable, key: string, disarm: (key: string) => void, owns?: () => boolean) {
  if (owns && !owns()) return false;
  keys.delete(key);
  disarm(key);
  return true;
}
