import io from 'node:fs/promises';
import path, { dirname } from 'node:path';
import { fallbackChannel } from '../runtime-error-telemetry.js';

const maxEntries = 4096;
const maxBytes = 4 * 1024 * 1024;
const batchSize = 128;

type Entry = { text: string; bytes: number };

// Pending includes the in-flight batch. Admission is synchronous so producers
// cannot accumulate unbounded promises while a disk is stalled.
class CappedFile {
  private pending: Entry[] = [];
  private bytes = 0;
  private lines = -1;
  private running: Promise<void> | undefined;
  private peakEntries = 0;
  private peakBytes = 0;
  private dropped = 0;
  private failed = false;

  constructor(private readonly file: string, private readonly maxLines: number) {}

  enqueue = (text: string): boolean => {
    const bytes = Buffer.byteLength(text);
    if (this.pending.length >= maxEntries || this.bytes + bytes > maxBytes) {
      this.dropped++;
      this.failed = true;
      fallbackChannel.publish('bridge.logs:write:queueFull');
      return false;
    }
    this.pending.push({ text, bytes });
    this.bytes += bytes;
    this.peakEntries = Math.max(this.peakEntries, this.pending.length);
    this.peakBytes = Math.max(this.peakBytes, this.bytes);
    this.start();
    return true;
  };

  private start() {
    if (this.running) return;
    this.running = Promise.resolve().then(() => this.drain()).finally(() => {
      this.running = undefined;
      if (this.pending.length) this.start();
    });
  }

  private async initialize() {
    await io.mkdir(dirname(this.file), { recursive: true });
    try {
      this.lines = (await io.readFile(this.file, 'utf8')).split('\n').filter(Boolean).length;
    } catch (cause) {
      if ((cause as NodeJS.ErrnoException).code !== 'ENOENT') throw cause;
      this.lines = 0;
    }
  }

  private async rotate() {
    // Never truncate a file if .1 cannot be replaced. Retry the rename before
    // accepting more records on disk, without replaying the written batch.
    await io.rename(this.file, this.file + '.1');
    this.lines = 0;
  }

  private async drain() {
    while (this.pending.length) {
      let count = Math.min(batchSize, this.pending.length);
      let stage = 'initialize';
      let written = false;
      try {
        if (this.lines < 0) await this.initialize();
        stage = 'rotate';
        if (this.lines > this.maxLines) await this.rotate();
        count = Math.min(count, this.maxLines + 1 - this.lines);
        const batch = this.pending.slice(0, count);
        stage = 'append';
        await io.appendFile(this.file, batch.map(entry => entry.text).join(''), 'utf8');
        written = true;
        stage = 'rotate';
        if (this.lines + count > this.maxLines) await this.rotate();
        else this.lines += count;
      } catch (cause) {
        this.failed = true;
        if (!written) this.dropped += count;
        this.lines = -1;
        fallbackChannel.publish('bridge.logs:write:' + stage, cause);
      } finally {
        for (const entry of this.pending.splice(0, count)) this.bytes -= entry.bytes;
      }
    }
  }

  stats() {
    return { pending: this.pending.length, bytes: this.bytes, peakEntries: this.peakEntries,
      peakBytes: this.peakBytes, dropped: this.dropped };
  }

  // Only the legacy synchronous reader needs read-your-writes before flush.
  // The OS can expose an appended batch before its promise settles.
  visibleTail(raw: string, n: number) {
    const rows = raw.split('\n').filter(Boolean);
    if (this.pending.length) {
      if (this.lines >= 0) rows.length = Math.min(rows.length, this.lines);
      for (const entry of this.pending) {
        rows.push(entry.text.trimEnd());
        if (rows.length > this.maxLines) rows.length = 0;
      }
    }
    return rows.slice(-n).join('\n');
  }

  get active() { return this.running }
  checkpoint() {
    const ok = !this.failed;
    this.failed = false;
    return ok;
  }
}

export function createLogQueues() {
  const files = new Map<string, CappedFile>();
  function open(file: string, maxLines: number) {
    const key = path.resolve(file);
    let writer = files.get(key);
    if (!writer) {
      if (!Number.isSafeInteger(maxLines) || maxLines < 1) throw new RangeError('Invalid log limit');
      writer = new CappedFile(key, maxLines);
      files.set(key, writer);
    }
    return writer;
  }
  async function flushLogs(timeoutMs = 1200) {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<false>(resolve => {
      timer = setTimeout(() => resolve(false), timeoutMs);
    });
    try {
      while (true) {
        const active = Array.from(files.values(), file => file.active).filter(Boolean);
        if (!active.length) return Array.from(files.values(), file => file.checkpoint()).every(Boolean);
        if (await Promise.race([Promise.all(active), timeout]) === false) {
          fallbackChannel.publish('bridge.logs:cleanup:flushTimeout');
          return false;
        }
      }
    } finally {
      clearTimeout(timer);
    }
  }
  return { open, flushLogs, logQueueStats: () => Array.from(files.values(), file => file.stats()) };
}
