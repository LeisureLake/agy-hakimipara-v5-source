import fs from 'node:fs';
import path from 'node:path';
import { fallbackChannel } from '../runtime-error-telemetry.js';
import type { Source } from '../extensions-loader-contracts.js';
import { isPlainObject } from '../extensions/loader-helpers.js';
export { fallbackChannel };
export const noSource: Source = { receivedAt: NaN, messageId: '', current: () => false };
export function reason(err: unknown) {
  return err instanceof Error ? err.message : String(err);
}
export function codeOf(err: unknown) {
  return isPlainObject(err) ? err.code : undefined;
}
export const HOOK_TIMEOUT_MS = 3000;
export const ACTION_TIMEOUT_MS = 10_000;

// Install, publish, uninstall and scaffold instances may share one watcher.
// Serialize the filesystem switch and reload by root, not across installations.
const mutations = new Map<string, Promise<unknown>>();

export async function mutateExtensionRoot<T>(root: string, operation: () => Promise<T>): Promise<T> {
  const resolved = path.resolve(root);
  const key = process.platform === 'win32' ? resolved.toLowerCase() : resolved;
  const previous = mutations.get(key) ?? Promise.resolve();
  const job = previous.then(operation, operation);
  mutations.set(key, job);
  try {
    return await job;
  } finally {
    if (mutations.get(key) === job) mutations.delete(key);
  }
}

export async function extensionStat(file: string) {
  try {
    return await fs.promises.lstat(file, { bigint: true });
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw err;
  }
}

export async function extensionTargets(root: string, id: string) {
  const paths = ['', '.mjs', '.js'].map(suffix => path.join(root, id + suffix));
  const stats = await Promise.all(paths.map(extensionStat));
  return paths.flatMap((file, i) => {
    const stat = stats[i];
    return stat ? [{ file, stat }] : [];
  });
}

export async function assertExtensionUnchanged(file: string, prior: fs.BigIntStats) {
  const current = await extensionStat(file);
  if (current?.ino !== prior.ino || current.dev !== prior.dev ||
      current.ctimeNs !== prior.ctimeNs || current.mtimeNs !== prior.mtimeNs || current.size !== prior.size) {
    throw new Error('扩展文件已变更，请重新加载后重试');
  }
}
