type MarketRequest = { force: boolean; installed: unknown; scheduler: unknown; promise?: Promise<void> };
type MarketChange = { id: string; name?: string; message?: string };
type MarketResponse = {
  list?: MarketItem[];
  localExtensions?: MarketItem[];
  ok: boolean;
  id?: string;
  needOverwrite?: boolean;
  undeclaredCapabilities?: string[];
  message?: string;
  error?: string;
  name?: string;
  version?: string;
  approvalId?: string;
  needConfirm?: boolean;
  capabilityDetails?: MarketCapability[];
  extensions?: ExtensionTableItem[];
  sourceInfo?: MarketSource;
  stats?: PluginStats & { hookDiagnostics?: HookRow[] };
  updatesCount?: number;
  modulesMeta?: MarketModule[];
  byModuleCounts?: Record<string, { total: number }>;
  revoked?: { id: string; name: string; reason: string; version?: string }[];
  scheduler?: MarketScheduler | undefined;
  updated?: MarketChange[];
  failed?: MarketChange[];
  skipped?: MarketChange[];
  progress?: {
    batch?: { index: number; total: number };
    id: string;
    name?: string;
    stage: 'index' | 'install' | 'download' | 'start';
    total: number;
    received: number;
  };
};
type MarketPostPath =
  | '/api/extensions/market/install-local'
  | '/api/extensions/market/install'
  | '/api/extensions/market/update-all'
  | '/api/extensions/market/remove';
interface Window {
  __extSchedulerState?: MarketScheduler;
  syncInstalledExtensionsData?: (snapshot?: ExtensionTableSnapshot) => void;
}

function refreshExtensionMarket({ force = false } = {}) {
  const pending = getMarketView().request;
  if (pending && pending.installed === __lastExtensionsPayload && (!force || pending.force)) {
    return pending.promise;
  }
  const request: MarketRequest = {
    force,
    installed: __lastExtensionsPayload,
    scheduler: window.__extSchedulerState,
  };
  getMarketView().request = request;
  request.promise = readMarketSnapshot(request);
  return request.promise;
}

async function readMarketSnapshot(request: MarketRequest) {
  try {
    let r = await api(request.force ? '/api/extensions/market/list?force=1' : '/api/extensions/market/list');
    if (getMarketView().request !== request) return;
    // Refresh installed flags once if a local change raced the catalog read.
    if (request.installed !== __lastExtensionsPayload) {
      request.installed = __lastExtensionsPayload;
      r = await api('/api/extensions/market/list');
      if (getMarketView().request !== request) return;
    }
    if (r?.ok) {
      marketLoadError = '';
      marketState = r;
      if (Array.isArray(r.extensions) && request.installed === __lastExtensionsPayload) {
        const snapshot =
          request.scheduler === window.__extSchedulerState ? r : { ...r, scheduler: window.__extSchedulerState };
        window.syncInstalledExtensionsData?.(snapshot);
      }
      updateSidebarMarketBadge();
    } else {
      marketLoadError = r?.error || '读取插件商店失败';
    }
  } catch (err) {
    if (getMarketView().request === request)
      marketLoadError = (err as { message?: string } | null)?.message || String(err);
  } finally {
    if (getMarketView().request === request) {
      getMarketView().request = null;
      if (typeof currentConsolePage === 'string' && currentConsolePage === 'market') renderMarketPage();
    }
  }
}

function refreshAfterMarketChange(result: MarketResponse, changedIds: string[] = [], { force = false } = {}) {
  getMarketView().request = null;
  invalidateMarketPanels(changedIds, force);
  for (const id of changedIds) extGuideCache.delete(id);
  if (Array.isArray(result?.extensions) && typeof renderExtensionsTable === 'function') {
    renderExtensionsTable(result);
  }
  return refreshExtensionMarket({ force });
}

async function postMarketWithProgress(path: MarketPostPath, body: Record<string, unknown>) {
  const wrap = document.getElementById('marketProgressWrap');
  const textEl = document.getElementById('marketProgressText');
  const pctEl = document.getElementById('marketProgressPct');
  const fillEl = document.getElementById('marketProgressFill');
  if (textEl) textEl.textContent = '准备中…';
  if (pctEl) pctEl.textContent = '0%';
  if (fillEl) fillEl.style.width = '0%';
  if (wrap) wrap.hidden = false;

  let active = true;
  let timer: number;
  const tick = async () => {
    if (!active) return;
    try {
      const r = await api('/api/extensions/market/progress');
      const p = r?.progress;
      if (!active || !p) return;
      const stageMap = { index: '校验索引', download: '下载安装包', install: '校验并解压', start: '热加载插件' };
      const batchTxt = p.batch ? `(${p.batch.index}/${p.batch.total}) ` : '';
      let pct = p.stage === 'index' ? 15 : p.stage === 'install' ? 75 : p.stage === 'start' ? 92 : 40;
      if (p.stage === 'download' && p.total > 0) {
        pct = Math.max(20, Math.min(70, Math.round((p.received / p.total) * 50) + 20));
      }
      if (textEl) textEl.textContent = `${batchTxt}${p.name || p.id} · ${stageMap[p.stage] || '处理中'}…`;
      if (pctEl) pctEl.textContent = `${pct}%`;
      if (fillEl) fillEl.style.width = `${pct}%`;
    } catch {
      // 进度读取失败不应打断安装
    
      globalThis.noteFallback?.('market-operations:fallback:tick.api');
    } finally {
      if (active) timer = setTimeout(tick, 350);
    }
  };
  timer = setTimeout(tick, 350);
  try {
    return await api(path, 'POST', body);
  } finally {
    active = false;
    clearTimeout(timer);
    if (wrap) wrap.hidden = true;
  }
}

async function runMarketOperation(operation: () => Promise<void>) {
  if (marketBusy) return;
  marketBusy = true;
  (window.HakimiStore as { set: (key: string, value: boolean) => void } | undefined)?.set('market.busy', true);
  const updateBtn = document.getElementById('marketUpdateAllBtn') as HTMLButtonElement | null;
  try {
    if (updateBtn) updateBtn.disabled = true;
    renderMarketPage();
    await operation();
  } catch (err) {
    await uiAlert(`商店操作异常：${(err as { message?: string } | null)?.message || String(err)}`);
  } finally {
    marketBusy = false;
    (window.HakimiStore as { set: (key: string, value: boolean) => void } | undefined)?.set('market.busy', false);
    if (updateBtn) updateBtn.disabled = false;
    renderMarketPage();
  }
}

function setMarketInstallSpinning(id: string, spinning: boolean) {
  if (!id || typeof document === 'undefined') return;
  for (const btn of Array.from(document.querySelectorAll(`[data-mkt-install="${cssAttrEsc(id)}"]`))) {
    btn.classList.toggle('is-installing', Boolean(spinning));
    btn.setAttribute('aria-busy', spinning ? 'true' : 'false');
  }
}

async function installMarketBundle(mode:string) {
  if (marketBusy) return;
  if (mode === 'lite') return uiAlert('轻量组合无需加装插件。现有插件保持不变。');
  if (mode !== 'standard' && mode !== 'full' && mode !== 'enhanced') return;
  const packages:[string,string][] = mode === 'enhanced'
    ? [['music-policy','点歌偏好'],['fact-check-policy','事实核查降噪'],['sticker-learning','表情学习']]
    : [['idiom-analyzer','成语解析'], ['repeat-chain','群聊复读']];
  if (mode === 'full') packages.push(['video-extractor','外链视频'], ['search-ranking','搜索排序']);
  if (!await uiConfirm('从本地随包目录补装以下插件？\n'+packages.map(p=>p[1]).join('、')+'\n已有插件原样保留，不会自动授权。')) return;
  await runMarketOperation(async()=>{
    const installed:string[]=[], report:string[]=[];
    let last:MarketResponse|undefined;
    for (const [id,name] of packages) {
      try {
        const result = await postMarketWithProgress('/api/extensions/market/install',{id,bundled:true}) as MarketResponse;
        if (result?.ok) {
          last=result;
          installed.push(id);
          report.push(name+'：已安装');
        } else {
          report.push(name+'：'+(result?.error || result?.message || '未安装，请单独检查权限'));
        }
      } catch(error) {
        report.push(name+'：'+String(error));
      }
    }
    if (last) await refreshAfterMarketChange(last,installed);
    await uiAlert(report.join('\n'));
  });
}

async function installMarketExtension(id: string) {
  if (!id || marketBusy) return;
  setMarketInstallSpinning(id, true);
  try {
    await runMarketOperation(async () => {
      const install = (confirmCapabilities: boolean, approvalId?: string) =>
        postMarketWithProgress('/api/extensions/market/install', { id, confirmCapabilities, approvalId });
      let r = await install(false);
      if (r?.needConfirm) {
        const caps = (r.capabilityDetails || []).map((c) => `• ${c.label}：${c.description}`).join('\n');
        const ok = await uiConfirm(
          `插件「${r.name || id}」v${r.version} 声明了以下运行权限：\n\n${caps}\n\n确认信任并安装该插件吗？`,
        );
        if (!ok) return;
        r = await install(true, r.approvalId);
      }
      if (!r?.ok) {
        await uiAlert(r?.error || r?.message || '安装失败');
        return;
      }
      await refreshAfterMarketChange(r, [id]);
      showConsoleToast(r.message || `已安装 ${id}`);
    });
  } finally {
    setMarketInstallSpinning(id, false);
  }
}

async function uninstallMarketExtension(id: string, { purge = false, allowLocal = false } = {}) {
  if (!id) return;
  await runMarketOperation(async () => {
    const shouldPurge = Boolean(purge);
    const kindLabel = allowLocal ? '本地扩展' : '商店插件';
    const confirmMsg = shouldPurge
      ? `确认卸载${kindLabel}「${id}」并清除已保存配置？\n\n插件源码将安全归档到 extensions/.trash/，同时清理该插件的配置与启停记录。`
      : `确认卸载${kindLabel}「${id}」？\n\n插件源码将安全归档到 extensions/.trash/，已保存的配置将保留以便日后重装恢复。`;
    if (!(await uiConfirm(confirmMsg))) return;
    const reqBody = allowLocal ? { id, purge: shouldPurge, allowLocal: true } : { id, purge: shouldPurge };
    const r = await api('/api/extensions/market/remove', 'POST', reqBody);
    if (!r?.ok) {
      await uiAlert(r?.error || r?.message || '卸载失败');
      return;
    }
    await refreshAfterMarketChange(r, [id]);
    if (
      typeof currentConsolePage === 'string' &&
      currentConsolePage === `ext:${id}` &&
      typeof setConsolePage === 'function'
    ) {
      setConsolePage('market', { focus: true });
    }
    showConsoleToast(r.message || `已卸载 ${id}`);
  });
}

async function updateAllMarketExtensions() {
  await runMarketOperation(async () => {
    const r = await postMarketWithProgress('/api/extensions/market/update-all', {});
    const updatedIds = Array.isArray(r?.updated) ? r.updated.map((item) => item.id) : [];
    await refreshAfterMarketChange(r, updatedIds);
    const summary = r?.message || r?.error || (r?.ok ? '已完成一键更新' : '部分插件更新失败');
    const detail = r?.failed?.[0] || r?.skipped?.[0];
    showConsoleToast(detail ? `${summary} · ${detail.name || detail.id}：${detail.message}` : summary);
  });
}
