import { fallbackChannel } from '../runtime-error-telemetry.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import type { ImageInfo } from './image-plan.js';
import { MEDIA_DEFAULTS } from './image-plan.js';
export type ProcessResult = { ok: true } | { ok: false; error: string };
// ── ffmpeg 调用 ──────────────────────────────────────────────────────────

/**
 * 跑一次 ffmpeg：输入/输出都走文件，不用管道（受限沙箱里 `spawn` + stdio:'pipe' 会 EPERM）。
 * 若传入临时 errFile，则通过文件描述符重定向 stderr，在失败时提取末尾具体报错原因。
 */
export function runFfmpeg(
  ffmpeg: string,
  args: string[],
  {
    timeoutMs = MEDIA_DEFAULTS.timeoutMs,
    errFile = null,
  }: { timeoutMs?: number | undefined; errFile?: string | null } = {},
) {
  return new Promise<ProcessResult>((resolve) => {
    let errFd: number | null = null;
    if (errFile) {
      try {
        errFd = fs.openSync(errFile, 'w');
      } catch {
        errFd = null;
      }
    }
    const closeErrFd = () => {
      if (errFd !== null) {
        try {
          fs.closeSync(errFd);
        } catch (cause) {
          fallbackChannel.publish('media-normalize:cleanup:closeErrFd.closeSync', cause);
        }
        errFd = null;
      }
    };
    const readErrTail = () => {
      if (!errFile) return '';
      try {
        const raw = fs.readFileSync(errFile, 'utf8').trim();
        if (!raw) return '';
        const lines = raw
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean);
        return lines.slice(-2).join(' | ').slice(0, 180);
      } catch {
        return '';
      }
    };
    let child: import('node:child_process').ChildProcess;
    try {
      child = spawn(ffmpeg, args, {
        windowsHide: true,
        stdio: errFd !== null ? ['ignore', 'ignore', errFd] : 'ignore',
      });
    } catch (error) {
      closeErrFd();
      resolve({ ok: false, error: `ffmpeg 启动失败：${error instanceof Error ? error.message : error}` });
      return;
    }
    let settled = false;
    const settle = (outcome: ProcessResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      closeErrFd();
      resolve(outcome);
    };
    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch (cause) {
        fallbackChannel.publish('media-normalize:cleanup:runFfmpeg.kill', cause);
      }
      settle({ ok: false, error: `ffmpeg 超时（${Math.round(timeoutMs / 1000)}s）` });
    }, timeoutMs);
    child.on('error', (error) =>
      settle({
        ok: false,
        error:
          (error as NodeJS.ErrnoException).code === 'ENOENT'
            ? '找不到 ffmpeg（设置 FFMPEG_PATH 或 config.json 的 socialV2.voice.ffmpegPath）'
            : `ffmpeg 不可用：${error?.message ?? error}`,
      }),
    );
    child.on('close', (code) => {
      if (code === 0) {
        settle({ ok: true });
        return;
      }
      closeErrFd();
      const detail = readErrTail();
      settle({ ok: false, error: detail ? `ffmpeg 退出码 ${code}：${detail}` : `ffmpeg 退出码 ${code}` });
    });
  });
}

export function makeTempWorkspace(tmpDir?: string) {
  const base = tmpDir ? path.resolve(tmpDir) : os.tmpdir();
  fs.mkdirSync(base, { recursive: true });
  return fs.mkdtempSync(path.join(base, 'qqb-media-'));
}

// Legacy callers rely on immediate cleanup. The two async rendering paths
// await recursive deletion so no workspace escapes the lifetime of a request.
export async function cleanupWorkspaceAsync(dir: string) {
  try {
    await fs.promises.rm(dir, { recursive: true, force: true });
  } catch (cause) {
    fallbackChannel.publish('media-normalize:cleanup:cleanupWorkspace.rm', cause);
  }
}

export function cleanupWorkspace(dir: string) {
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch (cause) {
    fallbackChannel.publish('media-normalize:cleanup:cleanupWorkspace.rmSync', cause);
  }
}

/** 按扩展名挑输出容器：有 alpha 用 PNG（保透明），否则 JPEG（体积小得多）。 */
export function pickOutputExt(info: ImageInfo) {
  return info?.alpha ? '.png' : '.jpg';
}

export function readIfExists(file: string) {
  try {
    const stat = fs.statSync(file);
    if (!stat.isFile() || stat.size === 0) return null;
    return fs.readFileSync(file);
  } catch {
    return null;
  }
}
