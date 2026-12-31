function renderBotAgyHomePanel(agyInfo: ObEngineInfo) {
  if (!agyInfo) return;
  const chk = document.getElementById('obBotAgyHomeEnabled') as HTMLInputElement;
  const box = document.getElementById('obBotAgyHomeBox') as HTMLInputElement;
  const inp = document.getElementById('obBotAgyHomeInput') as HTMLInputElement;
  const credEl = document.getElementById('obBotAgyHomeCredStatus') as HTMLInputElement;
  const cmdEl = document.getElementById('obBotAgyHomeLoginCmd') as HTMLInputElement;
  const enabled = Boolean(agyInfo.botAgyHomeEnabled ?? agyInfo.botAgyHome);
  if (chk) chk.checked = enabled;
  if (box) box.hidden = !enabled;
  if (inp) {
    if (agyInfo.botAgyHomePath !== undefined) {
      inp.value = agyInfo.botAgyHomePath || '';
    }
    if (agyInfo.botAgyHomeDefault) {
      inp.placeholder = `留空默认使用：${agyInfo.botAgyHomeDefault}`;
    }
  }
  const st = agyInfo.botAgyHomeStatus || {};
  const syncButton = document.getElementById('obSyncBotHomeCredsBtn');
  if (syncButton) syncButton.hidden = !!st.interactiveOnly;
  if (cmdEl && st.loginCommand) {
    cmdEl.textContent = st.loginCommand;
  }
  if (credEl) {
    const syncTime = st.lastSyncedAt
      ? ` · 上次同步 ${new Date(st.lastSyncedAt).toLocaleTimeString('zh-CN', { hour12: false })}`
      : '';
    if (st.interactiveOnly && st.hasCredentials) {
      credEl.textContent = '宿主已确认隔离目录的登录状态。';
      credEl.className = 'meta ok';
    } else if (st.interactiveOnly) {
      credEl.textContent = '独立版不读取登录凭据。如果尚未登录，请使用终端引导隔离登录。';
      credEl.className = 'meta';
    } else if (st.hasCredentials) {
      credEl.textContent = `检测到隔离目录认证文件，登录状态以客户端连接结果为准。${syncTime}`;
      credEl.className = 'meta ok';
    } else if (st.desktopHasCredentials) {
      credEl.textContent =
        '💡 隔离目录尚未确认登录。保存设置不会自动同步，请使用终端引导完成登录。';
      credEl.className = 'meta';
    } else {
      credEl.textContent =
        '⚠️ 隔离目录与桌面主目录均未检测到 CLI 登录凭据；请点击下方「🔑 终端引导隔离登录」或复制命令完成一次 agy login';
      credEl.className = 'meta err';
    }
    if (st.interactiveOnly && st.hasThirdPartyPluginsOrHooks) {
      credEl.textContent += ' 隔离目录中发现插件或钩子文件，请确认是否需要保留。';
      credEl.className = 'meta';
    }
  }
}

const EXT_OPENAI_PRESETS: Record<string, { baseUrl: string; model: string }> = {
  qwen: { baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen-plus' },
  glm: { baseUrl: 'https://open.bigmodel.cn/api/paas/v4', model: 'glm-4.7-flash' },
  qianfan: { baseUrl: 'https://qianfan.baidubce.com/v2', model: 'ernie-4.5-turbo-128k' },

  deepseek: { baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-flash' },
  openai: { baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
  siliconflow: { baseUrl: 'https://api.siliconflow.cn/v1', model: 'deepseek-ai/DeepSeek-V3' },
  openrouter: { baseUrl: 'https://openrouter.ai/api/v1', model: 'deepseek/deepseek-chat' },
  ollama: { baseUrl: 'http://127.0.0.1:11434/v1', model: 'qwen2.5:7b' },
};

// The guide records navigation only. Identity, permissions and sends stay in the existing editors.
const firstChatSteps = [
  ['选择引擎', '推荐「自动」，先打开反重力。外部 API 需单独配置，可能产生费用。', '选择引擎', 'overview', 'section-engine', 'obAgyBackendMode'],
  ['连接 QQ', '推荐 NapCat 反向 WS。核对登录账号、端口和令牌，测试后保存并重连。', '配置连接', 'onboarding', 'section-onboarding-step2', 'obTestConnBtn'],
  ['核对主人', '请在 QQ 端核对本人账号，再到权限页设置主人和私聊白名单。不要填机器人账号。此处不授予权限。', '核对并设置', 'sessions', 'section-whitelist-hub', 'obOwnerQQ'],
  ['选择角色', '可保留当前角色，或在猫猫形象中选择、新建并保存。', '查看角色', 'persona', 'section-persona', 'roleList'],
  ['测试对话', '用已授权的 QQ 私聊机器人，发送「你好」，在 QQ 收到回复才算实收。未回复请查看实时观测，检查静默、白名单和引擎。', '查看实时观测', 'live', 'section-live', 'liveTimeline'],
] as const;

function openFirstChatPage(page: string, target: string, field: string, opener?: HTMLButtonElement) {
  setConsolePage(page, { focus: true, target });
  const section = document.getElementById(target);
  document.getElementById('firstChatReturn')?.remove();
  if (!section) return;
  const back = document.createElement('button');
  back.id = 'firstChatReturn';
  back.className = 'small';
  back.type = 'button';
  back.textContent = '返回首聊引导';
  back.onclick = () => {
    back.remove();
    setConsolePage('onboarding', { target: 'section-onboarding-status' });
    const guide = document.querySelector<HTMLDetailsElement>('#firstChatGuide');
    if (guide) guide.open = true;
    // Return to the invoking control, clear of the sticky header and jump tabs.
    const anchor = opener ?? document.getElementById('firstChatOpen');
    anchor?.focus({ preventScroll: true });
    anchor?.scrollIntoView({ block: 'center', behavior: 'instant' });
  };
  const node = document.getElementById(field);
  const details = node?.closest('details');
  if (details) details.open = true;
  section.prepend(back);
  requestAnimationFrame(() => {
    if (!back.isConnected) return;
    (node || back).scrollIntoView({block:'center'});
    node?.focus({preventScroll:true});
  });
}

function prepareJourneyMode(opener: HTMLButtonElement, note: HTMLElement) {
  const mode = opener.dataset.journeyMode;
  if (mode === 'standard') {
    note.textContent = '标准建议保留默认配置。已自定义的功能继续沿用，不会重置；若正在极简运行，选择完整即可恢复。';
    return;
  }
  if (mode === 'custom') {
    openFirstChatPage('operations','section-sidebar-customizer','section-sidebar-customizer',opener);
    return;
  }
  const toggle = document.querySelector<HTMLInputElement>('#liteRuntime');
  if (!toggle || toggle.disabled || toggle.closest('#ccLiteSlot') || !toggle.onchange) {
    note.textContent = '请关闭外观面板，等待运行状态读取完成后重试。';
    return;
  }
  openFirstChatPage('operations','section-maintenance','liteRuntime',opener);
  toggle.checked = mode === 'lite';
  toggle.dispatchEvent(new Event('change'));
}

async function recheckFirstChat(note: HTMLElement) {
  note.textContent = '正在读取已保存的状态…';
  try {
    const [config, whitelist] = await Promise.all([api('/api/onebot/config'),api('/api/whitelist')]);
    if (!config?.ok || !whitelist || ('ok' in whitelist && whitelist.ok === false)) throw Error('offline');
    renderObAgyChecklistItem(config.agy);
    const engine = document.getElementById('obCheckAgy')?.classList.contains('is-done');
    note.textContent = [
      engine ? '引擎配置就绪' : '请打开所选引擎并检查配置',
      config.health?.connected ? 'QQ 已连接' : 'QQ 未连接，请检查 NapCat 登录及 WS 地址',
      whitelist.ownerQQ ? '主人账号已填，需本人核对' : '未设置主人',
    ].join(' · ');
  } catch {
    note.textContent = '读取失败。请检查本地桥接和网络后重试，当前输入仍保留。';
  }
}

function bindFirstChatGuide() {
  const guide = document.getElementById('firstChatGuide');
  if (!guide) return;
  const note = document.getElementById('firstChatNote')!;
  const button = (id: string) => document.getElementById('firstChat' + id) as HTMLButtonElement;
  const key = 'hakimi.firstChat.step';
  let step = 0;
  try {
    const previous = Number(localStorage.getItem(key));
    if (Number.isInteger(previous) && firstChatSteps[previous]) step = previous;
  } catch { globalThis.noteFallback?.('onboarding:firstChat.readStep'); }
  const show = () => {
    const [title, advice, label, page, target, field] = firstChatSteps[step]!;
    document.getElementById('firstChatTitle')!.textContent = (step + 1) + ' / 5 · ' + title;
    document.getElementById('firstChatAdvice')!.textContent = advice;
    button('Open').textContent = label;
    button('Open').onclick = () => openFirstChatPage(page, target, field);
    button('Prev').disabled = step === 0;
    button('Next').hidden = step === 4;
    button('Demo').hidden = step !== 4;
    note.textContent = '可跳过已完成的设置。仅记住步骤，不保存个人信息。';
  };
  const move = (next: number) => {
    if (!firstChatSteps[next]) return;
    step = next;
    show();
    try { localStorage.setItem(key, String(step)); }
    catch { note.textContent = '此窗口不允许保存进度，刷新后从第一步开始。'; }
  };
  button('Prev').onclick = () => move(step - 1);
  button('Next').onclick = () => move(step + 1);
  button('Demo').onclick = () => {
    note.textContent = '模拟示例 · 你说「你好」，机器人回复「你好呀！」。未调用模型，未投递 QQ。';
  };
  button('Retry').onclick = async () => {
    button('Retry').disabled = true;
    try { await recheckFirstChat(note); }
    finally { button('Retry').disabled = false; }
  };
  guide.querySelectorAll<HTMLButtonElement>('[data-journey-mode]').forEach(btn => {
    btn.onclick = () => prepareJourneyMode(btn, document.getElementById('firstChatModeNote')!);
  });
  show();
}
bindFirstChatGuide();
