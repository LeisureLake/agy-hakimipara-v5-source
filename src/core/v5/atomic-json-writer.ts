import type { ConfigFiles } from '../contracts/http.js';
import { fallbackChannel } from '../runtime-error-telemetry.js';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
const pending = new Map<string, Promise<unknown>>();
export async function inOrder<T>(file: string, task: () => Promise<T>) {
  file = path.resolve(file);
  if (process.platform === 'win32') file = file.toLowerCase();
  const prior = pending.get(file);
  const current = prior ? prior.then(task, task) : task();
  pending.set(file, current);
  try {
    return await current;
  } finally {
    if (pending.get(file) === current) pending.delete(file);
  }
}

// The bridge supplies an async companion. Older embedders may provide only the sync writer.
export function writeJsonAsync<T>(writer: ((file: string, data: T) => void) & {
  async?: (file: string, data: T) => Promise<void>;
}, file: string, data: T) {
  return (writer.async ?? writer)(file, data);
}

type Log = (msg: string) => void;
type Builder = object | (() => object);
interface WriterOptions {
  debounceMs?: number;
  syncWriteFn?: ((file: string, data: object) => void) | null;
  serializeOffThread?: ((data: object) => string | Promise<string>) | null;
  log?: Log;
}
function errorDetail(err: unknown) {
  return err && typeof err === 'object' && 'message' in err ? (err.message ?? err) : err;
}

function temporaryPath(file: string) {
  return file + '.' + process.pid + '.' + crypto.randomBytes(8).toString('hex') + '.tmp';
}

export function writeSync(file: string, data: object, trailingNewline = true) {
  const text = JSON.stringify(data, null, 2) + (trailingNewline ? '\n' : '');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = temporaryPath(file);
  let written = false;
  try {
    fs.writeFileSync(tmp, text, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
    written = true;
    fs.renameSync(tmp, file);
  } catch (error) {
    if (written || (error as NodeJS.ErrnoException).code !== 'EEXIST') {
      try {
        fs.rmSync(tmp, { force: true });
      } catch (cause) {
        fallbackChannel.publish('v2-hybrid-speedup:cleanup:flushSync.unlinkSync', cause);
      }
    }
    throw error;
  }
}

const transient = (error: unknown) => ['EACCES', 'EBUSY', 'EPERM'].includes((error as NodeJS.ErrnoException)?.code ?? '');
const delayRetry = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

async function writeInPlace(file: string, text: string, beforeCommit?: () => Promise<void>) {
  for (let attempt = 1; ; attempt++) {
    if (beforeCommit) await beforeCommit();
    try {
      await fs.promises.writeFile(file, text, { encoding: 'utf8', mode: 0o600 });
      return;
    } catch (error) {
      if (attempt >= 3 || !transient(error)) throw error;
      await delayRetry(35 * attempt);
    }
  }
}

export async function publishAtomicText(
  file: string, text: string, current: () => boolean = () => true,
  stage: { renaming?: string } = {}, bridge?: { allowInPlace: boolean; beforeCommit?: () => Promise<void> },
) {
  await fs.promises.mkdir(path.dirname(file), { recursive: true });
  const tmp = temporaryPath(file);
  let cleanup = true;
  try {
    try {
      await fs.promises.writeFile(tmp, text, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') cleanup = false;
      throw error;
    }
    for (let attempt = 0; current(); attempt++) {
      if (bridge?.beforeCommit) await bridge.beforeCommit();
      try {
        stage.renaming = tmp;
        await fs.promises.rename(tmp, file);
        cleanup = false;
        return;
      } catch (error) {
        if (!transient(error)) throw error;
        if (attempt >= (bridge ? 3 : 2)) {
          if (!bridge?.allowInPlace || !current()) throw error;
          await writeInPlace(file, text, bridge.beforeCommit);
          return;
        }
        await delayRetry((bridge ? 40 : 25) * (attempt + 1));
      }
    }
  } finally {
    delete stage.renaming;
    if (cleanup) {
      try {
        await fs.promises.rm(tmp, { force: true });
      } catch (cause) {
        fallbackChannel.publish('v2-hybrid-speedup:cleanup:atomicWriteAsync.unlink', cause);
      }
    }
  }
}

function build(builder: Builder): object {
  return typeof builder === 'function' ? builder() : builder;
}

export function createAsyncAtomicJsonWriter(
  filePath: string,
  { debounceMs = 350, syncWriteFn = null, serializeOffThread = null, log = () => {} }: WriterOptions = {},
) {
  const file = path.resolve(String(filePath || ''));
  const delay = Math.max(20, Number(debounceMs) || 350);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let latest: Builder | undefined;
  let inFlight: Promise<void> | undefined;
  let epoch = 0;
  let dirty = false;
  let retries = 0;
  const stage: { renaming?: string } = {};

  function clearTimer() {
    clearTimeout(timer);
    timer = undefined;
  }

  function arm(ms: number) {
    timer ??= setTimeout(() => {
      timer = undefined;
      if (dirty) void pump();
    }, ms);
    timer.unref?.();
  }

  function retry() {
    dirty = true;
    // Permanent failures stay visible to isPending and explicit flushes without spinning.
    if (retries < 3) arm(Math.max(100, delay) * 2 ** retries++);
  }

  async function drain() {
    while (dirty && latest) {
      clearTimer();
      const owner = epoch;
      dirty = false;
      try {
        const data = build(latest);
        const text = serializeOffThread ? await serializeOffThread(data) : JSON.stringify(data, null, 2) + '\n';
        if (owner === epoch) await publishAtomicText(file, text, () => owner === epoch, stage);
        if (owner === epoch) retries = 0;
      } catch (err) {
        if (owner !== epoch) continue;
        retry();
        log('[async-writer] 异步写入失败 (' + path.basename(file) + '): ' + errorDetail(err));
        break;
      }
    }
  }

  function pump() {
    inFlight ??= Promise.resolve().then(drain).finally(() => {
      inFlight = undefined;
      if (dirty && !timer && retries === 0) arm(delay);
    });
    return inFlight;
  }

  function schedule(builder: Builder) {
    if (builder !== undefined) latest = builder;
    if (!latest) return;
    if (retries) clearTimer();
    retries = 0;
    dirty = true;
    epoch++;
    arm(delay);
  }

  function flushSync(overrideBuilder?: Builder) {
    clearTimer();
    if (overrideBuilder !== undefined) latest = overrideBuilder;
    if (!latest) return false;
    dirty = false;
    const owner = ++epoch;
    try {
      const data = build(latest);
      if (owner !== epoch) return false;
      // Revoke any queued rename before publishing. If it already ran the temp
      // no longer exists and the synchronous commit still wins.
      if (stage.renaming) fs.rmSync(stage.renaming, { force: true });
      (syncWriteFn ?? writeSync)(file, data);
      retries = 0;
      return true;
    } catch (err) {
      if (owner === epoch) retry();
      log('[async-writer] 同步兜底落盘失败 (' + path.basename(file) + '): ' + errorDetail(err));
      return false;
    }
  }

  async function flushAsync() {
    clearTimer();
    if (dirty || inFlight) await pump();
  }

  return { schedule, flushSync, flushAsync, isPending: () => Boolean(dirty || timer || inFlight) };
}

type JsonFields = Record<string, unknown>;
type ConfigStore = Partial<ConfigFiles<JsonFields>> & { getCfg?(): JsonFields };

function configSection(value: unknown): JsonFields {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as JsonFields : {};
}

function readConfigForUpdate(read: (file: string) => JsonFields, file: string): JsonFields {
  try {
    const current = read(file);
    if (!current || typeof current !== 'object' || Array.isArray(current)) throw new Error('配置必须为对象');
    return current;
  } catch (error) {
    // The bridge wraps filesystem failures. Only the requested file being
    // absent permits a first write, never a parser failure or permission error.
    const cause = (error instanceof Error ? error.cause ?? error : error) as NodeJS.ErrnoException;
    if (cause?.code === 'ENOENT' && cause.path === file) return {};
    throw error;
  }
}

// The injected read and atomic publish are synchronous. Re-read both views
// after the request body arrives, with no yield between the read and commit.
// Never pass unknown disk-only fields through to public response objects.
export function updateConfigSection<T extends object>(
  store: ConfigStore,
  section: string,
  normalize: (base: JsonFields) => T,
  apply: (base: JsonFields) => T,
) {
  const live = store.getCfg?.() ?? store.cfg ?? {};
  const current = configSection(live[section]);
  const previous = normalize(current);
  const file = store.ROOT && path.join(store.ROOT, 'config.json');
  const write = store.atomicWriteJson?.bind(store);
  const disk = file && store.readConfigObject && write
    ? readConfigForUpdate(store.readConfigObject.bind(store), file) : undefined;
  const persisted = configSection(disk?.[section]);
  const next = apply({ ...current, ...persisted });
  if (disk && file && write) write(file, { ...disk, [section]: { ...persisted, ...next } });
  live[section] = { ...current, ...next };
  return { previous, next };
}
