type Entry = { rawLen: number; updatedAt: number };
type Cache = Map<string, Entry>;
type Store = { dir: string; file: string; live: Cache; saved: Cache; timer?: NodeJS.Timeout | null };
import { fallbackChannel } from '../runtime-error-telemetry.js';
import fs from 'node:fs';
import path from 'node:path';

export const TRAJECTORY_BASELINE_TTL_MS = 6 * 60 * 60_000;
const stores = new Map<string, Store>();
const fresh = (entry: Entry | undefined, now: number): entry is Entry =>
  !!entry &&
  entry.rawLen > 0 &&
  Number.isFinite(entry.rawLen) &&
  now - entry.updatedAt < TRAJECTORY_BASELINE_TTL_MS;

function put(map: Cache, key: string, entry: Entry) {
  map.delete(key);
  map.set(key, entry);
  if (map.size > 128) map.delete(map.keys().next().value!);
}

function hydrate(store: Store) {
  if (!store.dir) return;
  try {
    const { items }: { items?: Record<string, Entry> } = JSON.parse(fs.readFileSync(store.file, 'utf8'));
    const now = Date.now();
    for (const [cid, row] of Object.entries(items || {})) {
      const entry = { rawLen: Number(row?.rawLen), updatedAt: Number(row?.updatedAt) };
      if (
        cid &&
        fresh(entry, now) &&
        !((store.saved.get(cid)?.updatedAt ?? -Infinity) >= entry.updatedAt)
      ) {
        put(store.saved, cid, entry);
      }
    }
  } catch (cause) {
    fallbackChannel.publish('client-ls.trajectory-baselines:lookup:hydrate.parse', cause);
  }
}

function flush(store: Store) {
  if (!store.timer) return;
  clearTimeout(store.timer);
  store.timer = null;
  const tmp = store.file + '.' + process.pid + '.tmp';
  try {
    fs.mkdirSync(store.dir, { recursive: true });
    const now = Date.now();
    const items = Object.fromEntries([...store.saved].filter(([, entry]) => fresh(entry, now)));
    fs.writeFileSync(tmp, JSON.stringify({ items }), 'utf8');
    fs.renameSync(tmp, store.file);
  } catch {
    try {
      fs.unlinkSync(tmp);
    } catch (cause) {
      fallbackChannel.publish('client-ls.trajectory-baselines:cleanup:flush.unlinkSync', cause);
    }
  }
}

function schedule(store: Store) {
  if (!store.dir || store.timer) return;
  store.timer = setTimeout(() => flush(store), 250);
  store.timer.unref?.();
}

function storeFor(stateDir: string) {
  const dir = stateDir ? path.resolve(stateDir) : '';
  let store = stores.get(dir);
  if (store) stores.delete(dir);
  else {
    store = {
      dir,
      file: path.join(dir, 'client-ls-traj-baselines.json'),
      live: new Map(),
      saved: new Map(),
    };
    hydrate(store);
  }
  stores.set(dir, store);
  if (stores.size > 8) {
    const oldest = [...stores.values()].find((item) => item.dir !== boundDir && item !== store);
    if (!oldest) return store;
    flush(oldest);
    stores.delete(oldest.dir);
  }
  return store;
}

// Compatibility for callers that bind a default directory. Concurrent turns
// always supply their own directory, including the memory-only empty string.
let boundDir = '';
export let TRAJECTORY_BASELINE_CACHE = storeFor('').live;
export let PERSISTED_CONV_BASELINE_CACHE = storeFor('').saved;
export function bindTrajectoryBaselineStateDir(dir: string) {
  boundDir = dir ? path.resolve(dir) : '';
  const store = storeFor(boundDir);
  TRAJECTORY_BASELINE_CACHE = store.live;
  PERSISTED_CONV_BASELINE_CACHE = store.saved;
}
export function hydrateTrajectoryBaselinesFromDisk(dir: string) {
  if (dir) hydrate(storeFor(dir));
}

export function lookupCachedTrajectoryBaseline(
  address: string,
  convId: string,
  now = Date.now(),
  dir = boundDir,
) {
  if (!convId) return 0;
  const store = storeFor(dir);
  const hit = store.live.get(address + '::' + convId);
  if (fresh(hit, now)) return hit.rawLen;
  const saved = store.saved.get(String(convId));
  return fresh(saved, now) ? saved.rawLen : 0;
}

export function rememberTrajectoryBaseline(
  address: string,
  convId: string,
  rawLen: number,
  dir = boundDir,
) {
  if (!address || !convId || !(rawLen > 0)) return;
  const store = storeFor(dir);
  const entry = { rawLen, updatedAt: Date.now() };
  put(store.live, address + '::' + convId, entry);
  put(store.saved, String(convId), entry);
  schedule(store);
}

export function forgetTrajectoryBaseline(_address: string, convId: string, dir = boundDir) {
  if (!convId) return;
  const store = storeFor(dir);
  for (const key of store.live.keys()) {
    if (key.endsWith('::' + convId)) store.live.delete(key);
  }
  if (store.saved.delete(String(convId))) schedule(store);
}
