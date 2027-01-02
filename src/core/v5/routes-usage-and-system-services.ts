import type { estimatePreToggleSavings } from '../prompt-audit.js';
import type { Request, Tools, Fields } from '../contracts/http.js';
import type { Endpoint, Info } from '../client-ls-maintenance.js';
import type { createMemoryAndLoopMonitor, createStabilityMaintenanceScheduler } from '../runtime-stability.js';
import path from 'node:path';
import { fallbackChannel } from '../runtime-error-telemetry.js';
import { cleanupArchivedCatConversations } from '../client-ls-maintenance.js';
import { unregisterCatClientConversation } from '../client-ls-runner.js';
import { createBridgeRuntimeOwnerState } from '../bridge-lifecycle.js';

export { fallbackChannel };

type Estimate = NonNullable<Parameters<typeof estimatePreToggleSavings>[0]>;

type Config = Estimate['cfg'] & {
  socialV2?: { fastPath?: Fields };
  agy?: { backendMode?: string; model?: string; autoCleanupArchivedHours?: number };
  updater?: Fields;
};

type Runtime = ReturnType<typeof import('../runtime-metrics.js').createRuntimeMetrics>;

type Version = { version: string; shortSha?: string };

export const host = globalThis as typeof globalThis & {
  __qqCatBridgeOwnerState?: ReturnType<typeof createBridgeRuntimeOwnerState>;
  __qqCatUpdateProgress?: Fields;
  __qqCatUpdateBusy?: boolean;
  __qqCatGracefulStopSubsystems?(opts: { closeServers: boolean }): void | Promise<void>;
};

export interface Context {
  ROOT: string;
  CODE_ROOT: string;
  STATE_DIR?: string;
  enableFullBridgeRoutes?: boolean;
  getCfg(): Config;
  readConfigObject(file: string): Config;
  atomicWriteJson(file: string, cfg: Config): void;
  tokenLedger: ReturnType<typeof import('../token-ledger.js').createTokenLedger>;
  runtimeDb?: ReturnType<typeof import('../runtime-db.js').createRuntimeDb> | null;
  sqliteMemory?: ReturnType<typeof import('../memory-sqlite.js').createSqliteMemoryEngine> | null;
  elasticRollover?: { getPoolStats(): unknown };
  isOnebotConnected?(): boolean;
  promptAudit: ReturnType<typeof import('../prompt-audit.js').createPromptAuditStore>;
  runtimeMetrics: Runtime;
  silenceJudge: ReturnType<typeof import('../silence-judge.js').createSilenceJudge>;
  getDefaultModel?(): string;
  priceTable: NonNullable<Estimate['priceTable']>;
  getConsoleAssetVer?(): string;
  getLocalVersionInfo(root?: string): Version | Promise<Version>;
  getInstalledPluginDir(): string;
  checkPluginUpdate(opts: Fields): Promise<{ channel?: string }>;
  requireUpdateChannel?: typeof import('../self-updater.js').requireUpdateChannel;
  performOnlineUpdate(opts: Fields & { onProgress?: (ev: Fields) => void }): Promise<{ current: Version }>;
  discoverClientLanguageServer(opts: {
    force: boolean;
    fetchImpl?: typeof fetch;
    homeDir?: string;
  }): Promise<Endpoint | null>;
  callClientLsRpc(
    endpoint: Endpoint,
    method: string,
    payload: Fields,
    timeoutMs: number,
    fetchImpl?: typeof fetch,
  ): Promise<Info>;
  saveState(): void;
  saveSocialV2State(opts: { immediate: boolean }): void;
  releaseLock(): void | Promise<void>;
  spawnDetached: typeof import('node:child_process').spawn;
  appendActivity(text: string): void;
  log(text: string, ...details: unknown[]): void;
  api?: { getLiveStatus?(): { sessions?: Fields[] } };
  getApi?(): Context['api'];
  remoteTaskRunner?: { listTasks(options?: {includeBindings?: boolean}): Fields[] };
  stability?: {
    memoryMonitor: ReturnType<typeof createMemoryAndLoopMonitor>;
    scheduler: ReturnType<typeof createStabilityMaintenanceScheduler>;
    startupRecovery?: unknown;
  };
  slowWorkerPool?: { stats(): Fields };
  extensionManager?: { getDiagnostics(): Fields };
  redactSensitiveText?: (value: string) => string;
}

export function resolveSystemPorts(ctx: Context) {
  const {
    getCfg,
    CODE_ROOT,
    ROOT,
    readConfigObject,
    atomicWriteJson,
    tokenLedger,
    runtimeDb = null,
    sqliteMemory = null,
    elasticRollover = null,
    isOnebotConnected = null,
    promptAudit,
    runtimeMetrics,
    silenceJudge,
    getDefaultModel,
    priceTable,
    getConsoleAssetVer = null,
    getLocalVersionInfo,
    getInstalledPluginDir,
    checkPluginUpdate,
    performOnlineUpdate,
    discoverClientLanguageServer,
    callClientLsRpc,
    saveState,
    saveSocialV2State,
    releaseLock,
    spawnDetached,
    appendActivity,
    log,
  } = ctx;

  const resolveStateDir = () => ctx.STATE_DIR || (ROOT ? path.join(ROOT, 'state') : '');
  const collectLiveActiveConvIds = () => {
    const ids = new Set<string>();
    const live = (ctx.getApi?.() ?? ctx.api)?.getLiveStatus?.();
    if (!Array.isArray(live?.sessions)) throw new Error('实时会话快照不可用');
    for (const s of live.sessions) {
      for (const v of [s.sessionId, s.conversationId, s.convId, s.cascadeId, s.standbyConvId]) {
        if (typeof v === 'string' && v.trim()) ids.add(v.trim());
      }
    }
    const tasks = ctx.remoteTaskRunner ? ctx.remoteTaskRunner.listTasks({includeBindings:true}) : [];
    if (!Array.isArray(tasks)) throw new Error('远程任务快照不可用');
    for (const task of tasks) {
      if (task.status !== 'running' && task.status !== 'queued') continue;
      const id = task.conversationId;
      if (typeof id === 'string' && id.trim()) ids.add(id.trim());
    }
    return [...ids];
  };

  if (ctx.enableFullBridgeRoutes === true && resolveStateDir()) {
    const autoTimer = setInterval(() => {
      const curCfg = typeof getCfg === 'function' ? getCfg() : null;
      const hrs = Number(curCfg?.agy?.autoCleanupArchivedHours) || 0;
      if (hrs <= 0) return;
      void cleanupArchivedCatConversations({
        stateDir: resolveStateDir(),
        getActiveIds: collectLiveActiveConvIds,
        maxAgeMs: Math.max(1, hrs) * 3600_000,
        discoverClientLanguageServer,
        callClientLsRpc,
        unregisterSandbox: unregisterCatClientConversation,
        log,
      })
        .then((r) => {
          if (!r.ok) log?.('[client-ls] 已跳过自动清理，无法核实会话状态');
          if (r?.deleted > 0)
            log?.(`[client-ls] 定时自动清理已废弃猫猫归档会话 ${r.deleted} 条（保留阈值 ${hrs}h）`);
        })
        .catch(() => {
          fallbackChannel.publish('routes.usage-and-system:cleanup:archived-sessions');
        });
    }, 3600_000);
    autoTimer.unref?.();
  }
  const resolveOwnerState = () => {
    if (!host.__qqCatBridgeOwnerState) {
      host.__qqCatBridgeOwnerState = createBridgeRuntimeOwnerState(process.env, {
        codeRoot: CODE_ROOT,
      });
    }
    return host.__qqCatBridgeOwnerState;
  };

  return {
    ctx,
    resolveOwnerState,
    resolveStateDir,
    collectLiveActiveConvIds,
    getCfg,
    CODE_ROOT,
    ROOT,
    readConfigObject,
    atomicWriteJson,
    tokenLedger,
    runtimeDb,
    sqliteMemory,
    elasticRollover,
    isOnebotConnected,
    promptAudit,
    runtimeMetrics,
    silenceJudge,
    getDefaultModel,
    priceTable,
    getConsoleAssetVer,
    getLocalVersionInfo,
    getInstalledPluginDir,
    checkPluginUpdate,
    performOnlineUpdate,
    discoverClientLanguageServer,
    callClientLsRpc,
    saveState,
    saveSocialV2State,
    releaseLock,
    spawnDetached,
    appendActivity,
    log,
  };
}

export type SystemBody = Fields & { kind?: string; pid?: number; ppid?: number };

export type SystemRequest = ReturnType<typeof resolveSystemPorts> &
  Pick<Tools<SystemBody>, 'readBody' | 'sendJson'> & { req: Request; url: URL; cfg: Config };
