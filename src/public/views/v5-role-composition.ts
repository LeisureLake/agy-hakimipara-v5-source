function syncQuickMetaFromEditorText(mdText: string) {
  const parsed = parseRoleYamlQuickFieldsClient(mdText);
  const map = {
    roleQuickAnchorInput: parsed.fields.anchor,
    roleQuickTaglineInput: parsed.fields.tagline,
    roleQuickTagsInput: parsed.fields.tags,
    roleQuickAuthorInput: parsed.fields.author,
    roleQuickLicenseInput: parsed.fields.license,
    roleQuickAvatarCreditInput: parsed.fields.avatarCredit,
  };
  for (const [id, val] of Object.entries(map)) {
    const el = document.getElementById(id) as HTMLInputElement | null;
    if (el && document.activeElement !== el) el.value = val || '';
  }
}

function collectQuickMetaInputsClient() {
  return {
    anchor: (document.getElementById('roleQuickAnchorInput') as HTMLInputElement | null)?.value?.trim() || '',
    tagline: (document.getElementById('roleQuickTaglineInput') as HTMLInputElement | null)?.value?.trim() || '',
    tags: (document.getElementById('roleQuickTagsInput') as HTMLInputElement | null)?.value?.trim() || '',
    author: (document.getElementById('roleQuickAuthorInput') as HTMLInputElement | null)?.value?.trim() || '',
    license: (document.getElementById('roleQuickLicenseInput') as HTMLInputElement | null)?.value?.trim() || '',
    avatarCredit:
      (document.getElementById('roleQuickAvatarCreditInput') as HTMLInputElement | null)?.value?.trim() || '',
  };
}

function applyQuickMetaToEditorText() {
  const ta = document.getElementById('newRoleContent') as HTMLTextAreaElement | null;
  if (!ta) return;
  const quick = collectQuickMetaInputsClient();
  const roleName =
    (document.getElementById('newRoleName') as HTMLInputElement | null)?.value?.trim() ||
    roleEditorState.name ||
    '自定义角色';
  const parsed = parseRoleYamlQuickFieldsClient(ta.value);
  const bodyLines = parsed.hasFrontmatter ? parsed.lines.slice(parsed.endIdx + 1) : parsed.lines;
  const bodyText = bodyLines.join('\n').replace(/^\n+/, '');

  const merged = { ...(parsed.hasFrontmatter ? parsed.extraMap : {}) };
  if (!merged.schemaVersion) merged.schemaVersion = '1';
  if (!merged.kind) merged.kind = 'character';
  if (!merged.name) merged.name = roleName;
  for (const k of ['tagline', 'anchor', 'author', 'license', 'avatarCredit'] as const) {
    if (quick[k]) merged[k] = quick[k];
    else delete merged[k];
  }
  const tagArr = quick.tags
    .split(/[,，]+/)
    .map((t) => t.trim())
    .filter(Boolean);
  if (tagArr.length) merged.tags = `[${tagArr.map((t) => formatYamlScalarClient(t)).join(', ')}]`;
  else delete merged.tags;

  const preferredOrder = [
    'schemaVersion',
    'id',
    'kind',
    'name',
    'tagline',
    'avatar',
    'avatarCredit',
    'avatarCreditNote',
    'author',
    'license',
    'defaultMode',
    'anchor',
    'tags',
    'source',
    'version',
    'createdAt',
    'updatedAt',
  ];
  const seen = new Set();
  const yamlLines = ['---'];
  const emitKey = (k: string) => {
    if (seen.has(k) || merged[k] === undefined || merged[k] === '') return;
    seen.add(k);
    if (k === 'schemaVersion' && /^\d+$/.test(String(merged[k]))) {
      yamlLines.push(`schemaVersion: ${merged[k]}`);
    } else if (k === 'tags' && String(merged[k]).startsWith('[')) {
      yamlLines.push(`tags: ${merged[k]}`);
    } else {
      yamlLines.push(`${k}: ${formatYamlScalarClient(merged[k])}`);
    }
  };
  preferredOrder.forEach(emitKey);
  Object.keys(merged).forEach(emitKey);
  yamlLines.push('---');

  ta.value = `${yamlLines.join('\n')}\n\n${bodyText}`;
  updateRoleEditorWarnings();
  setRoleMsg('已将灵魂锚点与署名元数据写入 YAML 头部，点「保存」落盘生效', true);
  showConsoleToast('已同步至 YAML Frontmatter');
}

(document.getElementById('roleQuickApplyMetaBtn') as HTMLButtonElement | null)?.addEventListener('click', () => {
  applyQuickMetaToEditorText();
});

(document.getElementById('newRoleContent') as HTMLTextAreaElement | null)?.addEventListener('change', function () {
  syncQuickMetaFromEditorText(this.value);
});

// ── 指定会话试聊预选绑定（不改动全局默认人格） ─────────────────────────────────
function resolveSelectedTrialSessionKey() {
  const sel = document.getElementById('roleTrialSessionSelect') as HTMLInputElement | null;
  if (!sel) return '';
  if (sel.value === '__custom__') {
    return (document.getElementById('roleTrialCustomKeyInput') as HTMLInputElement | null)?.value?.trim() || '';
  }
  return String(sel.value || '').trim();
}

function refreshRoleTrialSessionBar(activeRoleName = '') {
  const sel = document.getElementById('roleTrialSessionSelect') as HTMLInputElement | null;
  const metaEl = document.getElementById('roleTrialBoundMeta');
  if (!sel) return;
  const prevVal = sel.value || 'desktop:pet';
  const overrides =
    typeof sessionRoleOverridesCache === 'object' && sessionRoleOverridesCache ? sessionRoleOverridesCache : {};
  const sessions =
    typeof sessionListCache !== 'undefined' && Array.isArray(sessionListCache) ? sessionListCache : [];

  const optionMap = new Map<string, string>();
  const petBound = overrides['desktop:pet'] ? ` [当前绑定: ${overrides['desktop:pet']}]` : '';
  optionMap.set('desktop:pet', `桌面萌宠 (desktop:pet)${petBound}`);

  for (const row of sessions.slice(0, 40)) {
    const k = String(row?.key || '').trim();
    if (!k || optionMap.has(k)) continue;
    const title = String(row?.displayTitle || row?.name || k).trim();
    const bound = overrides[k] ? ` [当前绑定: ${overrides[k]}]` : '';
    optionMap.set(k, `${title} (${k})${bound}`);
  }
  for (const [k, rn] of Object.entries(overrides)) {
    if (!optionMap.has(k)) {
      optionMap.set(k, `${k} [当前绑定: ${rn}]`);
    }
  }

  sel.replaceChildren();
  for (const [val, label] of optionMap.entries()) {
    const opt = document.createElement('option');
    opt.value = val;
    opt.textContent = label;
    sel.appendChild(opt);
  }
  const customOpt = document.createElement('option');
  customOpt.value = '__custom__';
  customOpt.textContent = '手动输入会话 Key…';
  sel.appendChild(customOpt);

  if (optionMap.has(prevVal) || prevVal === '__custom__') {
    sel.value = prevVal;
  } else {
    sel.value = 'desktop:pet';
  }
  const customInput = document.getElementById('roleTrialCustomKeyInput') as HTMLInputElement | null;
  if (customInput) customInput.hidden = sel.value !== '__custom__';

  if (metaEl) {
    const targetRole =
      activeRoleName || (document.getElementById('newRoleName') as HTMLInputElement | null)?.value?.trim() || '';
    const boundHere = targetRole
      ? Object.entries(overrides)
          .filter(([, rn]) => rn === targetRole)
          .map(([k]) => k)
      : [];
    metaEl.textContent = boundHere.length
      ? `「${targetRole}」当前已专属绑定试聊：${boundHere.join('、')}`
      : '可将当前编辑角色单独绑定到桌宠或指定私聊/群聊试聊，不影响全局人格';
  }
}

(document.getElementById('roleTrialSessionSelect') as HTMLInputElement | null)?.addEventListener(
  'change',
  function () {
    const customInput = document.getElementById('roleTrialCustomKeyInput') as HTMLInputElement | null;
    if (customInput) {
      customInput.hidden = (this as HTMLInputElement).value !== '__custom__';
      if (!customInput.hidden) customInput.focus();
    }
  },
);

(document.getElementById('roleTrialBindBtn') as HTMLButtonElement | null)?.addEventListener(
  'click',
  async function () {
    const roleName =
      roleEditorState.mode === 'edit' && roleEditorState.name
        ? roleEditorState.name
        : (document.getElementById('newRoleName') as HTMLInputElement | null)?.value?.trim() || '';
    if (!roleName || !roleCache.some((it) => it.name === roleName)) {
      showConsoleToast('请先保存当前角色卡，再绑定到指定会话试聊');
      return;
    }
    const key = resolveSelectedTrialSessionKey();
    if (!key) {
      showConsoleToast('请选择或输入要试聊的会话 Key（如 desktop:pet 或 private:QQ号）');
      return;
    }
    (this as HTMLInputElement).disabled = true;
    try {
      const r = await api('/api/roles/session', 'POST', { key, role: roleName });
      if (!r?.ok) {
        showConsoleToast(r?.error || '绑定试聊会话失败');
        return;
      }
      if (r.overrides && typeof r.overrides === 'object' && typeof sessionRoleOverridesCache !== 'undefined') {
        sessionRoleOverridesCache = r.overrides;
      }
      const msg = `已将会话 ${r.key || key} 专属绑定为「${roleName}」（下轮试聊立即生效，不影响全局人格）`;
      setRoleMsg(msg, true);
      showConsoleToast(msg);
      await refreshRoles({ force: true });
      if (typeof renderUnifiedSessionsTable === 'function') renderUnifiedSessionsTable();
    } catch (err) {
      showConsoleToast('绑定失败：' + ((err as Error)?.message ?? err));
    } finally {
      (this as HTMLInputElement).disabled = false;
    }
  },
);

(document.getElementById('roleTrialUnbindBtn') as HTMLButtonElement | null)?.addEventListener(
  'click',
  async function () {
    const key = resolveSelectedTrialSessionKey();
    if (!key) {
      showConsoleToast('请先选择要解除绑定的会话');
      return;
    }
    (this as HTMLInputElement).disabled = true;
    try {
      const r = await api('/api/roles/session', 'POST', { key, role: '' });
      if (!r?.ok) {
        showConsoleToast(r?.error || '恢复默认失败');
        return;
      }
      if (r.overrides && typeof r.overrides === 'object' && typeof sessionRoleOverridesCache !== 'undefined') {
        sessionRoleOverridesCache = r.overrides;
      }
      const msg = `会话 ${r.key || key} 已恢复跟随全局默认人格`;
      setRoleMsg(msg, true);
      showConsoleToast(msg);
      await refreshRoles({ force: true });
      if (typeof renderUnifiedSessionsTable === 'function') renderUnifiedSessionsTable();
    } catch (err) {
      showConsoleToast('操作失败：' + ((err as Error)?.message ?? err));
    } finally {
      (this as HTMLInputElement).disabled = false;
    }
  },
);

// ── AI 多模态共创写卡 / 改卡工作室 ──────────────────────────────────────────────
let coCreatePendingImage: { dataUrl: string; fileName: string } | null = null; // { dataUrl, fileName }

function setCoCreateStatus(text: string, ok?: boolean) {
  const el = document.getElementById('coCreateStatusMsg') as HTMLInputElement | null;
  if (!el) return;
  el.textContent = text;
  el.className = ok === undefined ? 'meta u-mt-6' : ok ? 'meta ok u-mt-6' : 'meta err u-mt-6';
}

function clearCoCreatePickedImage() {
  coCreatePendingImage = null;
  const inp = document.getElementById('coCreateImageInput') as HTMLInputElement | null;
  const wrap = document.getElementById('coCreateImgThumbWrap');
  const img = document.getElementById('coCreateImgThumb') as HTMLImageElement | null;
  const meta = document.getElementById('coCreateImgNameMeta');
  const clearBtn = document.getElementById('coCreateClearImgBtn') as HTMLButtonElement | null;
  if (inp) inp.value = '';
  if (img) img.removeAttribute('src');
  if (wrap) wrap.hidden = true;
  if (clearBtn) clearBtn.hidden = true;
  if (meta) meta.textContent = '未选择图片（上传后 AI 会观察发色、瞳色、穿搭气质融入设定，并自动绑定为角色头像）';
}

(document.getElementById('openRoleCoCreateBtn') as HTMLButtonElement | null)?.addEventListener('click', () => {
  const det = document.getElementById('roleCoCreateDetails') as HTMLDetailsElement | null;
  if (!det) return;
  det.open = true;
  if (roleEditorState.mode === 'edit' && roleEditorState.name) {
    const nameInp = document.getElementById('coCreateRoleNameInput') as HTMLInputElement | null;
    if (nameInp && !nameInp.value.trim()) nameInp.value = roleEditorState.name;
  }
  det.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  (document.getElementById('coCreatePromptInput') as HTMLInputElement | null)?.focus({ preventScroll: true });
});

(document.getElementById('coCreateModeSelect') as HTMLInputElement | null)?.addEventListener(
  'change',
  function () {
    const btn = document.getElementById('coCreateRunBtn') as HTMLButtonElement | null;
    if (btn)
      btn.textContent = (this as HTMLInputElement).value === 'revise' ? '开始 AI 共创改卡' : '开始 AI 共创写卡';
    if ((this as HTMLInputElement).value === 'revise' && roleEditorState.mode === 'edit' && roleEditorState.name) {
      const nameInp = document.getElementById('coCreateRoleNameInput') as HTMLInputElement | null;
      if (nameInp) nameInp.value = roleEditorState.name;
    }
  },
);

(document.getElementById('coCreatePickImgBtn') as HTMLButtonElement | null)?.addEventListener('click', () => {
  (document.getElementById('coCreateImageInput') as HTMLInputElement | null)?.click();
});

(document.getElementById('coCreateClearImgBtn') as HTMLButtonElement | null)?.addEventListener('click', () => {
  clearCoCreatePickedImage();
});

(document.getElementById('coCreateImageInput') as HTMLInputElement | null)?.addEventListener(
  'change',
  async function () {
    const file = (this as HTMLInputElement).files && (this as HTMLInputElement).files![0];
    (this as HTMLInputElement).value = '';
    if (!file) return;
    if (file.size > 3 * 1024 * 1024) {
      showConsoleToast('共创参考图大小上限为 3MB');
      return;
    }
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('读取参考图失败'));
        reader.readAsDataURL(file);
      });
      coCreatePendingImage = { dataUrl, fileName: file.name };
      const wrap = document.getElementById('coCreateImgThumbWrap');
      const img = document.getElementById('coCreateImgThumb') as HTMLImageElement | null;
      const meta = document.getElementById('coCreateImgNameMeta');
      const clearBtn = document.getElementById('coCreateClearImgBtn') as HTMLButtonElement | null;
      if (img) img.src = dataUrl;
      if (wrap) wrap.hidden = false;
      if (clearBtn) clearBtn.hidden = false;
      if (meta)
        meta.textContent = `已就绪：${file.name} (${Math.max(1, Math.round(file.size / 1024))} KB) · 将用于视觉共创并绑定为角色头像`;
    } catch (err) {
      showConsoleToast('读取图片失败：' + ((err as Error)?.message ?? err));
    }
  },
);

(document.getElementById('coCreateCopyCliPromptBtn') as HTMLButtonElement | null)?.addEventListener(
  'click',
  async () => {
    const mode = (document.getElementById('coCreateModeSelect') as HTMLInputElement | null)?.value || 'create';
    const roleName =
      (document.getElementById('coCreateRoleNameInput') as HTMLInputElement | null)?.value?.trim() ||
      (mode === 'revise' ? roleEditorState.name : '') ||
      '';
    const prompt =
      (document.getElementById('coCreatePromptInput') as HTMLInputElement | null)?.value?.trim() ||
      '帮我设计一位有反差萌、说话自然的猫系终端搭档';
    const cliInstruction =
      mode === 'revise' && roleName
        ? `请使用 soul-card-studio 技能帮我修改角色卡「${roleName}」：先运行 inspect 读取最新内容和 sha256，按以下要求改卡并用乐观锁安全写回（保留现头像）：\n${prompt}`
        : `请使用 soul-card-studio 技能与我共创一张新的 agy-soul 角色卡${roleName ? `「${roleName}」` : ''}（采用薄专业面具范式，附一句话 anchor 灵魂锚点与 3 组对话示例，若我附了图请绑定为头像并同步本人参考图）：\n${prompt}`;
    try {
      await navigator.clipboard.writeText(cliInstruction);
      setCoCreateStatus(
        '已复制 IDE 共创口令：回到 Antigravity 主聊天粘贴（可顺手拖入角色图片）即可边聊边改卡',
        true,
      );
      showConsoleToast('已复制 IDE 共创口令');
    } catch {
      setCoCreateStatus('复制失败，请手动复制提示词发给 Antigravity Agent', false);
    }
  },
);

(document.getElementById('coCreateRunBtn') as HTMLButtonElement | null)?.addEventListener(
  'click',
  async function () {
    const mode =
      (document.getElementById('coCreateModeSelect') as HTMLInputElement | null)?.value === 'revise'
        ? 'revise'
        : 'create';
    const paradigm =
      (document.getElementById('coCreateParadigmSelect') as HTMLInputElement | null)?.value ||
      'gemineko_thin_mask';
    const roleName =
      (document.getElementById('coCreateRoleNameInput') as HTMLInputElement | null)?.value?.trim() ||
      (mode === 'revise'
        ? (document.getElementById('newRoleName') as HTMLInputElement | null)?.value?.trim() ||
          roleEditorState.name ||
          ''
        : '');
    const prompt =
      (document.getElementById('coCreatePromptInput') as HTMLInputElement | null)?.value?.trim() || '';
    const saveNow = Boolean((document.getElementById('coCreateSaveNowChk') as HTMLInputElement | null)?.checked);
    const syncSelfRef = Boolean(
      (document.getElementById('coCreateSyncSelfChk') as HTMLInputElement | null)?.checked,
    );

    if (!prompt && !coCreatePendingImage) {
      setCoCreateStatus('请填写一句话设定灵感/改卡要求，或先选择一张角色参考图', false);
      showConsoleToast('请填写设定灵感或选择一张参考图');
      return;
    }
    const existingContent =
      mode === 'revise'
        ? (document.getElementById('newRoleContent') as HTMLTextAreaElement | null)?.value || ''
        : '';

    (this as HTMLInputElement).disabled = true;
    setCoCreateStatus(
      coCreatePendingImage ? 'AI 正在观察参考图并撰写角色卡与灵魂锚点…' : 'AI 正在共创撰写角色卡与灵魂锚点…',
    );
    try {
      const payload = {
        mode,
        paradigm,
        roleName,
        prompt,
        existingContent,
        saveNow,
        syncSelfRef,
        ...(coCreatePendingImage
          ? {
              imageDataUrl: coCreatePendingImage.dataUrl,
              fileName: coCreatePendingImage.fileName,
            }
          : {}),
        ...(saveNow && mode === 'revise' && roleEditorState.name === roleName && roleEditorState.sha256
          ? { expectedSha256: roleEditorState.sha256 }
          : {}),
      };
      let r = await api('/api/roles/co-create', 'POST', payload);
      if (!r?.ok && r?.conflict && r?.code === 'ERR_ROLE_SHA256_MISMATCH') {
        const okForce = await uiConfirm(
          '该角色卡在外部已被修改。是否先自动备份外部版本到历史快照，再应用本次 AI 共创结果？',
        );
        if (!okForce) {
          setCoCreateStatus('已取消覆盖外部修改版本', false);
          return;
        }
        r = await api('/api/roles/co-create', 'POST', { ...payload, forceOverwrite: true });
      }
      if (!r?.ok) {
        const error = r?.error || 'AI 共创生成失败';
        setCoCreateStatus(error, false);
        showConsoleToast(error);
        return;
      }

      const finalRole = r.role || roleName || '共创角色';
      const nameInput = document.getElementById('newRoleName') as HTMLInputElement | null;
      const contentTa = document.getElementById('newRoleContent') as HTMLTextAreaElement | null;
      if (nameInput) nameInput.value = finalRole;
      const content = r.content || '';
      if (contentTa) contentTa.value = content;
      syncQuickMetaFromEditorText(content);
      updateRoleEditorWarnings();

      const editorDet = document.getElementById('roleEditorDetails') as HTMLDetailsElement | null;
      if (editorDet) editorDet.open = true;

      if (r.saved) {
        invalidateRoleAvatarCache(finalRole);
        if (r.selfRefSync?.synced) notifySelfRefSynced();
        roleEditorState = { mode: 'edit', name: finalRole, sha256: r.sha256 || '' };
        renderRoleEditor();
        await refreshRoles({ force: true });
        refreshRoleEditorAvatarBar(finalRole);
        refreshRoleTrialSessionBar(finalRole);
        void loadRoleSnapshots(finalRole, roleEditReqSeq);
        const engineTip = r.usedFallback ? '本地离线模板' : r.engine;
        const doneMsg = `已完成共创并保存「${finalRole}」（引擎：${engineTip}${r.selfRefSync?.synced ? ' · 已同步生图本人主设' : ''}）`;
        setCoCreateStatus(doneMsg, true);
        setRoleMsg(doneMsg, true);
        showConsoleToast(doneMsg);
      } else {
        setCoCreateStatus(`已生成草稿「${finalRole}」到下方编辑器，检查无误后点「保存」即可落盘生效`, true);
        setRoleMsg(`AI 共创草稿「${finalRole}」已载入编辑器，请审阅后保存`, true);
        showConsoleToast('共创草稿已载入编辑器');
      }
    } catch (err) {
      setCoCreateStatus('共创请求异常：' + ((err as Error)?.message ?? err), false);
      showConsoleToast('共创失败：' + ((err as Error)?.message ?? err));
    } finally {
      (this as HTMLInputElement).disabled = false;
    }
  },
);
