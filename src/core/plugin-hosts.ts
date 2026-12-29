import type { HostOptions, Operation, DispatchOptions, Outcome, PluginManifest } from './plugin-host.js';
type Host = ReturnType<typeof createSandboxedPluginHost>;
type Scope = 'shared' | 'fluidsynth-composer';
type DispatchMethod = 'runCommand' | 'runHook';
type Batch = DispatchOptions & { configs: NonNullable<DispatchOptions['configs']> };
type Group = { host: Host; configs: Batch['configs'] };
type Validate = (manifests: PluginManifest[]) => void;
interface Reload {
  scope?: Scope | null;
  warm?: boolean;
  validate?: Validate | undefined;
  disabledIds?: string[];
}

import path from 'node:path';
import { createSandboxedPluginHost, scanHostExtensions } from './plugin-host.js';

// 专用宿主由主程序分配，插件不能自行申请无限进程。未安装或停用时不启动。
const COMPOSER = 'fluidsynth-composer';

export function hostForEntry(name: string): Scope {
  return String(name).split(path.sep)[0] === COMPOSER ? COMPOSER : 'shared';
}

function createPoolHost(options: HostOptions & { sandboxHomeDir: string; extensionsDir: string }) {
  const createHost = (scope: Scope) =>
    createSandboxedPluginHost(
      scope === 'shared'
        ? {
            ...options,
            ...(options.enforceStrictPermissions === true ? { enforceFsPermission: true } : {}),
          }
        : {
            ...options,
            maxOldSpaceMiB: 1024,
            sandboxHomeDir: path.join(options.sandboxHomeDir, COMPOSER),
          },
    );
  return createHost;
}
function createHostPool(options: HostOptions & { sandboxHomeDir: string; extensionsDir: string }) {
  const createHost = createPoolHost(options);
  let shared = createHost('shared');
  let composer = createHost(COMPOSER);
  let closed = false;
  const staging = new Map<Host, Scope>();
  const retiring = new Map<Scope, { host: Host; drain: Promise<void> }>();
  const active = new Map<Promise<unknown>, Set<Host>>();

  // 跨宿主钩子可能稍后才执行下一段，整个调用期间保留它引用的宿主。
  async function using<T>(hosts: Set<Host>, run: () => Promise<T>) {
    const call = run();
    active.set(call, hosts);
    try {
      return await call;
    } finally {
      active.delete(call);
    }
  }

  function retire(scope: Scope, host: Host) {
    const calls = [...active].filter(([, hosts]) => hosts.has(host)).map(([done]) => done);
    const drain = Promise.allSettled(calls)
      .then(() => host.close())
      .finally(() => retiring.delete(scope));
    retiring.set(scope, { host, drain });
  }

  let routes = new Map<string, Host>();
  let hasComposer = false;
  let composerFailed = false;

  let snapshot: { common: PluginManifest[]; heavy: PluginManifest[] } | undefined;
  let generation = 0;
  function assertCurrent(token: number) {
    if (token !== generation) throw new DOMException('扩展刷新已被替代', 'AbortError');
    if (closed) throw new Error('插件宿主已关闭');
  }
  async function reload(params: Reload = {}) {
    const token = ++generation;
    const { scope, warm, validate } = params;
    if (!warm || !scope || !snapshot) return load(token, params);
    // 每个分组最多保留一代退出中的进程。
    await retiring.get(scope)?.drain;
    assertCurrent(token);
    const candidate = createHost(scope);
    staging.set(candidate, scope);
    try {
      return await load(token, params, candidate, validate);
    } catch (err) {
      await candidate.close();
      throw Object.assign(new Error(err instanceof Error ? err.message : String(err), { cause: err }), {
        retainedHost: true,
      });
    } finally {
      staging.delete(candidate);
    }
  }

  async function load(token: number, params: Reload, candidate?: Host, validate?: Validate) {
    let { scope } = params;
    if (!snapshot) scope = null;
    const nextShared = candidate && scope === 'shared' ? candidate : shared;
    const nextComposer = candidate && scope === COMPOSER ? candidate : composer;
    const entries = await scanHostExtensions(options.extensionsDir);
    assertCurrent(token);
    const optionsFor = (candidates: typeof entries) => ({
      candidates,
      get disabledIds() { return params.disabledIds ?? []; },
    });
    const dedicated = entries.find((entry) => entry.isDirectory && entry.name === COMPOSER);
    const normal = entries.filter((entry) => entry !== dedicated);
    const [common, heavy] = await Promise.all([
      scope === COMPOSER ? (snapshot?.common ?? []) : nextShared.reload(optionsFor(normal)),
      scope === 'shared'
        ? (snapshot?.heavy ?? [])
        : nextComposer.reload(optionsFor(dedicated ? [dedicated] : [])).catch((err) => {
            if (!dedicated) throw err;
            // 编曲插件初始化失败不应导致其他插件无法注册。市场仍可据此回滚。
            return [
              {
                id: COMPOSER,
                name: COMPOSER,
                fileName: COMPOSER,
                loadFailed: true,
                loadError: String(err?.message || err).slice(0, 200),
              },
            ];
          }),
    ]);
    const rank = new Map(entries.map((e, i) => [e.name, i]));
    const order = (m: PluginManifest) => rank.get(m.fileName.split(path.sep)[0] ?? '') ?? entries.length;
    const manifests = [...common, ...heavy].sort((a, b) => order(a) - order(b));
    const isolated = new Set(heavy);
    const next = new Map<string, Host>();
    for (const m of manifests) {
      const host = isolated.has(m) ? nextComposer : nextShared;
      if (next.has(m.id) && next.get(m.id) !== host) throw new Error('插件 ID 跨宿主重复：' + m.id);
      next.set(m.id, host);
    }
    assertCurrent(token);
    if (candidate && scope) {
      const previous = scope === COMPOSER ? (snapshot?.heavy ?? []) : (snapshot?.common ?? []);
      const failed = (scope === COMPOSER ? heavy : common).find(
        (m) => m.loadFailed && !previous.some((old) => old.id === m.id && old.loadFailed),
      );
      if (failed) throw new Error(failed.loadError || '插件加载失败 ' + failed.id);
      validate?.(manifests);
      retire(scope, scope === COMPOSER ? composer : shared);
      shared = nextShared;
      composer = nextComposer;
    }
    routes = next;
    if (scope !== 'shared') hasComposer = Boolean(dedicated);
    snapshot = { common, heavy };
    composerFailed = heavy.some((m) => m.loadFailed);
    return manifests;
  }
  return {
    get routes() {
      return routes;
    },
    get hasComposer() {
      return hasComposer;
    },
    using,
    get shared() {
      return shared;
    },
    options,
    get composer() {
      return composer;
    },
    get composerFailed() {
      return composerFailed;
    },
    staging,
    retiring,
    reload,
    get closed() {
      return closed;
    },
    set closed(value: boolean) {
      closed = value;
    },
  };
}

function createHostDispatcher(store: ReturnType<typeof createHostPool>) {
  const { using, options } = store;

  function target(id: string) {
    const host = store.routes.get(id);
    if (!host) throw new Error('插件未注册：' + id);
    return host;
  }

  async function dispatch(method: DispatchMethod, input: string, opts: Batch): Promise<Outcome> {
    if (!store.hasComposer) return using(new Set([store.shared]), () => store.shared[method](input, opts));
    // 配置已由加载器按注册的钩子或命令筛选。按连续宿主分段，保留 A → B → A 顺序。
    const groups: Group[] = [];
    for (const [id, host] of store.routes) {
      if (!Object.hasOwn(opts.configs, id)) continue;

      let group = groups.at(-1);
      if (group?.host !== host) {
        group = { host, configs: Object.create(null) };
        groups.push(group);
      }
      group.configs[id] = opts.configs[id] ?? {};
    }
    return using(new Set(groups.map((g) => g.host)), () => deliver(groups, method, input, opts));
  }

  async function deliver(
    groups: Group[],
    method: DispatchMethod,
    input: string,
    opts: Batch,
  ): Promise<Outcome> {
    const merged: Required<Pick<Outcome, 'hits' | 'errors' | 'results' | 'timings'>> = {
      hits: [],
      errors: [],
      results: [],
      timings: [],
    };
    const deadline = Date.now() + (opts.timeoutMs || options.callTimeoutMs || 3000);
    for (const { host, configs } of groups) {
      const timeoutMs = deadline - Date.now();
      if (timeoutMs <= 0) break;
      let result;
      try {
        result = await host[method](input, {
          ctx: opts.ctx,
          configs,
          only: true,
          timeoutMs,
          ...(opts.perPluginTimeoutMs && opts.perPluginTimeoutMs > 0
            ? { perPluginTimeoutMs: Math.min(opts.perPluginTimeoutMs, timeoutMs) }
            : {}),
          ...(Object.hasOwn(configs, 'hakimi-heart') ? { heartSnapshot: opts.heartSnapshot } : {}),
          ...(opts.menuCatalog ? { menuCatalog: opts.menuCatalog } : {}),
        });
      } catch (err) {
        options.log?.(
          '[extensions] 插件宿主调用失败：' + String(err instanceof Error ? err.message : err).slice(0, 200),
        );
        // 命令可能已产生副作用，不转交给下一个宿主重试。钩子保留已完成的决策。
        if (method === 'runCommand') break;
        continue;
      }
      merged.hits.push(...result.hits);
      merged.errors.push(...result.errors);
      if (Array.isArray(result.timings)) merged.timings.push(...result.timings);
      if (method === 'runCommand' && (result.handled || result.matched)) return { ...result, ...merged };
      if (result.results) merged.results.push(...result.results);
    }
    return merged;
  }
  return { target, dispatch };
}

export function createPluginHosts(options: HostOptions & { sandboxHomeDir: string; extensionsDir: string }) {
  const store = createHostPool(options);
  const hostDispatcher = createHostDispatcher(store);
  const { staging, retiring, using, reload } = store;
  const { target, dispatch } = hostDispatcher;

  function diagnostics() {
    const hosts = (store.hasComposer ? [store.shared, store.composer] : [store.shared]).map((host) => {
      const { plugins, ...stats } = host.diagnostics();
      if (host === store.composer && store.composerFailed) stats.state = 'failed';
      return {
        ...stats,
        plugins,
        pid: host.getChildPid(),
        name: host === store.shared ? 'shared' : COMPOSER,
      };
    });
    const sum = (field: 'recoveries' | 'timeouts' | 'failures' | 'pending') =>
      hosts.reduce((n, h) => n + h[field], 0);
    const state = ['failed', 'backoff', 'offline', 'recovering', 'ready', 'idle', 'closed'].find((key) =>
      hosts.some((h) => h.state === key),
    );
    return {
      state,
      preparing: staging.size,
      draining: retiring.size,
      recoveries: sum('recoveries'),
      timeouts: sum('timeouts'),
      failures: sum('failures'),
      pending: sum('pending'),
      plugins: hosts.flatMap((h) => h.plugins),
      hosts: hosts.map(({ plugins, ...stats }) => stats),
    };
  }

  function invoke<T>(id: string, run: (host: Host) => Promise<T>) {
    const host = target(id);
    return using(new Set([host]), () => run(host));
  }

  return {
    reload,
    diagnostics,
    getChildPid: () => store.shared.getChildPid() || store.composer.getChildPid(),
    close: () => {
      store.closed = true;
      return Promise.all(
        [store.shared, store.composer, ...staging.keys(), ...[...retiring.values()].map((r) => r.host)].map(
          (host) => host.close(),
        ),
      );
    },
    runHook: (name: string, opts: Batch) => dispatch('runHook', name, opts),
    runCommand: (text: string, opts: Batch) => dispatch('runCommand', text, opts),
    runConfigChange: (id: string, opts: Operation) => invoke(id, (h) => h.runConfigChange(id, opts)),
    testCommand: (id: string, text: string, opts: Operation) =>
      invoke(id, (h) => h.testCommand(id, text, opts)),
    runAction: (id: string, action: string, opts: Operation) =>
      invoke(id, (h) => h.runAction(id, action, opts)),
    getSetupGuide: (id: string, opts: Operation) => invoke(id, (h) => h.getSetupGuide(id, opts)),
    observeMessage: (id: string, ctx: Record<string, unknown>, config: Record<string, unknown>) =>
      invoke(id, (h) => h.observeMessage(id, ctx, config)),
  };
}
