// Keep the Set API used by bridge cleanup. Re-adding a key starts a new lease.
export class PendingWakes extends Set<string> {
  constructor(initial?: Iterable<string>) {
    super();
    if (initial) for (const key of initial) this.add(key);
  }

  readonly #owners = new Map<string, symbol>();

  override add(key: string) {
    this.#owners.set(key, Symbol());
    return super.add(key);
  }

  override delete(key: string) {
    this.#owners.delete(key);
    return super.delete(key);
  }

  override clear() {
    this.#owners.clear();
    super.clear();
  }

  owner(key: string) {
    return this.#owners.get(key);
  }
}

export function captureWake(keys: unknown, key: string, allowReleased = false) {
  const owner = keys instanceof PendingWakes ? keys.owner(key) : undefined;
  return () => !(keys instanceof PendingWakes) || (allowReleased && !keys.has(key)) || owner === keys.owner(key);
}

type Clearable = { delete(key: string): unknown };
type Inbox = { add(key: string): unknown };

// Cleanup after a delayed completion is scoped to the original registration.
export function registerWake(keys: Inbox, key: string, arm: (key: string) => void) {
  keys.add(key);
  const owner = keys instanceof PendingWakes ? keys.owner(key) : undefined;
  arm(key);
  return () => !(keys instanceof PendingWakes) || owner === keys.owner(key);
}

export function releaseWake(keys: Clearable, key: string, disarm: (key: string) => void, owns?: () => boolean) {
  if (owns && !owns()) return false;
  keys.delete(key);
  disarm(key);
  return true;
}
