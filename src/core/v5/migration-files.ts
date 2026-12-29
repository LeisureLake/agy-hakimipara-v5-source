import { maxRoleFileBytes as limit, roleFileStem } from '../role-card.js';
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { setTimeout as pause } from 'node:timers/promises';

export interface PendingFile {
  target: string;
  text: string;
}
interface Entry {
  name: string;
  existed: boolean;
}
export const maxBundleBytes = 32 * 1024 * 1024;
export const maxOfflineBundleBytes = 128 * 1024 * 1024;
const journalName = '.hakimi-import-pending';

// The synchronous API must finish cleanup before returning. Console callers
// can wait outside the lock for both contention and private-directory cleanup.
export type MigrationRequest = { cleanup: Set<string> };
class WriterBusy extends Error {}

export async function runMigrationRequest<T>(operation: (request: MigrationRequest) => T): Promise<T> {
  const deadline = performance.now() + 5000;
  const request: MigrationRequest = { cleanup: new Set() };
  let backoff = 10;
  try {
    for (;;) {
      try {
        return operation(request);
      } catch (error) {
        // Only a failed BEGIN is retried. Never replay a failed publish or a
        // recovery step that has already retired a journal.
        if (!(error instanceof WriterBusy) || request.cleanup.size) throw error;
        const remaining = deadline - performance.now();
        if (remaining <= 0) throw error;
        await pause(Math.min(remaining, backoff));
        backoff = Math.min(100, backoff * 2);
      }
    }
  } finally {
    for (const dir of request.cleanup) {
      try {
        await fs.promises.rm(dir, { recursive: true, force: true, maxRetries: 2, retryDelay: 30 });
      } catch (err) {
        console.warn('迁移已结束，临时目录待清理', path.basename(dir), (err as NodeJS.ErrnoException).code);
      }
    }
  }
}

export function validateRole(name: string, value: unknown): asserts value is string {
  if (!name.toLowerCase().endsWith('.md') || !roleFileStem(name.slice(0, -3)))
    throw Error('角色卡文件名不可用：' + JSON.stringify(name));
  if (typeof value !== 'string' || Buffer.byteLength(value) > limit)
    throw Error('角色卡必须是 UTF-8 文本且不超过 8 MiB：' + name);
}

function assertDirectory(dir: string) {
  const st = fs.lstatSync(dir, { throwIfNoEntry: false });
  if (st && !st.isDirectory()) throw Error('迁移路径必须是普通目录：' + dir);
  return st;
}

export function exportRoles(root: string) {
  const result: Record<string, string> = {};
  const names = new Set<string>();
  let size = 0;
  const dir = path.join(root, 'roles');
  if (!assertDirectory(dir)) return result;
  for (const name of fs.readdirSync(dir)) {
    if (!/\.md$/iu.test(name)) continue;
    const normalized = name.normalize('NFC').toLowerCase();
    if (names.has(normalized)) throw Error('角色卡文件名冲突：' + name);
    names.add(normalized);
    const file = path.join(dir, name);
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.size > limit) throw Error('角色卡不可导出：' + name);
    size += stat.size;
    if (size > maxOfflineBundleBytes) throw Error('角色卡合计超过 128 MiB，请另行备份角色目录');
    const text = new TextDecoder('utf-8', {
      fatal: true,
      ignoreBOM: true,
    }).decode(fs.readFileSync(file));
    validateRole(name, text);
    result[name] = text;
  }
  return result;
}

function filePath(root: string, name: string, config: string) {
  if (name === 'config') return path.resolve(config);
  if (name === 'slang') return path.join(root, 'slang.json');
  validateRole(name, '');
  const dir = path.join(root, 'roles');
  assertDirectory(dir);
  return path.join(dir, name);
}

function resolveTargets(root: string, config: string, names: string[], journal?: string) {
  const seen = new Set<string>();
  return names.map(name => {
    const target = filePath(root, name, config);
    const id = target.normalize('NFC').toLowerCase();
    if (seen.has(id)) throw Error(journal ? '迁移记录包含重复目标，请保留备份：' + journal : '迁移文件重名：' + name);
    seen.add(id);
    const old = fs.lstatSync(target, { throwIfNoEntry: false });
    if (old && !old.isFile()) throw Error('迁移目标不是普通文件：' + name);
    return { target, old };
  });
}

function write(file: string, content: string | Buffer, opened?: () => void) {
  const fd = fs.openSync(file, 'wx', 0o600);
  try {
    opened?.();
    fs.writeFileSync(fd, content);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
}

// A rename is atomic only within one volume. Keep the journal untouched until the
// destination sibling is flushed, and retain .old until every target has settled.
export function replaceLocal(target: string, bytes: string | Buffer, beforeSwap?: () => void) {
  const tmp = path.join(path.dirname(target), '.hakimi-swap-' + randomUUID() + '.tmp');
  let created = false;
  try {
    write(tmp, bytes, () => { created = true; });
    beforeSwap?.();
    fs.renameSync(tmp, target);
  } catch (err) {
    if (created) fs.rmSync(tmp, { force: true });
    throw err;
  }
}

function installStaged(staged: string, target: string) {
  try {
    fs.renameSync(staged, target);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EXDEV') throw error;
    // Removing the .new name marks this target as eligible for rollback, even
    // after a crash between the two renames. Neither rename crosses volumes.
    replaceLocal(target, fs.readFileSync(staged), () => fs.renameSync(staged, staged + '.applying'));
  }
}

function removeJournal(journal: string, request?: MigrationRequest) {
  // A completed transaction must never be rolled back because cleanup was interrupted.
  const retired = journal + '.done-' + randomUUID();
  fs.renameSync(journal, retired);
  if (request) {
    request.cleanup.add(retired);
    return;
  }
  try {
    fs.rmSync(retired, { recursive: true, force: true });
  } catch (err) {
    console.warn('迁移已完成，旧备份目录待清理', retired, err);
  }
}

function rollback(root: string, config: string, journal: string, entries: Entry[], request?: MigrationRequest) {
  // Keep the backup until every restoration succeeds, including after a second interruption.
  for (let i = entries.length - 1; i >= 0; i--) {
    if (fs.existsSync(path.join(journal, i + '.new'))) continue;
    const entry = entries[i]!;
    const target = filePath(root, entry.name, config);
    if (!entry.existed) {
      fs.rmSync(target, { force: true });
      continue;
    }
    const backup = path.join(journal, i + '.old');
    if (!fs.lstatSync(backup).isFile()) throw Error('迁移备份异常，请保留目录：' + journal);
    replaceLocal(target, fs.readFileSync(backup));
  }
  removeJournal(journal, request);
}

// Separate processes can reach recovery before the bridge owns its main lock.
// SQLite releases the writer lock even after an abrupt process exit. Keep the
// lock file in place so competing open handles always address the same inode.
function withMigrationLock<T>(root: string, operation: () => T, request?: MigrationRequest) {
  const file = path.join(root, '.hakimi-import.lock');
  const entry = fs.lstatSync(file, { throwIfNoEntry: false });
  if (entry && (!entry.isFile() || entry.nlink !== 1)) throw Error('迁移锁文件异常');
  const db = new DatabaseSync(file);
  try {
    try {
      db.exec(request ? 'PRAGMA busy_timeout=0; BEGIN IMMEDIATE' : 'PRAGMA busy_timeout=5000; BEGIN IMMEDIATE');
    } catch (error) {
      if (request && (error as { errcode?: number }).errcode === 5)
        throw new WriterBusy('数据目录正在迁移，请稍后重试', { cause: error });
      throw error;
    }
    return operation();
  } finally {
    db.close();
  }
}

export function recoverMigration(root: string, config?: string, request?: MigrationRequest) {
  if (!root || !fs.lstatSync(path.join(root, journalName), { throwIfNoEntry: false })) return;
  withMigrationLock(root, () => recoverPending(root, config, request), request);
}

// A journal may identify a renamed JSON configuration in the same data
// directory. Any external target must be explicitly supplied by the caller.
function recoveryConfig(root: string, expected: string | undefined, recorded: unknown) {
  if (expected !== undefined) return path.resolve(expected);
  if (typeof recorded !== 'string' || path.dirname(recorded) !== path.resolve(root)) return null;
  const name = path.basename(recorded);
  if (!/^[^.:/\\][^:/\\]*\.json$/iu.test(name) || name.toLowerCase() === 'slang.json') return null;
  return path.resolve(root, name);
}

function recoverPending(root: string, expected?: string, request?: MigrationRequest) {
  if (!root) return;
  const journal = path.join(root, journalName);
  if (!assertDirectory(journal)) return;
  const plan = JSON.parse(fs.readFileSync(path.join(journal, 'plan.json'), 'utf8')) as {
    pid: number;
    config: string;
    entries: Entry[];
  };
  const config = recoveryConfig(root, expected, plan.config);
  if (
    !config || plan.config !== config ||
    !Number.isSafeInteger(plan.pid) ||
    plan.pid <= 0 ||
    !Array.isArray(plan.entries) ||
    !plan.entries.every((e) => typeof e?.name === 'string' && typeof e.existed === 'boolean')
  )
    throw Error('迁移记录与当前目录不匹配，请先核对备份：' + journal);
  try {
    process.kill(plan.pid, 0);
    throw Error('数据目录正在迁移，请稍后重试');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ESRCH') throw err;
  }
  // Validate the entire plan before restoring even the first target.
  resolveTargets(root, config, plan.entries.map((entry: Entry) => entry.name), journal);
  for (const [i, entry] of plan.entries.entries()) {
    const staged = fs.lstatSync(path.join(journal, i + '.new'), { throwIfNoEntry: false });
    if (staged && !staged.isFile()) throw Error('迁移暂存文件异常：' + journal);
    if (staged || !entry.existed) continue;
    const prior = fs.lstatSync(path.join(journal, i + '.old'), { throwIfNoEntry: false });
    if (!prior?.isFile()) throw Error('迁移备份异常，请保留目录：' + journal);
  }
  rollback(root, config, journal, plan.entries, request);
}


/** Recovery, read/merge, snapshot and publication share a single writer lock. */
export function migrationTransaction<T>(root: string, config: string, operation: (publish: (files: PendingFile[]) => void) => T, request?: MigrationRequest) {
  fs.mkdirSync(root, { recursive: true });
  return withMigrationLock(root, () => {
    recoverPending(root, config, request);
    return operation(files => commitLocked(root, config, files, request));
  }, request);
}

export function commitMigration(root: string, config: string, prepare: PendingFile[] | (() => PendingFile[]), request?: MigrationRequest) {
  migrationTransaction(root, config, publish => {
    const files = typeof prepare === 'function' ? prepare() : prepare;
    if (files.length) publish(files);
  }, request);
}

function commitLocked(root: string, config: string, files: PendingFile[], request?: MigrationRequest) {
  const journal = path.join(root, journalName);
  const targets = resolveTargets(root, config, files.map(file => file.target));
  const stage = fs.mkdtempSync(path.join(root, '.hakimi-import-stage-'));
  const entries: Entry[] = [];
  let published = false;
  try {
    for (const [i, file] of files.entries()) {
      const { target, old } = targets[i]!;
      if (old) write(path.join(stage, i + '.old'), fs.readFileSync(target));
      write(path.join(stage, i + '.new'), file.text);
      entries.push({ name: file.target, existed: !!old });
    }
    write(
      path.join(stage, 'plan.json'),
      JSON.stringify({
        pid: process.pid,
        config: path.resolve(config),
        entries,
      }),
    );
    fs.renameSync(stage, journal);
    published = true;
    const directories = new Set<string>();
    for (const [i, entry] of entries.entries()) {
      const target = filePath(root, entry.name, config);
      const parent = path.dirname(target);
      if (!directories.has(parent)) {
        fs.mkdirSync(parent, { recursive: true });
        directories.add(parent);
      }
      installStaged(path.join(journal, i + '.new'), target);
    }
    removeJournal(journal, request);
  } catch (err) {
    if (published) {
      try {
        rollback(root, config, journal, entries, request);
      } catch (rollbackError) {
        throw new AggregateError([err, rollbackError], '恢复未完成，请保留备份并重启：' + journal);
      }
    }
    throw err;
  } finally {
    if (!published) {
      if (request) request.cleanup.add(stage);
      else fs.rmSync(stage, { recursive: true, force: true });
    }
  }
}

// Legacy read-only directories need no lock file. Retry if a first writer arrived during the read.
export function readMigration<T>(root: string, config: string, read: () => T, request?: MigrationRequest): T {
  if (!root) return read();
  const needsLock = () => fs.existsSync(path.join(root, '.hakimi-import.lock')) || fs.existsSync(path.join(root, journalName));
  if (!needsLock()) {
    try {
      const result = read();
      if (!needsLock()) return result;
    } catch (error) {
      if (!needsLock()) throw error;
    }
  }
  return migrationTransaction(root, config, read, request);
}
