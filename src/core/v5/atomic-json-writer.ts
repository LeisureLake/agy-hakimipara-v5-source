import { fallbackChannel } from '../runtime-error-telemetry.js';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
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

async function publish(file: string, text: string, current: () => boolean, stage: { renaming?: string }) {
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
      try {
        stage.renaming = tmp;
        await fs.promises.rename(tmp, file);
        cleanup = false;
        return;
      } catch (error) {
        const code = (error as NodeJS.ErrnoException)?.code;
        if (attempt >= 2 || !['EACCES', 'EBUSY', 'EPERM'].includes(code ?? '')) throw error;
        await new Promise(resolve => setTimeout(resolve, 25 * (attempt + 1)));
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
        if (owner === epoch) await publish(file, text, () => owner === epoch, stage);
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
