import type { Endpoint, QuotaResponse } from '../client-ls/model-catalog-and-bootstrap-contracts.js';
export type Fields = Record<string, unknown>;
export type Log = (s: string) => void;
export type BaseOptions = { fetchImpl?: typeof fetch; homeDir?: string; log?: Log };
export type RpcFailure = { message?: string; status?: number };
// Only an explicit rejection proves a desktop mutation was not accepted.
// Lost acknowledgements and gateway failures must not trigger a second submission.
export function uncertainSubmission(endpoint: Endpoint, error: unknown) {
  if (endpoint.source !== 'explicit-host') return false;
  const status = isFields(error) ? Number(error.status) : 0;
  return ![400, 401, 403, 404, 405, 422, 429, 501].includes(status);
}
export function isPermissionFailure(error: unknown) {
  return isFields(error) && (error.status === 401 || error.status === 403 || error.code === 'PERMISSION_DENIED' || error.code === 'UNAUTHENTICATED');
}
export type Registry = (dir: string, id: string) => void;
export type SessionTransport = {
  /** Transports with a pre-parse cache can reuse a validated response before JSON decoding. */
  createTransportProbe?: ReturnType<typeof import('./host-rpc.js').createHostRpc>['createTrajectoryProbe'];
  callClientLsRpc(ep: Endpoint, method: string, payload: Fields, timeout: number, fetchImpl: typeof fetch): Promise<QuotaResponse>;
  discoverClientLanguageServer(opts: { force: boolean; fetchImpl: typeof fetch; homeDir?: string }): Promise<Endpoint | null>;
  ensureClientLsSlimMcpConfigSynced(opts: { homeDir: string; log: Log }): { patchedPaths: string[] };
};
export const DEFAULT_ONEBOT_SERVER = 'agy-hakimipara_onebot';
export function isFields(value: unknown): value is Fields {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
