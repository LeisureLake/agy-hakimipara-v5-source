import { fallbackChannel } from '../runtime-error-telemetry.js';
import fs from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, resolve, relative, isAbsolute, sep } from 'node:path';
import { resolveGeminiRootDirsAsync } from '../client-ls/transcript-and-trajectory.js';
import { performance } from 'node:perf_hooks';
import { loadMonitor } from '../load-monitor.js';
import type { Endpoint, QuotaResponse } from '../client-ls/model-catalog-and-bootstrap-contracts.js';

type Fields = Record<string, unknown>;
type ClientConfig = { address: string; lsVersion?: string; product?: string };
export type AuthorizedHost = ClientConfig & { fetchImpl: typeof fetch };
export type HostSelection = AuthorizedHost | readonly AuthorizedHost[] | null;
type Host = { endpoint: Endpoint; request: typeof fetch };
type ReadCache = {
  lookup(text: string): QuotaResponse | undefined;
  retain(text: string, bytes: number, parsed: QuotaResponse): void;
};
const service = 'exa.language_server_pb.LanguageServerService/';
const conversations = 'product.v1.ConversationService/';
const methods = new Set([
  ...[
    'GetWorkspaceInfos',
    'GetUserStatus',
    'GetMcpServerStates',
    'RefreshMcpServers',
    'GetCascadeModelConfigData',
    'RetrieveUserQuotaSummary',
    'GetCascadeTrajectory',
    'StartCascade',
    'SendUserCascadeMessage',
    'CancelCascadeInvocation',
    'UpdateConversationAnnotations',
    'DeleteCascadeTrajectory',
  ].map((m) => service + m),
  ...['CreateConversation', 'GetConversation', 'UpdateConversation'].map((m) => conversations + m),
]);
const isObject = (v: unknown): v is Fields => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const MAX_BODY_BYTES = 4 * 1024 * 1024;
const CACHE_BYTES = 16 * 1024 * 1024;
let retainedBytes = 0;
let adapterSequence = 0;

class HostRpcError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'HostRpcError';
  }
}
export function missingClientLsHost() {
  return new HostRpcError(
    '独立构建没有可用的本地客户端授权。请由桌面宿主提供本地服务地址及授权，或选择 CLI 模式。',
    'client_ls_host_unavailable',
    503,
  );
}
function normalizeAddress(address: string) {
  const match = /^(127\.0\.0\.1|localhost|\[::1\]|):(\d{1,5})$/i.exec(address.trim());
  const port = Number(match?.[2]);
  if (!match || port < 1 || port > 65535)
    throw new HostRpcError('仅允许本机客户端地址和有效端口。', 'invalid_client_ls_address', 400);
  const host = match[1] === '[::1]' ? '[::1]' : '127.0.0.1';
  return host + ':' + port;
}

// Preserve window labels from an explicitly supplied profile for a custom transport.
// These labels can only be dispatched via client-ls:, never by the HTTP transport.
type WindowLabel = { address: string; stamp: number; path: string; identity: import('node:fs').BigIntStats };
async function profileLabels(home: string) {
  const labels = new Map<string, WindowLabel>();
  for (const root of await resolveGeminiRootDirsAsync(home, { includeEnv: false })) {
    const dir = join(root, 'antigravity', 'daemon');
    try {
      if (!(await fs.lstat(dir)).isDirectory()) continue;
      for (const file of await fs.readdir(dir, { withFileTypes: true })) {
        if (!file.isFile()) continue;
        const match = /^hub_(\d{1,5})\.json$/.exec(file.name);
        if (!match) continue;
        const id = Number(match[1]);
        if (!id || id > 65535) continue;
        const identity = await fs.lstat(join(dir, file.name), { bigint: true }).catch(cause => {
          if (cause?.code !== 'ENOENT') fallbackChannel.publish('v5.host-rpc:lookup:profileLabels.file', cause);
          return undefined;
        });
        if (!identity?.isFile()) continue;
        const key = '127.0.0.1:' + id;
        const stamp = Number(identity.mtimeNs) / 1e6;
        if (stamp > (labels.get(key)?.stamp ?? -Infinity))
          labels.set(key, { address: key, stamp, path: join(dir, file.name), identity });
      }
    } catch (cause) {
      /* A missing profile can still use a caller-supplied single transport. */

      if ((cause as NodeJS.ErrnoException)?.code !== 'ENOENT') {
        fallbackChannel.publish('v5.host-rpc:lookup:profileLabels.directory', cause);
      }
    }
  }
  return [...labels.values()].sort((a, b) => b.stamp - a.stamp);
}

function inside(root: string, file: string) {
  const path = relative(root, file);
  return !isAbsolute(path) && path !== '..' && !path.startsWith('..' + sep);
}

// Keep the size limit and file identity valid across asynchronous discovery.
async function readProfileMetadata(path: string, expected: WindowLabel['identity']): Promise<unknown> {
  if (expected.nlink !== 1n || expected.size > 16384n) return;
  const handle = await fs.open(path, 'r');
  try {
    const actual = await handle.stat({ bigint: true });
    if (actual.dev !== expected.dev || actual.ino !== expected.ino || actual.nlink !== 1n ||
        actual.ctimeNs !== expected.ctimeNs || actual.size !== expected.size) return;
    const bytes = Buffer.alloc(Number(actual.size));
    const { bytesRead } = await handle.read(bytes, 0, bytes.length, 0);
    if (bytesRead !== bytes.length || (await handle.stat({ bigint: true })).ctimeNs !== actual.ctimeNs) return;
    return JSON.parse(bytes.toString('utf8'));
  } finally {
    await handle.close();
  }
}

// Only a custom transport with its own profile can supply legacy version metadata.
// Never open the desktop profile, follow links outside that profile, or expose other fields.
async function customProfileVersion(home: string, { path: file, identity }: WindowLabel) {
  try {
    const custom = await fs.realpath(home);
    const desktop = await fs.realpath(homedir());
    if (!relative(desktop, custom)) return;
    const path = await fs.realpath(file);
    if (!inside(custom, path) || inside(join(desktop, '.gemini'), path)) return;
    const configured = process.env.ANTIGRAVITY_GEMINI_DIR;
    if (configured && inside(resolve(configured), path)) return;
    const payload = await readProfileMetadata(path, identity);
    if (!isObject(payload)) return;
    const value = payload.lsVersion ?? payload.version ?? payload.ideVersion;
    if (typeof value === 'string' && /^\d+\.\d+(?:\.\d+)?(?:[-+][\w.-]+)?$/.test(value)) return value;
  } catch {
    // Invalid or unreadable metadata is an unknown version. Never log file contents.
    return;
  }
}
type ProfileChoice = { home: string; until: number; result: Promise<Endpoint | null> };
export function createHostRpc(initial: HostSelection = null) {
  let connections: readonly Host[] = [];
  const choices = new WeakMap<Host, ProfileChoice>();
  const owner = new WeakMap<Endpoint, Host>();
  // Cache failures per authorized transport, never across host changes.
  let probes = new WeakMap<Host, { pending?: Promise<Endpoint | null>; retryAt: number }>();
  let injected = new WeakMap<typeof fetch, Host>();
  function adapter(request?: typeof fetch) {
    if (!request || request === globalThis.fetch || connections.length) return null;
    let host = injected.get(request);
    if (!host) {
      host = {
        request,
        endpoint: Object.freeze({
          address: 'adapter-' + ++adapterSequence + '.invalid',
          source: 'injected-transport',
        }),
      };
      injected.set(request, host);
    }
    return host;
  }
  function setClientLsHost(selection: HostSelection) {
    injected = new WeakMap();
    probes = new WeakMap();
    connections = [];
    const hosts: readonly AuthorizedHost[] = !selection
      ? []
      : 'fetchImpl' in selection
        ? [selection]
        : selection;
    const addresses = new Set<string>();
    connections = hosts.map((host) => {
      if (typeof host.fetchImpl !== 'function') throw missingClientLsHost();
      const address = normalizeAddress(host.address);
      if (addresses.has(address))
        throw new HostRpcError('Duplicate local client address', 'invalid_client_ls_address', 400);
      addresses.add(address);
      const endpoint: Endpoint = Object.freeze({
        address,
        source: 'explicit-host',
        ...(host.lsVersion ? { lsVersion: host.lsVersion } : {}),
        ...(host.product ? { product: host.product } : {}),
      });
      return { endpoint, request: host.fetchImpl };
    });
  }
  setClientLsHost(initial);
  function requireHost(ep: Endpoint) {
    if (!connections.length) throw missingClientLsHost();
    const connection = connections.find((host) => host.endpoint === ep);
    if (!connection)
      throw new HostRpcError('本机客户端授权已变更，请重新建立连接。', 'client_ls_host_changed', 403);
    return connection;
  }

  const dispatch = createDispatcher(adapter, requireHost, owner, () => injected);
  const discoverClientLanguageServer = createDiscovery(
    adapter,
    dispatch,
    owner,
    choices,
    () => connections,
    () => injected,
    () => probes,
  );
  const createTrajectoryProbe = createTrajectoryReader(dispatch);
  async function callClientLsRpc(
    ep: Endpoint,
    method: string,
    body: Fields = {},
    timeout = 15000,
    fetcher?: typeof fetch,
  ) {
    return dispatch(ep, method, body, timeout, fetcher);
  }
  return { setClientLsHost, callClientLsRpc, discoverClientLanguageServer, createTrajectoryProbe };
}
type Adapter = (request?: typeof fetch) => Host | null;
function createDispatcher(
  adapter: Adapter,
  requireHost: (ep: Endpoint) => Host,
  owner: WeakMap<Endpoint, Host>,
  getInjected: () => WeakMap<typeof fetch, Host>,
) {
  return async function dispatch(
    ep: Endpoint,
    method: string,
    body: Fields,
    timeout: number,
    request?: typeof fetch,
    cache?: ReadCache,
  ): Promise<QuotaResponse> {
    const explicit = adapter(request);
    const host = explicit ?? requireHost(ep);
    // A private scheme confines injected, endpoint-free transports to the supplied callback.
    // A callback forwarding to native fetch cannot dial a guessed server.
    let origin = 'http://' + host.endpoint.address;
    if (explicit) {
      if (ep === explicit.endpoint || owner.get(ep) === explicit) origin = 'client-ls://' + ep.address;
      else {
        if (ep.source === 'explicit-host' || ep.source === 'injected-transport')
          throw new HostRpcError('Stale client endpoint', 'client_ls_host_changed', 403);
        // The offline adapter is virtual and only reachable through an injected transport.
        const local = ep.address === 'offline' ? 'offline.invalid' : /^(?:[A-Za-z0-9-]+\.)+invalid$/.test(ep.address)
          ? ep.address
          : normalizeAddress(ep.address);
        origin = 'client-ls://' + local;
      }
    }
    if (explicit && method.startsWith('service/')) method = service + method.slice('service/'.length);
    if (!methods.has(method) && !(explicit && method === conversations + 'ListConversations'))
      throw new HostRpcError('该客户端 RPC 方法不可用。', 'invalid_client_ls_method', 400);

    const timeoutMs =
      Number.isFinite(timeout) && timeout > 0
        ? Math.min(2147483647, Math.max(1, Math.round(timeout)))
        : 15000;
    const signal = AbortSignal.timeout(timeoutMs);
    const response = await host.request(origin + '/' + method, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Connect-Protocol-Version': '1' },
      redirect: 'error',
      signal,
      body: JSON.stringify(body, (_key, value: unknown) =>
        typeof value === 'string' ? value.toWellFormed() : value,
      ),
    });
    signal.throwIfAborted();
    const text = await response.text();
    signal.throwIfAborted();
    if (explicit) {
      if (getInjected().get(explicit.request) !== explicit)
        throw new HostRpcError('Client adapter revoked', 'client_ls_host_changed', 403);
    } else requireHost(ep);
    const contentType = String(response.headers?.get?.('content-type') || '').toLowerCase();
    if (!response.ok) {
      let message = 'Client LS RPC ' + method + ' failed (' + response.status + ')';
      let code = 'client_ls_rpc_error';
      if (response.status !== 401 && response.status !== 403 && !contentType.includes('text/html')) {
        try {
          const failed: unknown = JSON.parse(text);
          if (isObject(failed)) {
            const detail = isObject(failed.error) ? failed.error : failed;
            if (typeof detail.message === 'string') message += ': ' + detail.message.slice(0, 2048);
            if (typeof detail.code === 'string') code = detail.code;
          }
        } catch (cause) {
          fallbackChannel.publish('v5.host-rpc:lookup:dispatch.parse', cause);
        }
      }
      throw new HostRpcError(message, code, response.status);
    }
    const invalid = () =>
      new HostRpcError(
        'Client LS RPC ' + method + ' returned an invalid JSON payload',
        'invalid_ls_payload',
        502,
      );
    if (contentType.includes('text/html') || response.redirected) throw invalid();
    const trajectory = method === service + 'GetCascadeTrajectory';
    let parseStart = 0;
    let bytes = 0;
    if (trajectory) {
      bytes = Buffer.byteLength(text);
      loadMonitor.sample('trajectoryBytes', bytes);
      const hit = cache?.lookup(text);
      if (hit) {
        loadMonitor.trajectory(true);
        return hit;
      }
      parseStart = performance.now();
    }
    let parsed: unknown;
    try {
      parsed = text.trim() ? JSON.parse(text) : {};
    } catch {
      throw invalid();
    }
    if (!isObject(parsed)) throw invalid();
    if (trajectory) {
      loadMonitor.sample('trajectoryParseMs', performance.now() - parseStart);
      loadMonitor.trajectory(false);
      cache?.retain(text, bytes, parsed);
    }
    return parsed;
  };
}
type Dispatcher = ReturnType<typeof createDispatcher>;
function createDiscovery(
  adapter: Adapter,
  dispatch: Dispatcher,
  owner: WeakMap<Endpoint, Host>,
  choices: WeakMap<Host, ProfileChoice>,
  getConnections: () => readonly Host[],
  getInjected: () => WeakMap<typeof fetch, Host>,
  getProbes: () => WeakMap<Host, { pending?: Promise<Endpoint | null>; retryAt: number }>,
) {
  async function discoverClientLanguageServer(
    options: { force?: boolean; fetchImpl?: typeof fetch; homeDir?: string } = {},
  ) {
    const hosts = getConnections();
    const explicit = hosts.length ? null : adapter(options.fetchImpl);
    if (explicit && options.homeDir) {
      const home = resolve(options.homeDir);
      const cached = choices.get(explicit);
      if (
        cached?.home === home &&
        (cached.until === Infinity || (!options.force && cached.until > performance.now()))
      )
        return cached.result;
      // Register the pending discovery before any file I/O settles. A missing
      // profile must be retried next time, even when the adapter itself worked.
      const choice: ProfileChoice = {
        home, until: Infinity,
        result: profileLabels(home).then(async labels => {
          if (getInjected().get(explicit.request) !== explicit) return null;
          if (labels.length) {
            const endpoint = await chooseProfile(explicit, home, labels);
            // A labelled but unreachable client also has a 1.5s cooldown.
            choice.until = performance.now() + 1500;
            return endpoint;
          }
          const endpoint = await probe(explicit, !!options.force);
          return getConnections() === hosts ? endpoint : null;
        }),
      };
      choices.set(explicit, choice);
      try {
        return await choice.result;
      } finally {
        if (choice.until === Infinity && choices.get(explicit) === choice) choices.delete(explicit);
      }
    }
    const candidates = explicit ? [explicit] : hosts;
    const pending = candidates.map((host) => probe(host, !!options.force));
    for (const result of pending) {
      const endpoint = await result;
      if (getConnections() !== hosts) return null;
      if (endpoint) return endpoint;
    }
    return null;
  }
  async function chooseProfile(host: Host, home: string, labels: WindowLabel[]) {
    // As in 4.9.10, only consult older batches if every workspace in this batch failed.
    const parallel = 4;
    for (let i = 0; i < labels.length; i += parallel) {
      const batch = labels.slice(i, i + parallel);
      // Reserve a slot for the listing RPC. Probe the fourth window only
      // when the first three cannot establish a preferred endpoint.
      const initial = batch.slice(0, 3);
      const reserve = batch[3];
      // Metadata reads can complete in any order. Preserve the original RPC
      // preference and dispatch order, including the reserved fourth workspace.
      const versions = await Promise.all(initial.map(label => customProfileVersion(home, label)));
      const workspace = async (label: WindowLabel, index = initial.length) => {
        const { address } = label;
        const lsVersion = index < initial.length ? versions[index] : await customProfileVersion(home, label);
        if (getInjected().get(host.request) !== host) return null;
        const endpoint = Object.freeze({ address, source: 'injected-transport', ...(lsVersion ? { lsVersion } : {}) });
        owner.set(endpoint, host);
        return validateWorkspace(endpoint, host.request, 1200);
      };
      let live = 0, remaining = initial.length;
      let ready!: () => void;
      const enough = new Promise<void>((resolve) => { ready = resolve; });
      const checks = initial.map(async (label, index) => {
        const validated = await workspace(label, index);
        if (validated) live++;
        remaining--;
        if (live === 2 || !remaining) ready();
        return validated;
      });
      await enough;
      if (getInjected().get(host.request) !== host) return null;
      if (reserve && live < 2) {
        const extra = await workspace(reserve);
        if (extra) live++;
        checks.push(Promise.resolve(extra));
      }
      let fallback: Endpoint | null = null;
      for (let index = 0; index < batch.length; index++) {
        const ep = await (checks[index] ?? workspace(batch[index]!));
        if (getInjected().get(host.request) !== host) return null;
        if (!ep) continue;
        if (live === 1) return ep;
        fallback ??= ep;
        try {
          const list = await dispatch(ep, conversations + 'ListConversations', { pageSize: 1 }, 1200, host.request);
          if (getInjected().get(host.request) !== host) return null;
          if (Array.isArray(list.conversations)) return ep;
        } catch {
          // A workspace-only client is a fallback when no candidate has a working listing API.
          if (getInjected().get(host.request) !== host) return null;
        }
      }
      if (fallback) return fallback;
    }
    return null;
  }
  function probe(host: Host, force: boolean): Promise<Endpoint | null> {
    const state = getProbes().get(host) ?? { retryAt: 0 };
    if (state.pending) return state.pending;
    if (!force && performance.now() < state.retryAt) return Promise.resolve(null);
    getProbes().set(host, state);
    state.pending = validateWorkspace(host.endpoint, host.request).then((endpoint) => {
      state.retryAt = endpoint ? 0 : performance.now() + 1500;
      delete state.pending;
      return endpoint;
    });
    return state.pending;
  }
  async function validateWorkspace(ep: Endpoint, request: typeof fetch, timeout = 4000) {
    try {
      const workspace = await dispatch(ep, service + 'GetWorkspaceInfos', {}, timeout, request);
      if (
        Object.hasOwn(workspace, 'raw') ||
        !(
          Array.isArray(workspace.workspaceInfos) ||
          typeof workspace.homeDirPath === 'string' ||
          typeof workspace.homeDirUri === 'string' ||
          typeof workspace.geminiDirUri === 'string'
        )
      )
        return null;
      return ep;
    } catch {
      return null;
    }
  }
  return discoverClientLanguageServer;
}
function createTrajectoryReader(dispatch: Dispatcher) {
  return function createTrajectoryProbe(
    ep: Endpoint,
    convId: string,
    fetchImpl: typeof fetch = fetch,
    enabled = true,
  ) {
    let entry: { text: string; bytes: number; parsed: QuotaResponse } | null = null;
    let hits = 0,
      generation = 0,
      closed = false;
    const clear = () => {
      retainedBytes -= entry?.bytes ?? 0;
      entry = null;
    };
    return {
      get hits() {
        return hits;
      },
      close() {
        closed = true;
        generation++;
        clear();
      },
      async read() {
        const ticket = ++generation;
        const active = () => enabled && !closed && generation === ticket;
        try {
          return await dispatch(
            ep,
            service + 'GetCascadeTrajectory',
            { cascadeId: convId },
            6000,
            fetchImpl,
            {
              lookup(text) {
                if (active() && entry?.text === text) {
                  hits++;
                  return entry.parsed;
                }
              },
              retain(text, bytes, parsed) {
                if (!active()) return;
                clear();
                if (
                  bytes >= 65536 &&
                  bytes <= MAX_BODY_BYTES &&
                  retainedBytes + bytes <= CACHE_BYTES &&
                  Array.isArray(parsed.trajectory?.steps)
                ) {
                  entry = { text, bytes, parsed };
                  retainedBytes += bytes;
                }
              },
            },
          );
        } catch (error) {
          if (generation === ticket) clear();
          throw error;
        }
      },
    };
  };
}
// These values must be passed explicitly by the launching host. Never discover or persist them.
export function fromHostEnvironment(env: NodeJS.ProcessEnv): AuthorizedHost | null {
  const address = env.ANTIGRAVITY_LS_ADDRESS;
  const csrf = env.ANTIGRAVITY_CSRF_TOKEN;
  if (!address || !csrf || !csrf.trim() || /[\r\n]/.test(csrf)) return null;
  const local = normalizeAddress(address);
  const origin = 'http://' + local;
  const request: typeof fetch = async (url, init) => {
    if (
      typeof url !== 'string' ||
      !url.startsWith(origin + '/') ||
      !methods.has(url.slice(origin.length + 1))
    )
      throw missingClientLsHost();
    const headers = new Headers(init?.headers);
    headers.set('x-codeium-csrf-token', csrf);
    return fetch(url, { ...init, headers, redirect: 'error' });
  };
  return { address: local, fetchImpl: request };
}
