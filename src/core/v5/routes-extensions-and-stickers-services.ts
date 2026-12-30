import { inOrder, writeJsonAsync } from './atomic-json-writer.js';
import type { Request, Response, Tools, Fields } from '../contracts/http.js';
import type { ConfigFiles } from '../contracts/http.js';
import { MAX_SCHEDULED_EXTENSIONS, normalizeSchedulerSettings } from '../extensions/scheduled-text-policy.js';
import type { Sticker } from '../sticker-lib.js';
import { listOfficialStickerPacks } from '../sticker-pack-store.js';
import type { Send } from '../contracts/http.js';
import { isBuiltinStickerEntry, normalizeDisabledPacks } from '../sticker-lib.js';
import path from 'node:path';
import fs from 'node:fs';
import { fallbackChannel } from '../runtime-error-telemetry.js';

export { fallbackChannel };

export type RouteFailure = {
  code?: string;
  message?: string;
  status?: number;
  statusCode?: number;
  audit?: unknown;
};

type State = Fields & {
  extensions?: { scheduler?: ReturnType<typeof normalizeSchedulerSettings> };
  socialV2?: { sticker?: { maxListCount?: number; collect?: {shareAcrossGroups?:boolean}; includeBuiltinStickers?: boolean; disabledPacks?: string[] } };
  updater?: { repo?: string };
};

export type Input = Fields &
  Partial<
    Record<
      | 'id'
      | 'name'
      | 'fileName'
      | 'module'
      | 'action'
      | 'overrideId'
      | 'overrideName'
      | 'overrideModule'
      | 'registryUrl'
      | 'category'
      | 'description'
      | 'githubToken'
      | 'apiKey'
      | 'repo'
      | 'branch'
      | 'apiBaseUrl'
      | 'author'
      | 'sourceRefId'
      | 'dataBase64'
      | 'packId'
      | 'pack'
      | 'note'
      | 'mode'
      | 'usage'
      | 'style'
      | 'text'
      | 'sourceMode'
      | 'sessionKey'
      | 'localPath'
      | 'remoteUrl'
      | 'zipBase64'
      | 'comfyuiBaseUrl'
      | 'approvalId',
      string
    >
  > & {
    rawInput?: import('../extension-publisher.js').LocalInput;
    priority?: number;
    enabled?: boolean;
    isSelf?: boolean;
    allowRemoteImages?: boolean;
    allowedExtensions?: string[];
    ids?: string[];
    tags?: string[];
    config?: Fields;
    patch?: Fields;
    payload?: Fields;
    files?: Fields[];
  };

export interface Context extends ConfigFiles<State> {
  extensionManager: ReturnType<typeof import('../extensions-loader.js').createExtensionManager>;
  extensionMarket: ReturnType<typeof import('../extension-market.js').createExtensionMarket>;
  refImageStore: ReturnType<typeof import('../ref-image-lib.js').createRefImageStore>;
  semanticAux?: { describeImageWithLlm?(args: {
    base64Data: string; mimeType: string; sender: string; contextText: string;
  }): Promise<string> };
  toModelMedia?(buffer: Buffer, mime: string, label: string): Promise<{ok: boolean; buffer?: Buffer; mimeType?: string}>;
  getStickerEntries(): Sticker[];
  setStickerEntries(entries: Sticker[]): void;
  commitStickerEntries?(entries: Sticker[]): void;
  syncStickerLibrary?(force: boolean): Promise<unknown>;
  scanLocalStickerEntries(opts?: { forceIncludeBuiltin: boolean }): Sticker[];
  saveStickerStoreSafe?(): void;
  readStickerImageBuffer(
    entry: Sticker,
  ): Promise<{ buffer: Buffer; mime?: string; filePath?: string } | null>;
  clearSelfRefShownSessions?(): void;
  USER_STICKERS_DIR: string;
  extractImageImpl?(opts: Fields): Promise<{ outputPath: string; elapsedMs?: number }>;
  stickerStoreWritable?: boolean;
  officialPackFetchImpl?: NonNullable<Parameters<typeof listOfficialStickerPacks>[0]>['fetchImpl'];
  discoverClientLanguageServer(opts: { force: boolean }): Promise<object | null>;
  callClientLsRpc(ep: object, method: string, payload: Fields, timeout: number): Promise<unknown>;
}

function isInsideDir(baseDir: string, targetPath: string) {
  const rel = path.relative(path.resolve(baseDir), path.resolve(targetPath));
  return Boolean(rel) && !rel.startsWith('..') && !path.isAbsolute(rel);
}

export function createRouteState(
  ctx: Context,
  readJsonBodyWithLimit: (req: Request, maxBytes?: number, timeoutMs?: number) => Promise<Input>,
) {
  const {
    extensionManager,
    extensionMarket,
    getStickerEntries,
    setStickerEntries,
    commitStickerEntries,
    syncStickerLibrary,
    scanLocalStickerEntries,
    saveStickerStoreSafe,
    readStickerImageBuffer,
    refImageStore,
    clearSelfRefShownSessions,
    USER_STICKERS_DIR,
    cfg,
    ROOT,
    readConfigObject,
    atomicWriteJson,
    extractImageImpl,
    log = () => {},
  } = ctx;

  function removeUserLocalFile(entry: Sticker) {
    if (!USER_STICKERS_DIR || isBuiltinStickerEntry(entry)) return false;
    const id = String(entry?.id || '');
    if (!id.startsWith('local:')) return false;
    const rel = id.slice('local:'.length).replace(/^\/+/, '');
    const abs = path.resolve(USER_STICKERS_DIR, rel);
    if (isInsideDir(USER_STICKERS_DIR, abs) && fs.existsSync(abs)) {
      try {
        fs.unlinkSync(abs);
        return true;
      } catch (cause) {
        fallbackChannel.publish('routes.extensions-and-stickers:cleanup:removeUserLocalFile.unlinkSync', cause);
      }
    }
    return false;
  }

  function readSchedulerSnapshot() {
    return {
      ...normalizeSchedulerSettings(cfg?.extensions?.scheduler),
      maxAllowed: MAX_SCHEDULED_EXTENSIONS,
    };
  }

  async function persistSchedulerSettings(nextInput: Parameters<typeof normalizeSchedulerSettings>[0]) {
    const nextScheduler = normalizeSchedulerSettings(nextInput);
    if (ROOT && typeof readConfigObject === 'function' && typeof atomicWriteJson === 'function') {
      const configFile = path.join(ROOT, 'config.json');
      const disk = readConfigObject(configFile);
      const nextDisk = {
        ...disk,
        extensions: {
          ...(disk.extensions && typeof disk.extensions === 'object' ? disk.extensions : {}),
          scheduler: nextScheduler,
        },
      };
      await writeJsonAsync(atomicWriteJson, configFile, nextDisk);
    }
    if (cfg && typeof cfg === 'object') {
      if (!cfg.extensions || typeof cfg.extensions !== 'object') cfg.extensions = {};
      cfg.extensions.scheduler = nextScheduler;
    }
    return { ...nextScheduler, maxAllowed: MAX_SCHEDULED_EXTENSIONS };
  }

  function persistDisabledPacks(nextList: unknown) {
    return inOrder(path.join(ROOT || '.', 'config.json'), async () => {
      const current = normalizeDisabledPacks(cfg?.socialV2?.sticker?.disabledPacks);
      const clean = normalizeDisabledPacks(typeof nextList === 'function' ? nextList(current) : nextList);
      if (ROOT && typeof readConfigObject === 'function' && typeof atomicWriteJson === 'function') {
        const configFile = path.join(ROOT, 'config.json');
        const disk = readConfigObject(configFile);
        const nextDisk = {
          ...disk,
          socialV2: {
            ...(disk.socialV2 && typeof disk.socialV2 === 'object' ? disk.socialV2 : {}),
            sticker: {
              ...(disk.socialV2?.sticker && typeof disk.socialV2.sticker === 'object'
                ? disk.socialV2.sticker
                : {}),
              disabledPacks: clean,
            },
          },
        };
        await writeJsonAsync(atomicWriteJson, configFile, nextDisk);
      }
      if (cfg?.socialV2) {
        if (!cfg.socialV2.sticker || typeof cfg.socialV2.sticker !== 'object') cfg.socialV2.sticker = {};
        cfg.socialV2.sticker.disabledPacks = clean;
      }
      return clean;
    });
  }

  function persistStickerEntriesStrict(nextEntries: Sticker[]) {
    if (typeof commitStickerEntries === 'function') {
      commitStickerEntries(nextEntries);
      return;
    }
    if (ctx.stickerStoreWritable === false) {
      const err: Error & RouteFailure = new Error(
        '表情库处于只读降级状态（启动时加载失败，未覆盖原文件），本次修改不会落盘',
      );
      err.statusCode = 503;
      throw err;
    }
    setStickerEntries?.(nextEntries);
    saveStickerStoreSafe?.();
  }

  const installingOfficialPacks = new Set();

  return {
    ctx,
    readJsonBodyWithLimit,
    extensionManager,
    readSchedulerSnapshot,
    cfg,
    persistSchedulerSettings,
    log,
    ROOT,
    extensionMarket,
    syncStickerLibrary,
    getStickerEntries,
    USER_STICKERS_DIR,
    persistStickerEntriesStrict,
    readStickerImageBuffer,
    commitStickerEntries,
    removeUserLocalFile,
    scanLocalStickerEntries,
    persistDisabledPacks,
    installingOfficialPacks,
    saveStickerStoreSafe,
    refImageStore,
    clearSelfRefShownSessions,
    extractImageImpl,
  };
}

export type RouteRequest = ReturnType<typeof createRouteState> & {
  req: Request;
  res: Response;
  url: URL;
} & Pick<Tools<Input>, 'sendJson' | 'readBody'>;

export interface ExtensionsAndStickersRoutesInputs {
  readBody: (options?: { maxBytes: number }) => Promise<Input>;
  cfg: Context['cfg'];
  sendJson: Send;
  extensionManager: Context['extensionManager'];
  persistSchedulerSettings: ReturnType<typeof createRouteState>['persistSchedulerSettings'];
  log: (msg: string) => void;
  maybeSyncQqFileBridgeMcp: (targetId?: string) => void;
  url: URL;
  req: Request;
  syncStickerLibrary: Context['syncStickerLibrary'];
  getStickerEntries: Context['getStickerEntries'];
  USER_STICKERS_DIR: Context['USER_STICKERS_DIR'];
  persistStickerEntriesStrict: (nextEntries: Sticker[]) => void;
  readStickerImageBuffer: Context['readStickerImageBuffer'];
  ctx: Context;
  commitStickerEntries: Context['commitStickerEntries'];
  removeUserLocalFile: (entry: Sticker) => boolean;
  scanLocalStickerEntries: Context['scanLocalStickerEntries'];
  persistDisabledPacks: ReturnType<typeof createRouteState>['persistDisabledPacks'];
  installingOfficialPacks: Set<unknown>;
  saveStickerStoreSafe: Context['saveStickerStoreSafe'];
}
