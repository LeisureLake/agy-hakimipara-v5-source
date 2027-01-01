async function triggerDoctorFix(fixAction: string, btnEl: HTMLButtonElement | null = null) {
  const orig = btnEl ? btnEl.textContent : '';
  if (btnEl) {
    btnEl.disabled = true;
    btnEl.textContent = '修复中…';
  }
  try {
    const res = await api('/api/doctor/fix', 'POST', { action: fixAction });
    if (res?.ok) {
      showConsoleToast(`✅ ${res.message || '自愈操作已完成'}`);
      await runConsoleDoctor({ manual: false });
    } else {
      showConsoleToast('❌ 修复失败：' + (res?.error || '未知错误'));
    }
  } catch (err) {
    showConsoleToast('❌ 修复请求失败：' + ((err as { message?: string } | null)?.message ?? err));
  } finally {
    if (btnEl) {
      btnEl.disabled = false;
      btnEl.textContent = orig;
    }
  }
}

type JourneyCheck = { label: string; result: string; hint: string; page: string; target: string };
const doctorNames: Record<string, string> = {
  node_sqlite:'运行环境与数据库', console_port:'控制台端口', onebot_napcat:'QQ 连接',
  whitelist_guard:'账号与白名单', antigravity_engine:'推理引擎', client_mcp_guard:'MCP 防护',
  ffmpeg_media:'媒体工具', security_sandbox_ssrf:'扩展沙箱', sqlite_wal_health:'记忆与 WAL',
  elastic_rollover_eco:'会话轮转',
};
function doctorState(status?: string) {
  switch (status) {
    case 'ok': return '正常';
    case 'warn': return '注意';
    case 'fail': case 'error': return '故障';
    case 'disabled': return '未启用';
    default: return '未检测';
  }
}

function doctorSafePreview(report: V2DoctorReply, extra: JourneyCheck[]) {
  // Only fixed labels and enum values. Never serialize arbitrary error text, paths, identities or advice.
  return ['AGY 哈基米 · 只读体检',
    ...report.checks.map((check,i) => {
      const id = check.id || '';
      const name = Object.hasOwn(doctorNames,id) ? doctorNames[id] : '检查项 ' + (i + 1);
      return name + ' · ' + doctorState(check.status);
    }),
    ...extra.map(item => item.label + ' · ' + item.result),
  ].join('\n');
}

async function doctorSupplement(report: V2DoctorReply, manual: boolean): Promise<JourneyCheck[]> {
  const [version, plugins] = manual ? await Promise.all([
    api('/api/system/version').catch(() => null), api('/api/extensions').catch(() => null),
  ]) : [null, null];
  const installed = plugins?.ok ? plugins.extensions : null;
  const pluginState = !Array.isArray(installed) ? '未检测'
    : installed.some(ext => ext.loadFailed) ? '故障'
    : installed.some(ext => ext.enabled) ? '正常' : '未启用';
  const value = String(version?.local?.version || '');
  const valid = /^\d+\.\d+\.\d+(?:[-+][a-zA-Z0-9.-]+)?$/.test(value);
  function activationAdvice(status: UpdateResult | null) {
    const installed = Date.parse(status?.local?.installedAt || '');
    const before = (at?: number) => Number(at) > 0 && Number(at) < installed;
    if (before(status?.bootAt)) return '桥接启动早于安装。空闲时重启桥接并重开相关宿主窗口。';
    const clients = status?.ownerState?.attachedMcpClients;
    if (Array.isArray(clients) && clients.some(c => before(c?.attachedAt))) {
      return 'MCP 控制台接入早于安装。请保存工作并重开相关宿主窗口。';
    }
    return '';
  }
  const advice = activationAdvice(version);
  const storage = report.storageStatus === 'low' ? '故障' : report.storageStatus === 'ok' ? '正常' : '未检测';
  return [
    {label:'桥接响应',result:'正常',hint:'本地体检接口可用，不代表 QQ 已登录。',page:'operations',target:'section-maintenance'},
    {label:'存档磁盘',result:storage,hint:'检查数据盘可用空间，至少预留 150 MB。升级备份可能需要更多。',page:'operations',target:'section-maintenance'},
    {label:'插件加载',result:pluginState,hint:'检查已启用扩展和加载错误。',page:'operations',target:'section-extensions'},
    {label:'本地版本',result:advice ? '待重启' : valid ? '正常' : '未检测',hint:advice || (valid ? value + ' · 未查询远端。' : '点击全面体检重读本地版本。'),page:'operations',target:'section-maintenance'},
  ];
}

function resetDoctorPreview() {
  lastDoctorReportCache = null;
  document.getElementById('doctorPreview')?.setAttribute('hidden','');
  document.getElementById('doctorPreviewText')?.replaceChildren();
  document.getElementById('doctorExtraChecks')?.replaceChildren();
  document.getElementById('doctorScoreBanner')?.setAttribute('hidden','');
  document.getElementById('doctorCheckedAt')?.replaceChildren();
}

function renderDoctorSupplement(report: V2DoctorReply, extra: JourneyCheck[]) {
  const host = document.getElementById('doctorExtraChecks');
  const preview = document.getElementById('doctorPreviewText');
  if (preview) preview.textContent = doctorSafePreview(report, extra);
  if (!host) return;
  const items = extra.map(check => {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'small';
    el.textContent = check.label + ' · ' + check.result;
    el.title = check.hint;
    el.onclick = () => setConsolePage(check.page,{focus:true,target:check.target});
    return el;
  });
  const advice = document.createElement('div');
  advice.className = 'meta';
  advice.textContent = extra.filter(item => item.result === '故障' || item.label === '本地版本')
    .map(item => item.hint).join(' ');
  host.replaceChildren(...items,advice);
}

function showDoctorOffline(box: HTMLElement) {
  box.innerHTML = '<div class="meta err">桥接未检测到有效响应。请检查本地桥接是否运行、控制台端口和网络，恢复后重新检测。</div>' +
    '<button type="button" class="small">重新检测</button>';
  const retry = box.querySelector('button');
  if (retry) retry.onclick = () => void runConsoleDoctor({manual:true});
}

let doctorRunId = 0;
async function runConsoleDoctor({ manual = false } = {}) {
  const box = presetNode('doctorReportBox');
  const scoreBanner = presetNode('doctorScoreBanner');
  const btn = presetNode('runDoctorBtn');
  const timeEl = presetNode('doctorCheckedAt');
  if (!box) return;
  const runId = ++doctorRunId;
  resetDoctorPreview();
  const origLabel = '立即全面体检';
  if (btn) {
    btn.disabled = true;
    btn.textContent = '正在体检…';
  }
  if (manual) {
    box.innerHTML = '<div class="meta">正在逐项检测本机链路、端口冲突、沙箱隔离与客户端 MCP 状态…</div>';
  }
  try {
    const minSpin = manual ? new Promise((resolve) => setTimeout(resolve, 220)) : Promise.resolve();
    const [r] = await Promise.all([api('/api/doctor'), minSpin]);
    if (runId !== doctorRunId) return;
    if (!r?.ok || !Array.isArray(r.checks)) {
      showDoctorOffline(box);
      return;
    }
    const extra = await doctorSupplement(r, manual);
    if (runId !== doctorRunId) return;
    renderDoctorSupplement(r, extra);
    lastDoctorReportCache = r;
    let okCount = 0;
    let warnCount = 0;
    let failCount = extra.filter(item => item.result === '故障').length;
    for (const c of r.checks) {
      if (c.status === 'ok') okCount += 1;
      else if (c.status === 'warn') warnCount += 1;
      else failCount += 1;
    }
    const reportedScore = Number(r.score);
    const score = Number.isFinite(reportedScore)
      ? Number(r.score)
      : Math.max(0, Math.round(((okCount + warnCount * 0.6) / Math.max(1, r.checks.length)) * 100));

    if (scoreBanner) {
      const scoreCls = failCount > 0 ? 'r' : warnCount > 0 ? 'b' : 'g';
      const healthLabel = failCount > 0 ? '需处理异常' : warnCount > 0 ? '运行良好（有优化建议）' : '基础检查正常';
      const durText = Number.isFinite(Number(r.durationMs)) ? ` · 耗时 ${r.durationMs}ms` : '';
      scoreBanner.hidden = false;
      scoreBanner.innerHTML =
        `<div class="wake-monitor-top">` +
        `<div><strong>基础检查评分：<span style="font-size:16px;color:var(--accent)">${score} / 100</span></strong>` +
        `<span class="meta" style="margin-left:8px">Node ${esc(r.nodeVersion || '')}${esc(durText)}</span></div>` +
        `<div style="display:flex;gap:6px;flex-wrap:wrap">` +
        `<span class="pill ${scoreCls}">${healthLabel}</span>` +
        `<span class="pill g">${okCount} 正常</span>` +
        (warnCount ? `<span class="pill b">${warnCount} 注意</span>` : '') +
        (failCount ? `<span class="pill r">${failCount} 异常</span>` : '') +
        `</div></div>` +
        `<div class="meta" style="margin-top:4px">${esc(r.summary || `已完成 ${r.checks.length} 项环境与架构体检`)}</div>`;
    }

    box.innerHTML = r.checks
      .map((c, idx) => {
        const pillCls = c.status === 'ok' ? 'g' : c.status === 'warn' ? 'b' : 'r';
        const pillText = doctorState(c.status);
        const titleText = c.title || c.name || `检查项 #${idx + 1}`;
        const summaryText = c.detail || c.summary || '';
        const latBadge =
          Number.isFinite(Number(c.latencyMs)) && Number(c.latencyMs) > 0
            ? `<span class="pill">${Number(c.latencyMs)}ms</span>`
            : '';
        const qa = c.quickAction && typeof c.quickAction === 'object' ? c.quickAction : null;
        let actionHtml = '';
        if (qa && qa.type === 'fix' && qa.fixAction) {
          actionHtml = `<button type="button" class="small primary" data-doc-fix="${esc(qa.fixAction)}">${esc(qa.label || '一键修复')}</button>`;
        } else if (qa && qa.type === 'jump' && qa.page) {
          actionHtml = `<button type="button" class="small" data-doc-jump-page="${esc(qa.page)}" data-doc-jump-target="${esc(qa.target || '')}">${esc(qa.label || '前往设置')}</button>`;
        }
        return (
          `<div class="wake-monitor-item">` +
          `<div class="wake-monitor-top"><strong>${esc(titleText)}</strong><div style="display:flex;gap:6px;align-items:center">${latBadge}${actionHtml}<span class="pill ${pillCls}">${pillText}</span></div></div>` +
          `<div class="meta">${esc(summaryText)}</div>` +
          (c.advice
            ? `<div class="meta" style="color:var(--accent);margin-top:3px">建议：${esc(c.advice)}</div>`
            : '') +
          `</div>`
        );
      })
      .join('');

    box.querySelectorAll<HTMLButtonElement>('[data-doc-fix]').forEach((fixBtn) => {
      fixBtn.addEventListener('click', () => void triggerDoctorFix(fixBtn.dataset.docFix!, fixBtn));
    });
    box.querySelectorAll<HTMLButtonElement>('[data-doc-jump-page]').forEach((jmpBtn) => {
      jmpBtn.addEventListener('click', () => {
        const page = jmpBtn.dataset.docJumpPage;
        const target = jmpBtn.dataset.docJumpTarget;
        if (typeof setConsolePage === 'function' && page) {
          setConsolePage(page, { focus: true, target });
        }
        if (target) {
          setTimeout(() => {
            presetNode(target)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }, 80);
        }
      });
    });

    if (timeEl) {
      const nowStr = new Date().toLocaleTimeString('zh-CN', { hour12: false });
      timeEl.textContent = `更新于 ${nowStr}（${score}分 · ${okCount}/${r.checks.length} 正常）`;
    }
    if (typeof window.staggerRevealCards === 'function') {
      window.staggerRevealCards(box.querySelectorAll<HTMLButtonElement>('.wake-monitor-item'), {
        baseDelay: 15,
        stepMs: 28,
        maxDelay: 240,
      });
    }
    if (manual) {
      showConsoleToast(
        `${failCount ? '⚠️' : '✅'} 体检完成（${score}/100）：${okCount} 正常，${warnCount} 注意，${failCount} 异常`,
      );
    }
  } catch (err) {
    if (runId === doctorRunId) showDoctorOffline(box);
  } finally {
    if (btn && runId === doctorRunId) {
      btn.disabled = false;
      btn.textContent = origLabel || '立即全面体检';
    }
  }
}
presetNode('runDoctorBtn')?.addEventListener('click', () => void runConsoleDoctor({ manual: true }));
presetNode('doctorAutoHealBtn')?.addEventListener('click', function () {
  void triggerDoctorFix('auto_heal', this);
});
presetNode('doctorCopyReportBtn')?.addEventListener('click', async () => {
  if (!lastDoctorReportCache || !Array.isArray(lastDoctorReportCache.checks)) {
    await runConsoleDoctor({ manual: false });
  }
  const rep = lastDoctorReportCache;
  if (!rep || !Array.isArray(rep.checks)) {
    showConsoleToast('⚠️ 暂无可复制的体检报告');
    return;
  }
  const preview = document.getElementById('doctorPreview');
  if (preview) preview.hidden = false;
  document.getElementById('doctorPreviewText')?.focus();
});
presetNode('doctorClosePreviewBtn')?.addEventListener('click', () => {
  document.getElementById('doctorPreview')?.setAttribute('hidden','');
});
presetNode('doctorConfirmCopyBtn')?.addEventListener('click', async () => {
  const text = document.getElementById('doctorPreviewText')?.textContent;
  if (!text || !lastDoctorReportCache) return;
  if (await copyTextWithFallback(text)) {
    showConsoleToast('📋 已复制预览中的脱敏体检报告');
  } else {
    showConsoleToast('⚠️ 面板剪贴板受限，请重试');
  }
});
void runConsoleDoctor({ manual: false });

document.querySelectorAll<HTMLButtonElement>('#obMcpAllowRulesList [data-copy-mcp-rule]').forEach((btn) => {
  btn.addEventListener('click', async () => {
    const rule = btn.getAttribute('data-copy-mcp-rule') || '';
    const msgEl = presetNode('obCopyMcpRulesMsg');
    const codeEl = btn.closest('.ob-copy-box')?.querySelector<HTMLInputElement>('.ob-mcp-rule-code');
    if (await copyTextWithFallback(rule)) {
      btn.textContent = '✅ 已复制';
      if (msgEl) {
        msgEl.textContent = `✅ 已复制 ${rule}，粘贴到 Antigravity 设置 → Permissions → MCP 添加为 Allow 即可。`;
        msgEl.className = 'meta ok';
      }
      showConsoleToast(`✅ 已复制 ${rule}`);
    } else {
      selectElementText(codeEl);
      if (msgEl) {
        msgEl.textContent = `⚠️ 面板剪贴板受限，已为你自动选中 ${rule}，直接按 Ctrl+C 复制即可。`;
        msgEl.className = 'meta err';
      }
      showConsoleToast(`已选中 ${rule}，请按 Ctrl+C 复制`);
    }
  });
});

presetNode('obCopyMcpRulesBtn')?.addEventListener('click', async () => {
  const rulesText = 'agy-hakimipara_onebot/*\nagy-hakimipara_onebot-host/*\nagy-hakimipara_web-search-safe/*';
  const msgEl = presetNode('obCopyMcpRulesMsg');
  if (await copyTextWithFallback(rulesText)) {
    if (msgEl) {
      msgEl.textContent =
        '✅ 已复制全部 3 条规则！请前往 Antigravity 设置 → Permissions → MCP 中逐条添加为 Allow。';
      msgEl.className = 'meta ok';
    }
    showConsoleToast('✅ 已复制 3 条客户端 MCP Allow 放行规则');
  } else {
    if (msgEl) {
      msgEl.textContent = '⚠️ 面板剪贴板受限，可点击上方各行「复制」按钮选中单条规则后按 Ctrl+C 复制。';
      msgEl.className = 'meta err';
    }
  }
});

presetNode('obMarkMcpDoneBtn')?.addEventListener('click', () => {
  const nextDone = !isObMcpAllowDone();
  setObMcpAllowDone(nextDone);
  renderObMcpChecklistItem();
  showConsoleToast(nextDone ? '✅ 已确认 MCP 放行规则（清单项已折叠）' : '已重新展开 MCP 放行规则');
});

async function saveOneBotLauncherConfig() {
  const msgEl = presetNode('obLauncherMsg');
  const body = {
    enabled: Boolean(presetNode('obLauncherEnabled')?.checked),
    autoRestart: Boolean(presetNode('obLauncherAutoRestart')?.checked),
    executablePath: presetNode('obLauncherPath')?.value?.trim() || '',
    args: presetNode('obLauncherArgs')?.value?.trim() || '',
    cwd: presetNode('obLauncherCwd')?.value?.trim() || '',
  };
  const r = await api('/api/onebot/launcher/config', 'POST', body);
  if (r?.ok) {
    renderOneBotLauncher(r, { fillForm: true });
    if (msgEl) {
      msgEl.textContent = '✅ 托管配置已保存';
      msgEl.className = 'meta ok';
    }
    showConsoleToast('✅ 协议端后台托管配置已保存');
    return true;
  }
  if (msgEl) {
    msgEl.textContent = '❌ ' + (r?.error || '保存失败');
    msgEl.className = 'meta err';
  }
  showConsoleToast('❌ ' + (r?.error || '保存失败'));
  return false;
}

async function runOneBotLauncherAction(action: string, triggerBtn: HTMLButtonElement) {
  const msgEl = presetNode('obLauncherMsg');
  if (triggerBtn) triggerBtn.disabled = true;
  try {
    if (action === 'start' || action === 'restart') {
      await saveOneBotLauncherConfig();
    }
    const r = await api('/api/onebot/launcher/action', 'POST', { action });
    if (r?.ok) {
      renderOneBotLauncher(r, { fillForm: false });
      const labelMap: Record<string, string> = {
        start: '已在后台无黑窗拉起协议端',
        stop: '已停止后台协议端',
        restart: '已重启协议端',
        clear_logs: '已清空接管日志',
      };
      if (msgEl) {
        msgEl.textContent = '✅ ' + (labelMap[action] || '操作成功');
        msgEl.className = 'meta ok';
      }
      showConsoleToast('✅ ' + (labelMap[action] || '操作成功'));
    } else {
      if (msgEl) {
        msgEl.textContent = '❌ ' + (r?.error || '操作失败');
        msgEl.className = 'meta err';
      }
      showConsoleToast('❌ ' + (r?.error || '操作失败'));
    }
  } finally {
    if (triggerBtn) triggerBtn.disabled = false;
  }
}

presetNode('obLauncherSaveBtn')?.addEventListener('click', () => void saveOneBotLauncherConfig());
presetNode('obLauncherStartBtn')?.addEventListener('click', function () {
  void runOneBotLauncherAction('start', this);
});
presetNode('obLauncherRestartBtn')?.addEventListener('click', function () {
  void runOneBotLauncherAction('restart', this);
});
presetNode('obLauncherStopBtn')?.addEventListener('click', function () {
  void runOneBotLauncherAction('stop', this);
});
presetNode('obLauncherRefreshBtn')?.addEventListener(
  'click',
  () => void loadOneBotLauncherPanel({ fillForm: false }),
);
presetNode('obLauncherClearLogBtn')?.addEventListener('click', function () {
  void runOneBotLauncherAction('clear_logs', this);
});
