import fs from 'node:fs';
import path from 'node:path';
import {
  type UpdateError,
  type Fields,
  fallbackChannel,
  compareVersions,
  type TreeOptions,
  type Tracker,
  type Protected,
  type CommandOptions,
  type CommandResult,
  type UpdateOptions,
} from './update-base.js';
import { verifyPluginRuntimeFiles } from '../install-manifest.js';
import { applySystemProxyToEnv } from '../system-proxy.js';
import { spawn } from 'node:child_process';

export function assertSufficientDiskSpace(targetDir: string, minFreeMb = 150) {
  if (typeof fs.statfsSync !== 'function') return;
  try {
    fs.mkdirSync(targetDir, { recursive: true });
    const st = fs.statfsSync(targetDir);
    const freeBytes = Number(st.bavail) * Number(st.bsize);
    if (Number.isFinite(freeBytes) && freeBytes > 0 && freeBytes < minFreeMb * 1024 * 1024) {
      throw new Error(
        `目标磁盘可用空间不足 ${minFreeMb}MB（当前仅剩 ${(freeBytes / 1024 / 1024).toFixed(1)}MB），已中止在线更新`,
      );
    }
  } catch (errValue) {
    const err = errValue as UpdateError;
    if (String(err?.message || '').includes('可用空间不足')) throw err;
  }
}

export function verifyStagingIntegrity(stagingDir: string) {
  let stagingVer = '0.0.0';
  try {
    const rawPkg: Fields = JSON.parse(fs.readFileSync(path.join(stagingDir, 'package.json'), 'utf8'));
    stagingVer = String(rawPkg?.version || '0.0.0');
  } catch (cause) {
    fallbackChannel.publish('self-updater:lookup:verifyStagingIntegrity.parse', cause);
  }
  // v4.5.0+ 正式/Beta 完整包（或包含 public/partials 模块化骨架的目录）执行全量 120+ 运行期模块严格校验；
  // 早期版本号（如离线回滚单测构建的 1.x / 2.x / 3.x 最小虚拟目录）回退校验最小核心入口集合。
  const requireFull =
    compareVersions(stagingVer, '4.5.0') >= 0 || fs.existsSync(path.join(stagingDir, 'public', 'partials'));
  verifyPluginRuntimeFiles(stagingDir, {
    requireFull,
    includeDeps: false,
    errorPrefix: '下载的更新包不完整',
  });
}

export function sameDependencies(oldPkgPath: string, newPkgPath: string) {
  try {
    const a: Fields = JSON.parse(fs.readFileSync(oldPkgPath, 'utf8'))?.dependencies || {};
    const b: Fields = JSON.parse(fs.readFileSync(newPkgPath, 'utf8'))?.dependencies || {};
    const keysA = Object.keys(a).sort();
    const keysB = Object.keys(b).sort();
    if (keysA.length !== keysB.length) return false;
    for (let i = 0; i < keysA.length; i += 1) {
      if (keysA[i] !== keysB[i] || String(a[keysA[i]!]) !== String(b[keysB[i]!])) return false;
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * 按 POSIX.1-2001 标准在字节级解析 PAX 扩展头（避免中文/Emoji 多字节字符按字符数切片错位）
 */

function isReparsePathSegmentSync(curPath: string, expectedRealPath: string | null = null) {
  let st = null;
  try {
    st = fs.lstatSync(curPath);
  } catch (errValue) {
    const err = errValue as UpdateError;
    if (err?.code === 'ENOENT') return { exists: false, blocked: false as const };
    return { exists: true, blocked: true as const, reason: 'lstat_error' };
  }
  if (st.isSymbolicLink()) {
    return { exists: true, blocked: true as const, reason: 'symlink_or_junction' };
  }
  if (process.platform === 'win32') {
    try {
      const actualReal = path.resolve(fs.realpathSync.native(curPath)).toLowerCase();
      const expected = path.resolve(expectedRealPath || curPath).toLowerCase();
      if (actualReal !== expected) {
        return { exists: true, blocked: true as const, reason: 'reparse_point' };
      }
    } catch {
      // lstat 成功但 realpath 失败：悬空 junction / 无效重解析点，禁止穿越写入
      return { exists: true, blocked: true as const, reason: 'dangling_reparse_point' };
    }
  }
  return { exists: true, blocked: false as const };
}

export function findReparsePointInPath(rootDir: string, targetPath: string) {
  const absRoot = path.resolve(rootDir);
  const absTarget = path.resolve(targetPath);
  const rel = path.relative(absRoot, absTarget);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    return { blocked: true, path: absTarget, reason: 'outside_root' };
  }
  let rootReal = absRoot;
  if (process.platform === 'win32') {
    try {
      const rootCheck = isReparsePathSegmentSync(absRoot);
      if (rootCheck.exists) {
        const rootLstat = fs.lstatSync(absRoot);
        if (rootLstat.isSymbolicLink()) {
          return { blocked: true, path: absRoot, reason: 'root_symlink_or_junction' };
        }
        rootReal = path.resolve(fs.realpathSync.native(absRoot));
      }
    } catch {
      return { blocked: true, path: absRoot, reason: 'root_reparse_error' };
    }
  }
  const segments = rel ? rel.split(/[\\/]+/).filter(Boolean) : [];
  let cur = absRoot;
  let expectedReal = rootReal;
  for (const seg of segments) {
    cur = path.join(cur, seg);
    expectedReal = path.join(expectedReal, seg);
    const check = isReparsePathSegmentSync(cur, expectedReal);
    if (!check.exists) break;
    if (check.blocked) {
      return { blocked: true, path: cur, reason: check.reason };
    }
  }
  return null;
}

// Only for private, unpublished update trees. Live destination writes use tracked rollback.
export async function copyToStage(src: string, dst: string, root: string, filter?: TreeOptions['filter']) {
  if (findReparsePointInPath(root, dst)) throw new Error('Invalid staging destination');
  await fs.promises.cp(src, dst, {
    recursive: true,
    force: false,
    errorOnExist: true,
    async filter(from, to) {
      if (filter && !filter(from)) return false;
      const stat = await fs.promises.lstat(from);
      if (!stat.isFile() && !stat.isDirectory()) return false;
      if (stat.isDirectory() && findReparsePointInPath(root, to)) throw new Error('Invalid staging directory');
      return true;
    },
  });
}

/**
 * 纯 JS 递归文件/目录复制器（基于内容比对跳写 + 临时文件原子替换）。
 * 1. 内容完全一致的文件直接跳过，不触碰句柄与 mtime，防止无故触发客户端目录监听卸载插件；
 * 2. 变更文件先写入临时文件再 renameSync 原子替换，彻底避免半写瞬间及 Node v24 fs.cpSync 中文/并发崩溃；
 * 3. 逐级检测符号链接与 Windows junction / reparse point，绝不穿越写入外部位置。
 */
export function copyTreeSafeSync(
  src: string,
  dst: string,
  { filter, guardRoot = '', skipExisting = false }: TreeOptions = {},
) {
  if (typeof filter === 'function' && !filter(src)) return;
  const st = fs.lstatSync(src);
  if (st.isSymbolicLink()) return;
  const rootForGuard = guardRoot || dst;
  if (findReparsePointInPath(rootForGuard, dst)) return;
  let dstLstat = null;
  try {
    dstLstat = fs.lstatSync(dst);
  } catch (cause) {
    fallbackChannel.publish('self-updater:lookup:copyTreeSafeSync.lstatSync', cause);
  }
  if (dstLstat?.isSymbolicLink()) return;
  if (st.isDirectory()) {
    fs.mkdirSync(dst, { recursive: true });
    for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
      const childSrc = path.join(src, entry.name);
      if (typeof filter === 'function' && !filter(childSrc)) continue;
      const childDst = path.join(dst, entry.name);
      copyTreeSafeSync(childSrc, childDst, { filter, guardRoot: rootForGuard, skipExisting });
    }
    return;
  }
  if (st.isFile()) {
    if (skipExisting && dstLstat && dstLstat.isFile()) return;
    const srcBuf = fs.readFileSync(src);
    if (dstLstat && dstLstat.isFile() && dstLstat.size === srcBuf.length) {
      const dstBuf = fs.readFileSync(dst);
      if (Buffer.compare(dstBuf, srcBuf) === 0) return;
    }
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    const tmpPath = `${dst}.upd-${process.pid}-${Date.now()}.tmp`;
    try {
      fs.writeFileSync(tmpPath, srcBuf);
      fs.renameSync(tmpPath, dst);
    } catch {
      try {
        fs.rmSync(tmpPath, { force: true });
      } catch (cause) {
        fallbackChannel.publish('self-updater:cleanup:copyTreeSafeSync.rmSync', cause);
      }
      fs.copyFileSync(src, dst);
    }
  }
}

export function recordProtectedSkip(tracker: Tracker, relPosix: string, hit: Protected, phase = 'sync') {
  if (!tracker || !hit) return;
  if (!Array.isArray(tracker.skippedProtected)) tracker.skippedProtected = [];
  const item = { path: hit.path, rel: relPosix, reason: hit.reason, phase };
  if (
    !tracker.skippedProtected.some(
      (x) => x.path === item.path && x.rel === item.rel && x.phase === item.phase,
    )
  ) {
    tracker.skippedProtected.push(item);
  }
}

export function writeFileAtomicWithBackupSync(
  dstPath: string,
  writeFn: (dst: string) => void,
  rollbackRoot: string,
  relPosix: string,
  tracker: Tracker,
  { guardRoot = '' } = {},
) {
  const rootForGuard = guardRoot || path.dirname(dstPath);
  const reparseHit = findReparsePointInPath(rootForGuard, dstPath);
  if (reparseHit) {
    recordProtectedSkip(tracker, relPosix, reparseHit, 'sync');
    return;
  }
  let dstLstat = null;
  try {
    dstLstat = fs.lstatSync(dstPath);
  } catch (cause) {
    fallbackChannel.publish('self-updater:lookup:writeFileAtomicWithBackupSync.lstatSync', cause);
  }
  if (dstLstat?.isSymbolicLink()) {
    recordProtectedSkip(tracker, relPosix, { path: dstPath, reason: 'symlink_or_junction' }, 'sync');
    return;
  }
  if (dstLstat && dstLstat.isFile()) {
    const bakPath = path.join(rollbackRoot, relPosix);
    fs.mkdirSync(path.dirname(bakPath), { recursive: true });
    fs.copyFileSync(dstPath, bakPath);
    tracker.overwritten.push({ rel: relPosix, dstPath, bakPath });
  } else if (!dstLstat) {
    tracker.createdFiles.push(dstPath);
  }
  fs.mkdirSync(path.dirname(dstPath), { recursive: true });
  writeFn(dstPath);
}

export function syncTreeTrackedSync(
  src: string,
  dst: string,
  rollbackRoot: string,
  relBase: string,
  tracker: Tracker,
  { filter, guardRoot = '', skipExisting = false }: TreeOptions = {},
) {
  if (typeof filter === 'function' && !filter(src)) return;
  const st = fs.lstatSync(src);
  if (st.isSymbolicLink()) return;
  const rootForGuard = guardRoot || dst;
  const reparseHit = findReparsePointInPath(rootForGuard, dst);
  // 逐级检查目标路径（含祖先目录）：若是 symlink / Windows junction / reparse point，绝不覆盖或穿越写入
  if (reparseHit) {
    recordProtectedSkip(tracker, relBase || dst, reparseHit, 'sync');
    return;
  }
  let dstLstat = null;
  try {
    dstLstat = fs.lstatSync(dst);
  } catch (cause) {
    fallbackChannel.publish('self-updater:lookup:syncTreeTrackedSync.lstatSync', cause);
  }
  if (dstLstat?.isSymbolicLink()) {
    recordProtectedSkip(tracker, relBase || dst, { path: dst, reason: 'symlink_or_junction' }, 'sync');
    return;
  }
  if (st.isDirectory()) {
    if (!dstLstat) {
      fs.mkdirSync(dst, { recursive: true });
      tracker.createdDirs.push(dst);
    }
    for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
      const childSrc = path.join(src, entry.name);
      if (typeof filter === 'function' && !filter(childSrc)) continue;
      const childDst = path.join(dst, entry.name);
      const childRel = relBase ? `${relBase}/${entry.name}` : entry.name;
      syncTreeTrackedSync(childSrc, childDst, rollbackRoot, childRel, tracker, {
        filter,
        guardRoot: rootForGuard,
        skipExisting,
      });
    }
    return;
  }
  if (st.isFile()) {
    if (skipExisting && dstLstat && dstLstat.isFile()) {
      recordProtectedSkip(
        tracker,
        relBase || dst,
        { path: dst, reason: 'preserve_existing_user_file' },
        'sync',
      );
      return;
    }
    const srcBuf = fs.readFileSync(src);
    if (dstLstat && dstLstat.isFile() && dstLstat.size === srcBuf.length) {
      const dstBuf = fs.readFileSync(dst);
      if (Buffer.compare(dstBuf, srcBuf) === 0) return;
    }
    writeFileAtomicWithBackupSync(
      dst,
      (targetPath) => {
        const tmpPath = `${targetPath}.upd-${process.pid}-${Date.now()}.tmp`;
        try {
          fs.writeFileSync(tmpPath, srcBuf);
          fs.renameSync(tmpPath, targetPath);
        } catch {
          try {
            fs.rmSync(tmpPath, { force: true });
          } catch (cause) {
            fallbackChannel.publish('self-updater:cleanup:syncTreeTrackedSync.rmSync', cause);
          }
          fs.copyFileSync(src, targetPath);
        }
      },
      rollbackRoot,
      relBase,
      tracker,
      { guardRoot: rootForGuard },
    );
  }
}

export function runCommandAsync(
  cmd: string,
  args: string[],
  {
    cwd,
    timeoutMs = 90_000,
    idleTimeoutMs = 0,
    windowsVerbatimArguments = false,
    onStderr = null,
  }: CommandOptions = {},
) {
  return new Promise<CommandResult>((resolve) => {
    let stdout = '';
    let stderr = '';
    let settled = false;
    let deadlineExpired = false;
    let idleStopRequested = false;
    let idleTimer: NodeJS.Timeout | null = null;

    const childEnv = { ...process.env };
    applySystemProxyToEnv(childEnv, { includeNodeUseEnvProxy: false });

    const child = spawn(cmd, args, {
      cwd,
      env: childEnv,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
      windowsVerbatimArguments,
    });

    const killChildTree = () => {
      try {
        if (process.platform === 'win32' && child.pid) {
          spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], {
            stdio: 'ignore',
            windowsHide: true,
          }).unref();
        } else {
          child.kill('SIGKILL');
        }
      } catch (cause) {
        fallbackChannel.publish('self-updater:cleanup:killChildTree.unref', cause);
      }
    };

    const armIdleTimer = () => {
      if (!(idleTimeoutMs > 0) || settled || deadlineExpired || idleStopRequested) return;
      if (child.exitCode !== null || child.signalCode !== null) return;
      if (idleTimer) clearTimeout(idleTimer);
      // When the event loop is busy, stdout, stderr or exit can already be
      // queued in the OS before the timeout callback gets a chance to run.
      // Let the poll phase drain first. New output invalidates this deadline.
      const deadline = setTimeout(() => {
        setImmediate(() => {
          if (idleTimer !== deadline || settled || deadlineExpired || idleStopRequested) return;
          if (child.exitCode !== null || child.signalCode !== null) return;
          idleStopRequested = true;
          killChildTree();
        });
      }, idleTimeoutMs);
      idleTimer = deadline;
      deadline.unref();
    };

    const finish = (status: number | null, error: Error | null = null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (idleTimer) clearTimeout(idleTimer);
      // Windows taskkill is asynchronous. A successful exit can win the race
      // with the idle stop while the parent is still draining buffered output.
      // The absolute deadline also covers inherited pipes and remains binding.
      const idleTimedOut = idleStopRequested && (status !== 0 || error !== null);
      const timedOut = deadlineExpired || idleTimedOut;
      resolve({ status, stdout, stderr, timedOut, idleTimedOut, error });
    };

    const timer = setTimeout(() => {
      if (settled) return;
      deadlineExpired = true;
      if (child.exitCode === null && child.signalCode === null) killChildTree();
      else {
        // An inherited pipe must not keep us waiting for a child that has exited.
        child.stdout.destroy();
        child.stderr.destroy();
      }
    }, timeoutMs);
    timer.unref();
    child.once('spawn', armIdleTimer);
    child.once('exit', () => {
      if (idleTimer) clearTimeout(idleTimer);
      idleTimer = null;
    });

    child.stdout?.on('data', (chunk) => {
      armIdleTimer();
      if (stdout.length < 65536) stdout += chunk.toString('utf8');
    });
    child.stderr?.on('data', (chunk) => {
      armIdleTimer();
      const text = chunk.toString('utf8');
      if (stderr.length < 65536) stderr += text;
      if (typeof onStderr === 'function') {
        try {
          onStderr(text);
        } catch (cause) {
          fallbackChannel.publish('self-updater:fallback:runCommandAsync.onStderr', cause);
        }
      }
    });
    child.on('error', (err) => finish(null, err));
    child.on('close', (code) => finish(code));
  });
}

export async function rollbackTrackedFiles(
  tracker: Tracker,
  dstDir: string,
  rollbackDir: string,
  _rollbackInjectTestHook: UpdateOptions['_rollbackInjectTestHook'],
): Promise<string[]> {
  const rollbackErrors: string[] = [];
  async function removeCreated(paths: string[], kind: 'createdFile' | 'createdDir') {
    const directory = kind === 'createdDir';
    for (const dstItem of [...paths].reverse()) {
      const rel = path.relative(dstDir, dstItem).replace(/\\/g, '/');
      try {
        if (typeof _rollbackInjectTestHook === 'function') {
          await _rollbackInjectTestHook({ rel, dstItem, bakItem: rollbackDir, kind });
        }
        const hit = findReparsePointInPath(dstDir, dstItem);
        if (hit) {
          recordProtectedSkip(tracker, rel, hit, 'rollback');
          continue;
        }
        const stat = fs.lstatSync(dstItem);
        if (stat.isSymbolicLink() || stat.isDirectory() !== directory) continue;
        if (!directory) {
          await fs.promises.rm(dstItem, { force: true, maxRetries: 2, retryDelay: 30 });
        } else {
          // rmdir is atomic and refuses non-empty directories. Do not enumerate unrelated files.
          await fs.promises.rmdir(dstItem).catch((error: NodeJS.ErrnoException) => {
            if (error.code !== 'ENOTEMPTY' && error.code !== 'EEXIST') throw error;
          });
        }
      } catch (cause) {
        const err = cause as UpdateError;
        if (err?.code !== 'ENOENT') {
          const label = directory ? '清理新建目录' : '清理新建文件';
          rollbackErrors.push(`${label} ${rel || dstItem}: ${err?.message ?? err}`);
        }
      }
    }
  }
  await removeCreated(tracker.createdFiles, 'createdFile');
  await removeCreated(tracker.createdDirs, 'createdDir');
  for (const item of tracker.overwritten) {
    try {
      if (typeof _rollbackInjectTestHook === 'function') {
        await _rollbackInjectTestHook({
          rel: item.rel,
          dstItem: item.dstPath,
          bakItem: item.bakPath,
        });
      }
      const rbHit = findReparsePointInPath(dstDir, item.dstPath);
      if (rbHit) {
        recordProtectedSkip(tracker, item.rel, rbHit, 'rollback');
        continue;
      }
      if (fs.existsSync(item.bakPath)) {
        let dstSt = null;
        try {
          dstSt = fs.lstatSync(item.dstPath);
        } catch (cause) {
          fallbackChannel.publish('self-updater:lookup:performOnlineUpdate.lstatSync', cause);
        }
        if (dstSt?.isSymbolicLink()) continue;
        fs.mkdirSync(path.dirname(item.dstPath), { recursive: true });
        const tmpPath = `${item.dstPath}.rb-${process.pid}-${Date.now()}.tmp`;
        try {
          fs.copyFileSync(item.bakPath, tmpPath);
          fs.renameSync(tmpPath, item.dstPath);
        } catch {
          try {
            fs.rmSync(tmpPath, { force: true });
          } catch (cause) {
            fallbackChannel.publish('self-updater:cleanup:performOnlineUpdate.rmSync', cause);
          }
          fs.copyFileSync(item.bakPath, item.dstPath);
        }
      } else {
        rollbackErrors.push(`缺少回滚备份文件 ${item.rel}`);
      }
    } catch (rbErrValue) {
      const rbErr = rbErrValue as UpdateError;
      rollbackErrors.push(`${item.rel}: ${rbErr?.message ?? rbErr}`);
    }
  }

  return rollbackErrors;
}
