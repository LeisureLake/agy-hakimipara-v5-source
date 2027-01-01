import type { normalizeSettingField } from '../extensions/manifest-utils.js';
export type RecordMap = Record<string, unknown>;
export interface SandboxOptions {
  workerPath?: string;
  extensionsDir?: string;
  sandboxHomeDir?: string;
  extraReadDirs?: string[];
  extraWriteDirs?: string[];
  allowChildProcess?: boolean;
  allowWorker?: boolean;
}
export interface HostOptions extends SandboxOptions {
  callTimeoutMs?: number;
  enforceFsPermission?: boolean;
  enforceStrictPermissions?: boolean;
  maxOldSpaceMiB?: number;
  nodeExecPath?: string;
  baseEnv?: NodeJS.ProcessEnv;
  fetchImpl?: typeof fetch;
  downloadConnectTimeoutMs?: number;
  downloadChunkIdleTimeoutMs?: number;
  getGroupMemberName?: ((session: string, uid: string) => unknown) | null;
  getGroupMembers?: ((session: string) => unknown) | null;
  sendGroupImage?: ((session: string, base64: string) => Promise<boolean> | boolean) | null;
  log?: (message: string) => void;
}
export interface PluginManifest {
  id: string;
  name: string;
  fileName: string;
  loadFailed: boolean;
  loadError?: string;
  skippedDisabled?: boolean;
  version?: string;
  description?: string;
  author?: string;
  license?: string;
  homepage?: string;
  api?: number;
  module?: string;
  capsuleId?: string;
  capsuleLabel?: string;
  tags?: string[];
  capabilities?: string[];
  hostAccess?: string[] | undefined;
  source?: string;
  marketSource?: RecordMap | null;
  isDirectory?: boolean;
  dirPath?: string;
  filePath?: string;
  commands?: Array<{ trigger: string; description: string }>;
  commandTriggers?: string[];
  hooks?: string[];
  observeMessages?: boolean;
  settings?: NonNullable<ReturnType<typeof normalizeSettingField>>[];
  defaultConfig?: RecordMap;
  actions?: Array<{
    id: string;
    label: string;
    description: string;
    hidden?: boolean;
    timeoutMs?: number;
  }>;
  hasSetupGuide?: boolean;
  hasOnConfigChange?: boolean;
  menuAliases?: string[];
  menuCommands?: RecordMap[];
  menuGroup?: string;
  needsMenuCatalog?: boolean;
}
export interface Plan extends RpcInput {
  extensionsDir: string;
  disabledIds: string[];
  allowedNames: string[];
}
export interface Timing {
  pluginId: string;
  ms: number;
  failed?: boolean;
  timedOut?: boolean;
}
export interface WorkerMsg {
  id: number;
  hostCallId?: string | number;
  hostMethod?: string;
  params?: RecordMap;
  resources?: { rss: number; cpuMs: number };
  timings?: Timing[];
  ok?: boolean;
  result?: unknown;
  error?: string;
}
export interface DispatchOptions {
  ctx?: RecordMap | undefined;
  configs?: Record<string, RecordMap>;
  heartSnapshot?: unknown;
  menuCatalog?: unknown;
  disabledIds?: string[];
  only?: boolean;
  timeoutMs?: number;
  perPluginTimeoutMs?: number;
}
export interface Operation {
  ctx?: RecordMap;
  config?: RecordMap;
  payload?: RecordMap;
  menuCatalog?: unknown;
  timeoutMs?: number;
}
export interface Outcome {
  hits: string[];
  errors: { pluginId: string; error: string; command?: string; timedOut?: boolean }[];
  results?: { pluginId: string; output: unknown }[];
  timings?: Timing[];
  matched?: boolean;
  handled?: boolean;
  pluginId?: string;
  extensionId?: string;
  reply?: string;
  recordToHistory?: boolean;
  recordUserMessage?: boolean;
  historySummary?: string;
  hostRequest?: unknown;
}
export interface Management {
  ok: boolean;
  status?: number;
  error?: string;
  result?: unknown;
  rawResult?: unknown;
  reply?: string;
  command?: string;
  handled?: boolean;
  guide?: unknown;
  hasSetupGuide?: boolean;
}
export interface MethodMap {
  load: PluginManifest[];
  ping: { pid: number; envKeys: string[] };
  runCommand: Outcome;
  runHook: Outcome;
  runAction: Management;
  getSetupGuide: Management;
  testCommand: Management;
  runConfigChange: Management;
  observeMessage: string;
}
export interface Pending {
  resolve: (value: unknown) => void;
  reject: (reason: Error) => void;
  timer: NodeJS.Timeout;
  leasedGroupKey: string;
}
export interface RpcInput {
  ctx?: RecordMap;
  actionId?: string;
  [key: string]: unknown;
}
