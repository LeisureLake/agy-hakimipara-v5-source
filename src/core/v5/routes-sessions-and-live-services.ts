import type {
  Overrides,
  Context,
  SessionsAndLiveRoutesInputs,
} from '../contracts/sessions-and-live-contracts.js';
import type { Request, Response, Tools } from '../contracts/http.js';

export function requestSnapshot(ctx: Context) {
  const cfg = ctx.cfg;
  const state = ctx.state;
  const currentMode = ctx.currentMode;
  const isAgyBackend = Boolean(ctx.isAgyBackend);
  const api = ctx.api;
  const ROOT = ctx.ROOT;
  const readConfigObject = ctx.readConfigObject;
  const atomicWriteJson = ctx.atomicWriteJson;
  const log = ctx.log;
  const appendActivity = ctx.appendActivity;
  const withTimeout = ctx.withTimeout;
  const unwrap = ctx.unwrap;
  const DSH_CONTROL_TIMEOUT_MS = ctx.DSH_CONTROL_TIMEOUT_MS;
  return {
    ctx,
    state,
    isAgyBackend,
    api,
    cfg,
    ROOT,
    readConfigObject,
    atomicWriteJson,
    log,
    appendActivity,
    withTimeout,
    unwrap,
    currentMode,
    DSH_CONTROL_TIMEOUT_MS,
  };
}

type Models = {
  collectConnectedChatTargets: (
    globalModel: string,
    globalEffort: string,
  ) => Promise<
    {
      key: string;
      kind: 'group' | 'private';
      platform: string;
      rawId: string;
      displayName: string;
      owner: boolean;
      override: { model: string; effort: string } | null;
      effectiveModel: string;
      effectiveEffort: string;
    }[]
  >;
  modelCatalogErrorLogged: Set<unknown>;
  catalog: { inFlight: Promise<unknown> | null };
  normalizeSessionOverrideKey: (
    rawKey: unknown,
    defaultKind?: string,
  ) =>
    | { ok: false; error: string; key?: never; bareKey?: never; parsed?: never }
    | {
        ok: true;
        key: string;
        bareKey: string;
        parsed: {
          platform: string;
          kind: 'group' | 'private';
          id: string;
          explicit: boolean;
          bareKey: string;
          key: string;
        };
        error?: never;
      };
  findSessionModelOverride: (
    overridesMap: Overrides,
    key: string,
  ) => { model: string; effort: string } | null;
  collectOverriddenSessionIds: () => Set<string>;
  findLiveSessionIdForKey: (key: string) => string;
};

export type SessionRequest = ReturnType<typeof requestSnapshot> &
  Models & {
    req: Request;
    res: Response;
    url: URL;
    liveTranslateCache: SessionsAndLiveRoutesInputs['liveTranslateCache'];
  } & Pick<Tools, 'readBody' | 'sendJson'>;
