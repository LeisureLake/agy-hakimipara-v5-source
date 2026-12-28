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
