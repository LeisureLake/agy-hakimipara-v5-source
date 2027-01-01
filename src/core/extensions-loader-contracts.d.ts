import type fs from 'node:fs';
import type { GroupReaders, Plugin, Selection, ExtensionContext, formatExtensionRegistryEntry } from './extensions/loader-helpers.js';
import type { buildMenuCatalogFromRegistry } from './extensions/menu-metadata.js';
import type { createReplySubscriptions, verifiedOwnerInput } from './extensions/reply-subscriptions.js';
import type { createPluginHosts, hostForEntry } from './plugin-hosts.js';
import type { syncQuotaSenseSnapshots as defaultSyncQuotaSenseSnapshots } from './quota-sense-sync.js';
import type { PluginManifest } from './plugin-host.js';

export type Data = Record<string, unknown>;

export type Source = Parameters<typeof verifiedOwnerInput>[1];

export type Scope = ReturnType<typeof hostForEntry> | null;

export type Validate = (manifests: PluginManifest[]) => void;

export interface RunOptions {
  tickAllowlist?: string[];
  onlyPluginIds?: string[] | null;
  excludePluginIds?: string[] | null;
  skipObservers?: boolean;
  skipIncomingSubscription?: boolean;
  heartSnapshot?: unknown;
  heartOnly?: boolean;
  replySource?: Source;
  admitEpoch?: number;
  extensionId?: string;
}

export interface ReloadOptions {
  changedEntry?: string | null | undefined;
  warm?: boolean;
  validate?: Validate;
}

export type Field = 'hooks' | 'commands';
export interface ManagerOptions extends GroupReaders {
  extensionsDir?: string;
  stateDir?: string;
  sandboxHomeDir?: string;
  sandbox?: boolean;
  baseEnv?: NodeJS.ProcessEnv;
  watchImpl?: typeof fs.watch;
  watchRetryBaseMs?: number;
  quotaSyncFn?: typeof defaultSyncQuotaSenseSnapshots;
  getCfg?:
    | (() => NonNullable<Parameters<typeof buildMenuCatalogFromRegistry>[2]> & {
        consolePort?: number;
        port?: number;
      })
    | null;
  sendGroupImage?: ((session: string, base64: string) => Promise<boolean> | boolean) | null;
  log?: (text: string) => void;
}

/** Shared state owned by one extension manager instance. */
export interface ExtensionBase {
  services: ReturnType<typeof import('./v5/plugin-services.js').createPluginServices>;
  extDir: string;
  stateDir: string;
  resolvedSandboxHome: string;
  useSandbox: boolean;
  registry: Map<string, Plugin>;
  disabledIds: Set<string>;
  configsById: Map<string, Data>;
  pendingReloads: Map<Promise<unknown>, Scope>;
  lifecycle: { reloadChain: Promise<unknown>; servingBarrier: Promise<unknown>; closed: boolean };
  sandboxHost: ReturnType<typeof createPluginHosts> | null;
  groupReaders: Required<GroupReaders>;
  getCfg: Required<ManagerOptions>['getCfg'];
  quotaSyncFn: typeof defaultSyncQuotaSenseSnapshots;
  watchImpl: typeof fs.watch;
  watchRetryBaseMs: number;
  log(text: string): void;
  ensureDirAndTemplate(): void;
  loadDisabledState(): void;
  saveDisabledState(): boolean;
  loadConfigStore(): void;
  saveConfigStore(): boolean;
  getConfig(id: string, options?: { maskSecrets?: boolean | undefined }): Data;
  getSecretConfiguredMap(id: string): Data;
  getMatchingConfigs(field: Field, name: string, selected?: Selection): Record<string, Data>;
  list(): ReturnType<typeof formatExtensionRegistryEntry>[];
  getMenuCatalog(): ReturnType<typeof buildMenuCatalogFromRegistry>;
  hasMatchingMenuConsumer(field: Field, name: string, selected?: Selection): boolean;
  waitForPlugin(id: string): Promise<unknown> | undefined;
}

export interface ExtensionServices extends ExtensionBase {
  subscriptions: ReturnType<typeof createReplySubscriptions>;
  observations: {
    discardObservations(id: string): void;
    enqueueObservations(ctx: ExtensionContext): void;
    trackWait<T>(stage: string, fn: () => Promise<T>): Promise<T>;
  };
}
