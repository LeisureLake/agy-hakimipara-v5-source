interface Window {
  __musicHydratingForm?: boolean;
  __trpgHydratingForm?: boolean;
  __fcHydratingForm?: boolean;
  __idiomHydratingForm?: boolean;
  __qzHydratingForm?: boolean;
  __tabletopHydratingForm?: boolean;
}
interface Event {
  __v2AutoSaveHandled?: boolean;
}
interface HTMLElement {
  __appleHtmlSig?: string;
}
type AddonReply = { ok: boolean; error?: string };
type MusicPreferences = {
  defaultClipSec?: number;
  preferPlatform?: string;
  includeCover?: boolean;
  includeComments?: boolean;
};
type MusicReply = AddonReply & {
  enabled?: boolean;
  config?: MusicPreferences;
  credentials?: {
    hasNeteaseCookie?: boolean;
    neteaseMasked?: string;
    hasQqMusicCookie?: boolean;
    qqMasked?: string;
  };
};
type MusicTestReply = AddonReply & {
  song?: Partial<{
    platformName: string;
    platform: string;
    title: string;
    artists: string;
    album: string;
    durationFormatted: string;
    isVip: boolean;
    shareUrl: string;
  }>;
  audio?: Partial<{
    available: boolean;
    bytes: number;
    fullTrack: boolean;
    startSec: number;
    clipSec: number;
    isTrialClip: boolean;
    status: string;
  }>;
  lyricsPreview?: string[];
  hasTranslation?: boolean;
  hotCommentsCount?: number;
};
type TrpgPreferences = Partial<{
  enabled: boolean;
  personaRoastOnCrit: boolean;
  allowAiTools: boolean;
  ruleSet: string;
  copyPreset: string;
  allowGroups: string[];
}>;
type TrpgSheet = {
  attrs?: Record<string, number | string>;
  macros?: Record<string, string>;
  name: string;
  userId: string;
  boundSessions?: string[];
  boundPcName?: string;
  sessionKey: string;
};
type TrpgPack = {
  id: string;
  title: string;
  entryCount: number;
  fileName: string;
  builtin: boolean;
  group: string;
};
type TrpgDocs = { packs?: TrpgPack[]; totalEntries?: number };
type TrpgDeck = {
  id: string;
  title: string;
  fileName: string;
  builtin: boolean;
  publicKeys: string[];
  hiddenKeyCount: number;
};
type TrpgDecks = { decks?: TrpgDeck[]; publicKeys?: string[] };
type TrpgLogItem = {
  id: string;
  status: string;
  name: string;
  sessionKey: string;
  participants?: string[];
  lineCount: number;
  diceCount: number;
  oocCount: number;
};
type TrpgLogRow = { nickname?: string; IMUserId?: string; isDice?: boolean; message?: string };
type CheckPreferences = Partial<{
  enabled: boolean;
  autoSniff: boolean;
  allowGroups: string[];
  triggerKeywords: string[];
  cooldownSeconds: number;
  cacheHours: number;
}>;
type CheckRecord = { sessionKey: string; verdict: string; ts: number; reply: string; preview: string };
type IdiomPreferences = Partial<{
  allowGroups: string[];
  enabled: boolean;
  triggerKeywords: string[];
  cooldownSeconds: number;
  ownerAlwaysLlm: boolean;
  ownerSlashUseLlm: boolean;
  enableOnlineLookup: boolean;
  showDerivation: boolean;
  packAsForward: boolean;
  llmWhitelist: string[];
  llmStyle: string;
  replyPrefix: string;
}>;
type IdiomDictionary = {
  totalCount: number;
  builtinCount: number;
  customMode: string;
  customEnabled: boolean;
  customFileName: string;
  customCount: number;
};
type IdiomRecord = {
  sessionKey: string;
  ts: number;
  mode: string;
  word: string;
  sender: string;
  source: string;
  preview: string;
};
type IdiomReply = AddonReply & {
  triggered?: boolean;
  mode?: string;
  reason?: string;
  config?: IdiomPreferences;
  dictCount?: number;
  dictMeta?: IdiomDictionary;
  word?: string;
  source?: string;
  useLlm?: boolean;
  preview?: string;
  skipped?: number;
  count?: number;
};
type QzonePreferences = Partial<{
  enabled: boolean;
  cookieMode: string;
  dailyPostLimit: number;
  dailyInteractLimit: number;
  allowAutoSchedulePost: boolean;
  linkStudioSelfie: boolean;
  postImageMode: string;
  autoBrowseEnabled: boolean;
  fallbackLikeOnAuxError: boolean;
  recordSightingsToSharedMemory: boolean;
  replyToCommentsEnabled: boolean;
  minPostIntervalMin: number;
  postAgent: boolean;
  postNativeImage: boolean;
  postGalleryFallback: boolean;
  postSchedule: boolean;
  postPublic: boolean;
  browseVision: boolean;
  browseMain: boolean;
  autoPostHour: number;
  friendFilterMode: string;
  interactStrategy: string;
  commentProbability: number;
  browseActiveHours: string;
  browseMinIntervalMin: number;
  browseMaxIntervalMin: number;
  browseBatchSize: number;
  maxRepliesPerFeed: number;
  friendWhitelist: string[];
  friendBlacklist: string[];
  manualCookie: string;
  webhookUrl: string;
}>;
type QzoneStatus = {
  cliOnly?: boolean;
  cliMedia?: boolean;
  config?: QzonePreferences;
  credential?: { ready?: boolean; uin?: string; mode?: string };
  ledger?: Partial<{
    pausedReason: string;
    dateStr: string;
    posts: number;
    interactions: number;
    browsedCount: number;
    seenCount: number;
    autoPostedToday: boolean;
  }>;
  mcpToolActive?: boolean;
};
type QzoneReply = AddonReply &
  QzoneStatus & {
    source?: string;
    mode?: string;
    content?: string;
    mcpRefreshed?: boolean;
    uin?: string;
    feeds?: { uin: string; nickname?: string; content: string }[];
    receipt?: boolean;
    historyRunId?: string;
    statusCode?: number;
    skipped?: boolean;
    inspected?: number;
    liked?: number;
    commented?: number;
    paused?: boolean;
    tid?: string;
  };
type TabletopPreferences = Partial<{
  enabled: boolean;
  aiHost: boolean;
  allowPrefixlessTrigger: boolean;
  enabledGames: Record<string, boolean>;
  allowGroups: string[];
  idleTimeoutMinutes: number;
}>;
type GameTable = {
  gameType: string;
  game: string;
  gameLabel: string;
  expiresAt: number;
  sessionKey: string;
  playerCount: number;
  players: { seatNo: number; name: string }[];
  title: string;
  puzzleTitle: string;
  questionCount: number;
  hintsUsed: number;
  range: string;
  round: number;
  phase: string;
};
type GamePack = {
  title?: string;
  id: string;
  name: string;
  fileName: string;
  builtin: boolean;
  soupCount: number;
  pairCount: number;
  undercoverCount: number;
};
type GameCounts = Partial<{ soupCount: number; turtleSoups: number; pairCount: number; undercoverPairs: number }>;
type TabletopStatus = { activeTables?: GameTable[]; bank?: GameCounts; totals?: GameCounts; packs?: GamePack[] };

// ── 发言模式扩展二级页与玩法插件（音乐点歌 / TRPG 骰娘 / 基米求真 / QQ 空间，自 social-v2.js 拆分解耦） ──

// ── 网易云 / QQ 音乐听歌与点歌 · 独立二级设置页 ─────────────────────────────
function formatSheetAttrSummary(card: Partial<TrpgSheet> = {}) {
  const attrPairs = Object.entries(card.attrs || {}).map(([k, v]) => `${k}:${v}`);
  const macroPairs = Object.entries(card.macros || {}).map(([k, v]) => `&${k}=${v}`);
  const merged = [...attrPairs, ...macroPairs];
  return merged.length ? merged.join(' · ') : '（空卡）';
}

const TRPG_SPEAKER_PALETTE = [
  '#2563eb',
  '#059669',
  '#d97706',
  '#7c3aed',
  '#db2777',
  '#0891b2',
  '#4f46e5',
  '#b45309',
];
function pickTrpgSpeakerColor(name = '') {
  let h = 0;
  const s = String(name || '');
  for (let i = 0; i < s.length; i += 1) h = ((h << 5) - h + s.charCodeAt(i)) | 0;
  return TRPG_SPEAKER_PALETTE[Math.abs(h) % TRPG_SPEAKER_PALETTE.length]!;
}

// ── QQ 空间物理级分组热插拔面板控制 ──────────────────────────────────────────
let __qzFormHydrated = false;
let __qzCookieDirty = false;
let __qzEditSeq = 0;
function renderQzoneBadges(data: QzoneStatus) {
  const cfg = data.config || {};
  const cred = data.credential || {};
  const mcpBadge = document.getElementById('qzMcpBadge');
  if (mcpBadge) {
    const active = Boolean(data.mcpToolActive ?? cfg.enabled);
    mcpBadge.textContent = active ? '🟢 MCP：已挂载 qq_qzone' : '⏸ MCP：物理卸载 (0 Schema)';
    mcpBadge.className = active ? 'pill g' : 'pill';
  }
  const authBadge = document.getElementById('qzAuthBadge');
  if (authBadge) {
    authBadge.textContent = cred.ready
      ? `🔑 凭据就绪 (${cred.uin || cred.mode || 'ok'})`
      : `凭据通道：${cfg.cookieMode || 'onebot'}`;
    authBadge.className = cred.ready ? 'pill g' : 'pill';
  }
}
function renderQzoneEngineLimits(cliOnly = false, cliMedia = false) {
  const notice = document.getElementById('qzCliOnlyNotice');
  if (notice) {
    notice.hidden = !cliOnly;
    notice.textContent = cliMedia
      ? '主模型撰写和巡检通过本机 agy-cli 运行。请确认已登录，原生配图还需 image-generator，失败时沿用已选策略。'
      : '当前空间 CLI 功能不可用。请检查桥接版本、任务目录和机器人接入中的 agy CLI 路径。旧选项可取消。';
  }
  for (const id of ['qzPostAgent', 'qzPostNativeImage', 'qzBrowseMain']) {
    const field = document.getElementById(id) as HTMLInputElement | null;
    if (!field) continue;
    // Existing opt-ins must stay visible and revocable on a CLI-only server.
    field.disabled = cliOnly && !cliMedia && !field.checked;
    if (cliOnly) field.setAttribute('aria-describedby', 'qzCliOnlyNotice');
    else field.removeAttribute('aria-describedby');
    window.__lgToggleEngine?.syncInput?.(field);
  }
}

function renderQzoneSnapshot(data: QzoneStatus = {}, { fillForm = false } = {}) {
  const cfg = data.config || {};
  const ledger = data.ledger || {};
  renderQzoneBadges(data);
  const clearBtn = document.getElementById('qzClearPauseBtn') as HTMLButtonElement | null;
  if (clearBtn) clearBtn.hidden = !ledger.pausedReason;
  const sumEl = document.getElementById('qzLedgerSummary');
  if (sumEl) {
    const pausePart = ledger.pausedReason ? ` · ⚠️ 熔断：${ledger.pausedReason}` : '';
    sumEl.textContent = `今日账本 (${ledger.dateStr || '-'})：说说 ${ledger.posts ?? 0}/${cfg.dailyPostLimit ?? 3} · 互动 ${ledger.interactions ?? 0}/${cfg.dailyInteractLimit ?? 20} · 已刷动态 ${ledger.browsedCount ?? 0}（去重池 ${ledger.seenCount ?? 0}）· 日程定时已发：${ledger.autoPostedToday ? '是' : '否'}${pausePart}`;
  }
  if (fillForm) {
    if (typeof window !== 'undefined') window.__qzHydratingForm = true;
    try {
      const setChk = (id: string, v: unknown) => {
        const el = document.getElementById(id) as HTMLInputElement | null;
        if (el) {
          el.checked = Boolean(v);
          if (typeof window !== 'undefined') window.__lgToggleEngine?.syncInput?.(el);
        }
      };
      const setVal = (id: string, v: unknown) => {
        const el = document.getElementById(id) as HTMLInputElement | null;
        if (el && v !== undefined) el.value = String(v);
      };
      setChk('qzEnabled', cfg.enabled === true);
      setChk('qzAllowAutoSchedulePost', cfg.allowAutoSchedulePost === true);
      setChk('qzLinkStudioSelfie', cfg.linkStudioSelfie !== false);
      setVal('qzPostImageMode', cfg.postImageMode || (cfg.linkStudioSelfie === false ? 'none' : 'dynamic'));
      setChk('qzAutoBrowseEnabled', cfg.autoBrowseEnabled === true);
      setChk('qzFallbackLikeOnAuxError', cfg.fallbackLikeOnAuxError === true);
      setChk('qzRecordSightings', cfg.recordSightingsToSharedMemory !== false);
      setChk('qzReplyToCommentsEnabled', cfg.replyToCommentsEnabled === true);
      setVal('qzCookieMode', cfg.cookieMode || 'onebot');
      setVal('qzDailyPostLimit', cfg.dailyPostLimit ?? 3);
      setVal('qzMinPostIntervalMin', cfg.minPostIntervalMin ?? 30);
      setVal('qzDailyInteractLimit', cfg.dailyInteractLimit ?? 20);
      setChk('qzPostAgent', cfg.postAgent === true);
      setChk('qzPostNativeImage', cfg.postNativeImage === true);
      setChk('qzPostGalleryFallback', cfg.postGalleryFallback === true);
      setChk('qzPostSchedule', cfg.postSchedule !== false);
      setChk('qzPostPublic', cfg.postPublic === true);
      setChk('qzBrowseVision', cfg.browseVision === true);
      setChk('qzBrowseMain', cfg.browseMain === true);
      setVal('qzAutoPostHour', cfg.autoPostHour ?? 20);
      setVal('qzFriendFilterMode', cfg.friendFilterMode || 'all');
      setVal('qzInteractStrategy', cfg.interactStrategy || 'like_and_comment');
      setVal('qzCommentProbability', cfg.commentProbability ?? 0.35);
      setVal('qzBrowseActiveHours', cfg.browseActiveHours || '09:00-23:00');
      setVal('qzBrowseMinIntervalMin', cfg.browseMinIntervalMin ?? 30);
      setVal('qzBrowseMaxIntervalMin', cfg.browseMaxIntervalMin ?? 90);
      setVal('qzBrowseBatchSize', cfg.browseBatchSize ?? 5);
      setVal('qzMaxRepliesPerFeed', cfg.maxRepliesPerFeed ?? 2);
      setVal(
        'qzFriendWhitelist',
        Array.isArray(cfg.friendWhitelist) ? cfg.friendWhitelist.join(', ') : cfg.friendWhitelist || '',
      );
      setVal(
        'qzFriendBlacklist',
        Array.isArray(cfg.friendBlacklist) ? cfg.friendBlacklist.join(', ') : cfg.friendBlacklist || '',
      );
      setVal('qzManualCookie', cfg.manualCookie || '');
      setVal('qzWebhookUrl', cfg.webhookUrl || '');
      __qzFormHydrated = true;
      __qzCookieDirty = false;
    } finally {
      if (typeof window !== 'undefined') window.__qzHydratingForm = false;
    }
  }
  renderQzoneEngineLimits(data.cliOnly,data.cliMedia);
}

async function refreshQzoneBrowseHistory(selectedId?: string, requestId?: string | null) {
  return window.qzoneBrowseHistoryPanel?.refresh(selectedId, requestId);
}

async function loadQzoneStatus({ fillForm = false, verify = false } = {}) {
  const editSeq = __qzEditSeq;
  if (
    fillForm &&
    document.getElementById('section-v2-qzone')?.hidden === false &&
    (typeof currentV2AddonTab === 'undefined' || currentV2AddonTab === 'section-v2-qzone')
  ) {
    void refreshQzoneBrowseHistory();
  }
  try {
    const r = await api(verify ? '/api/qzone/status?verify=1' : '/api/qzone/status');
    if (r?.ok) renderQzoneSnapshot(r, { fillForm: Boolean(fillForm && editSeq === __qzEditSeq) });
  } catch {
    globalThis.noteFallback?.('social-v2-addons:fallback:loadQzoneStatus.api');
  }
}

let __qzAutoSaveTimer: number | null = null;
function qzoneNumber(id: string, fallback: number) {
  const field = document.getElementById(id) as HTMLInputElement | null;
  return Number(field?.value ?? fallback);
}
async function saveQzoneConfigFromUi({ silentToast = false } = {}) {
  if (silentToast && (!__qzFormHydrated || document.getElementById('section-v2-qzone')?.hidden)) {
    return;
  }
  const saveBtn = document.getElementById('qzSaveConfigBtn') as HTMLButtonElement | null;
  if (saveBtn) saveBtn.disabled = true;
  const msgEl = document.getElementById('qzStatusMsg');
  const editSeq = __qzEditSeq;
  try {
    const manualVal = (document.getElementById('qzManualCookie') as HTMLInputElement | null)?.value ?? '';
    const maxRepliesRaw = (document.getElementById('qzMaxRepliesPerFeed') as HTMLInputElement | null)?.value;
    const payload: Omit<QzonePreferences, 'friendWhitelist' | 'friendBlacklist'> & {
      friendWhitelist: string;
      friendBlacklist: string;
    } = {
      enabled: Boolean((document.getElementById('qzEnabled') as HTMLInputElement | null)?.checked),
      allowAutoSchedulePost: Boolean(
        (document.getElementById('qzAllowAutoSchedulePost') as HTMLInputElement | null)?.checked,
      ),
      linkStudioSelfie: Boolean(
        (document.getElementById('qzLinkStudioSelfie') as HTMLInputElement | null)?.checked,
      ),
      postImageMode: (document.getElementById('qzPostImageMode') as HTMLInputElement | null)?.value || 'dynamic',
      autoBrowseEnabled: Boolean(
        (document.getElementById('qzAutoBrowseEnabled') as HTMLInputElement | null)?.checked,
      ),
      fallbackLikeOnAuxError: Boolean(
        (document.getElementById('qzFallbackLikeOnAuxError') as HTMLInputElement | null)?.checked,
      ),
      recordSightingsToSharedMemory: Boolean(
        (document.getElementById('qzRecordSightings') as HTMLInputElement | null)?.checked,
      ),
      replyToCommentsEnabled: Boolean(
        (document.getElementById('qzReplyToCommentsEnabled') as HTMLInputElement | null)?.checked,
      ),
      cookieMode: (document.getElementById('qzCookieMode') as HTMLInputElement | null)?.value || 'onebot',
      dailyPostLimit: qzoneNumber('qzDailyPostLimit', 3),
      minPostIntervalMin: qzoneNumber('qzMinPostIntervalMin', 30),
      dailyInteractLimit: qzoneNumber('qzDailyInteractLimit', 20),
      postAgent: (document.getElementById('qzPostAgent') as HTMLInputElement | null)?.checked === true,
      postNativeImage: (document.getElementById('qzPostNativeImage') as HTMLInputElement | null)?.checked === true,
      postGalleryFallback: (document.getElementById('qzPostGalleryFallback') as HTMLInputElement | null)?.checked === true,
      postSchedule: (document.getElementById('qzPostSchedule') as HTMLInputElement | null)?.checked === true,
      postPublic: (document.getElementById('qzPostPublic') as HTMLInputElement | null)?.checked === true,
      browseVision: (document.getElementById('qzBrowseVision') as HTMLInputElement | null)?.checked === true,
      browseMain: (document.getElementById('qzBrowseMain') as HTMLInputElement | null)?.checked === true,
      autoPostHour: qzoneNumber('qzAutoPostHour', 20),
      friendFilterMode: (document.getElementById('qzFriendFilterMode') as HTMLInputElement | null)?.value || 'all',
      interactStrategy:
        (document.getElementById('qzInteractStrategy') as HTMLInputElement | null)?.value || 'like_and_comment',
      commentProbability: qzoneNumber('qzCommentProbability', 0.35),
      browseActiveHours:
        (document.getElementById('qzBrowseActiveHours') as HTMLInputElement | null)?.value?.trim() ||
        '09:00-23:00',
      browseMinIntervalMin: qzoneNumber('qzBrowseMinIntervalMin', 30),
      browseMaxIntervalMin: qzoneNumber('qzBrowseMaxIntervalMin', 90),
      browseBatchSize: qzoneNumber('qzBrowseBatchSize', 5),
      maxRepliesPerFeed: maxRepliesRaw === '' || maxRepliesRaw === undefined ? 2 : Number(maxRepliesRaw),
      friendWhitelist:
        (document.getElementById('qzFriendWhitelist') as HTMLInputElement | null)?.value?.trim() || '',
      friendBlacklist:
        (document.getElementById('qzFriendBlacklist') as HTMLInputElement | null)?.value?.trim() || '',
      webhookUrl: (document.getElementById('qzWebhookUrl') as HTMLInputElement | null)?.value?.trim() || '',
    };
    if (!silentToast || __qzCookieDirty || manualVal === '******') {
      payload.manualCookie = manualVal;
    }
    const r = await api('/api/qzone/config', 'POST', { config: payload });
    if (!r?.ok) throw new Error(r?.error || '保存失败');
    renderQzoneSnapshot(r, { fillForm: editSeq === __qzEditSeq });
    const refreshNote = r.mcpRefreshed ? '（MCP 热插拔已刷新）' : '';
    if (msgEl) {
      msgEl.textContent = `✅ 已自动保存${refreshNote}`;
      msgEl.className = 'meta ok';
    }
    if (typeof window !== 'undefined' && window.__lgAppleMotion?.showAutoSaveWhisper) {
      window.__lgAppleMotion.showAutoSaveWhisper('section-v2-qzone');
    }
    if (!silentToast || r.mcpRefreshed) showConsoleToast(`✅ QQ 空间配置已保存${refreshNote}`);
  } catch (err) {
    if (msgEl) {
      msgEl.textContent = '❌ ' + ((err as Error)?.message ?? err);
      msgEl.className = 'meta err';
    }
  } finally {
    if (saveBtn) saveBtn.disabled = false;
  }
}
(document.getElementById('qzManualCookie') as HTMLInputElement | null)?.addEventListener('keydown', () => {
  __qzCookieDirty = true;
});
(document.getElementById('qzManualCookie') as HTMLInputElement | null)?.addEventListener('paste', () => {
  __qzCookieDirty = true;
});
(document.getElementById('qzManualCookie') as HTMLInputElement | null)?.addEventListener('input', function () {
  if (typeof document !== 'undefined' && document.activeElement === this) __qzCookieDirty = true;
});
(document.getElementById('qzSaveConfigBtn') as HTMLButtonElement | null)?.addEventListener('click', function () {
  if (__qzAutoSaveTimer) {
    clearTimeout(__qzAutoSaveTimer);
    __qzAutoSaveTimer = null;
  }
  void saveQzoneConfigFromUi({ silentToast: false });
});
for (const id of [
  'qzEnabled',
  'qzAllowAutoSchedulePost',
  'qzLinkStudioSelfie',
  'qzPostImageMode',
  'qzAutoBrowseEnabled',
  'qzFallbackLikeOnAuxError',
  'qzRecordSightings',
  'qzReplyToCommentsEnabled',
  'qzCookieMode',
  'qzDailyPostLimit',
  'qzMinPostIntervalMin',
  'qzDailyInteractLimit',
  'qzPostAgent',
  'qzPostNativeImage',
  'qzPostGalleryFallback',
  'qzPostSchedule',
  'qzPostPublic',
  'qzBrowseVision',
  'qzBrowseMain',
  'qzAutoPostHour',
  'qzFriendFilterMode',
  'qzInteractStrategy',
  'qzCommentProbability',
  'qzBrowseActiveHours',
  'qzBrowseMinIntervalMin',
  'qzBrowseMaxIntervalMin',
  'qzBrowseBatchSize',
  'qzMaxRepliesPerFeed',
  'qzFriendWhitelist',
  'qzFriendBlacklist',
  'qzManualCookie',
  'qzWebhookUrl',
]) {
  document.getElementById(id)?.addEventListener('change', (ev) => {
    if (ev) ev.__v2AutoSaveHandled = true;
    if (typeof window !== 'undefined' && (window.__qzHydratingForm || window.__v2HydratingForm)) return;
    if (!__qzFormHydrated || document.getElementById('section-v2-qzone')?.hidden) return;
    __qzEditSeq += 1;
    if (id === 'qzLinkStudioSelfie') {
      const modeEl = document.getElementById('qzPostImageMode') as HTMLInputElement | null;
      const chkEl = document.getElementById('qzLinkStudioSelfie') as HTMLInputElement | null;
      if (modeEl && chkEl) {
        if (!chkEl.checked) modeEl.value = 'none';
        else if (modeEl.value === 'none') modeEl.value = 'dynamic';
      }
    } else if (id === 'qzPostImageMode') {
      const modeEl = document.getElementById('qzPostImageMode') as HTMLInputElement | null;
      const chkEl = document.getElementById('qzLinkStudioSelfie') as HTMLInputElement | null;
      if (modeEl && chkEl) chkEl.checked = modeEl.value !== 'none';
    }
    if (id === 'qzManualCookie' && !__qzCookieDirty) return;
    if (__qzAutoSaveTimer) clearTimeout(__qzAutoSaveTimer);
    __qzAutoSaveTimer = setTimeout(() => {
      __qzAutoSaveTimer = null;
      void saveQzoneConfigFromUi({ silentToast: true });
    }, 300);
  });
}

(document.getElementById('qzTestCookieBtn') as HTMLButtonElement | null)?.addEventListener(
  'click',
  async function () {
    (this as HTMLInputElement).disabled = true;
    const msgEl = document.getElementById('qzStatusMsg');
    try {
      const r = await api('/api/qzone/test-cookie', 'POST', {});
      if (!r?.ok) throw new Error(r?.error || '获取 Cookie 失败');
      if (msgEl) {
        msgEl.textContent = `✅ Cookie 有效 (QQ=${r.uin}, 来源=${r.source || r.mode})`;
        msgEl.className = 'meta ok';
      }
      await loadQzoneStatus({ fillForm: false });
    } catch (err) {
      if (msgEl) {
        msgEl.textContent = '❌ ' + ((err as Error)?.message ?? err);
        msgEl.className = 'meta err';
      }
    } finally {
      (this as HTMLInputElement).disabled = false;
    }
  },
);

(document.getElementById('qzListFriendFeedsBtn') as HTMLButtonElement | null)?.addEventListener(
  'click',
  async function () {
    (this as HTMLInputElement).disabled = true;
    const msgEl = document.getElementById('qzStatusMsg');
    try {
      const r = await api('/api/qzone/action', 'POST', {
        action: 'list_friend_feeds',
        count: 5,
        applyFilter: true,
      });
      if (!r?.ok) throw new Error(r?.error || '读取好友动态失败');
      const first =
        Array.isArray(r.feeds) && r.feeds[0]
          ? `最新：${r.feeds[0].nickname || r.feeds[0].uin}「${String(r.feeds[0].content || '').slice(0, 28)}」`
          : '暂无好友动态';
      if (msgEl) {
        msgEl.textContent = `已读取 ${r.feeds?.length ?? 0} 条好友动态（${first}）`;
        msgEl.className = 'meta ok';
      }
    } catch (err) {
      if (msgEl) {
        msgEl.textContent = String((err as Error)?.message ?? err);
        msgEl.className = 'meta err';
      }
    } finally {
      (this as HTMLInputElement).disabled = false;
    }
  },
);

async function runQzoneBrowseNow() {
  const buttons = ['qzAutoBrowseNowBtn', 'qzHistoryBrowse']
    .map((id) => document.getElementById(id))
    .filter((b): b is HTMLButtonElement => Boolean(b));
  if (buttons.some((button) => button.disabled)) return;
  for (const button of buttons) button.disabled = true;
  const msgEl = document.getElementById('qzStatusMsg');
  const panel = window.qzoneBrowseHistoryPanel;
  panel?.status('正在刷空间，等待本轮互动完成…');
  let selectedId;
  let pendingId;
  try {
    pendingId = Array.from(crypto.getRandomValues(new Uint32Array(4)), (n) =>
      n.toString(16).padStart(8, '0'),
    ).join('');
    const r = await api('/api/qzone/action', 'POST', { action: 'auto_browse_now', requestId: pendingId });
    // 同一请求直连重试仅返回回执，保留 pendingId 由 finally 接续查询。
    if (r?.receipt) return;
    selectedId = r?.historyRunId;
    if (r?.ok || r?.skipped || r?.statusCode === 409 || selectedId) pendingId = null;
    if (!r?.ok) throw new Error(r?.error || '试刷好友动态失败');
    const message =
      `已巡逻 ${r.inspected ?? 0} 条动态（点赞 ${r.liked ?? 0}，评论 ${r.commented ?? 0}）` +
      (r.paused ? '，触发风控，已暂停' : '');
    if (msgEl) {
      msgEl.textContent = message;
      msgEl.className = r.paused ? 'meta err' : 'meta ok';
    }
    panel?.status(message + (selectedId ? '' : '，本轮未新增历史'), r.paused);
  } catch (err) {
    const message = pendingId ? '本次结果未确认，请查看围观面板。' : String((err as Error)?.message ?? err);
    if (msgEl) {
      msgEl.textContent = message;
      msgEl.className = 'meta err';
    }
    panel?.status(message, true);
  } finally {
    try {
      if (selectedId || pendingId) {
        const matched = await refreshQzoneBrowseHistory(selectedId, pendingId);
        if (pendingId && matched && msgEl) {
          msgEl.textContent = '已找到本次试刷记录，请查看围观面板。';
          msgEl.className = 'meta ok';
        }
      }
      await loadQzoneStatus({ fillForm: false });
    } finally {
      for (const button of buttons) button.disabled = false;
    }
  }
}
(document.getElementById('qzAutoBrowseNowBtn') as HTMLButtonElement | null)?.addEventListener(
  'click',
  runQzoneBrowseNow,
);
document.getElementById('qzHistoryBrowse')?.addEventListener('click', runQzoneBrowseNow);

(document.getElementById('qzListFeedsBtn') as HTMLButtonElement | null)?.addEventListener(
  'click',
  async function () {
    (this as HTMLInputElement).disabled = true;
    const msgEl = document.getElementById('qzStatusMsg');
    try {
      const r = await api('/api/qzone/action', 'POST', { action: 'list_feeds', count: 3 });
      if (!r?.ok) throw new Error(r?.error || '读取说说失败');
      const first = Array.isArray(r.feeds) && r.feeds[0] ? `最新：${r.feeds[0].content.slice(0, 32)}` : '暂无说说';
      if (msgEl) {
        msgEl.textContent = `✅ 读取到 ${r.feeds?.length ?? 0} 条说说（${first}）`;
        msgEl.className = 'meta ok';
      }
    } catch (err) {
      if (msgEl) {
        msgEl.textContent = '❌ ' + ((err as Error)?.message ?? err);
        msgEl.className = 'meta err';
      }
    } finally {
      (this as HTMLInputElement).disabled = false;
    }
  },
);

(document.getElementById('qzClearPauseBtn') as HTMLButtonElement | null)?.addEventListener(
  'click',
  async function () {
    await api('/api/qzone/clear-pause', 'POST', {});
    await loadQzoneStatus({ fillForm: false });
    showConsoleToast('🔓 已解除空间风控熔断');
  },
);

(document.getElementById('qzQuickPostBtn') as HTMLButtonElement | null)?.addEventListener(
  'click',
  async function () {
    const input = document.getElementById('qzQuickPostInput') as HTMLInputElement | null;
    const content = String(input?.value || '').trim();
    if (!content) {
      showConsoleToast('请先输入说说内容');
      return;
    }
    (this as HTMLInputElement).disabled = true;
    const msgEl = document.getElementById('qzStatusMsg');
    try {
      const r = await api('/api/qzone/action', 'POST', { action: 'publish', content });
      if (!r?.ok) throw new Error(r?.error || '发布失败');
      if (input) input.value = '';
      if (msgEl) {
        msgEl.textContent = `✅ 已发布说说 (tid=${r.tid || 'ok'})`;
        msgEl.className = 'meta ok';
      }
      await loadQzoneStatus({ fillForm: false });
    } catch (err) {
      if (msgEl) {
        msgEl.textContent = '❌ ' + ((err as Error)?.message ?? err);
        msgEl.className = 'meta err';
      }
    } finally {
      (this as HTMLInputElement).disabled = false;
    }
  },
);

(document.getElementById('qzAutoPostNowBtn') as HTMLButtonElement | null)?.addEventListener(
  'click',
  async function () {
    (this as HTMLInputElement).disabled = true;
    const msgEl = document.getElementById('qzStatusMsg');
    try {
      const r = await api('/api/qzone/action', 'POST', { action: 'auto_post_now' });
      if (!r?.ok) throw new Error(r?.error || '试发日程说说失败');
      if (msgEl) {
        msgEl.textContent = `✅ 已发日程说说：${String(r.content || '').slice(0, 36)}`;
        msgEl.className = 'meta ok';
      }
      await loadQzoneStatus({ fillForm: false });
    } catch (err) {
      if (msgEl) {
        msgEl.textContent = '❌ ' + ((err as Error)?.message ?? err);
        msgEl.className = 'meta err';
      }
    } finally {
      (this as HTMLInputElement).disabled = false;
    }
  },
);
void loadQzoneStatus({ fillForm: true });

// 结束前蹲守观察时长：边界修正后单独即时保存，卡片框与高级设置框双向联动。
for (const id of ['v2PreSleepWaitCardMin', 'v2PreSleepWaitMin']) {
  document.getElementById(id)?.addEventListener('change', async (ev) => {
    if (typeof window !== 'undefined' && window.__v2HydratingForm) return;
    let minVal = Number((ev.target as HTMLInputElement)?.value);
    if (!Number.isFinite(minVal) || minVal <= 0) minVal = 5;
    minVal = Math.min(30, Math.max(0.5, Math.round(minVal * 10) / 10));
    syncPreSleepWaitUi(minVal);
    try {
      const r = await api('/api/socialV2/config', 'POST', {
        wake: { preSleepWaitMs: Math.round(minVal * 60000) },
        activePreset: '',
      });
      if (r?.ok) markV2ManualPresetState();
      showConsoleToast(
        r?.ok
          ? `✅ 结束前蹲守时长已设为 ${formatPreSleepHintText(minVal)}`
          : '❌ 保存失败：' + (r?.error || '未知错误'),
      );
    } catch (err) {
      showConsoleToast('❌ 保存失败：' + ((err as Error)?.message ?? err));
    }
  });
}
document.getElementById('v2HubBody')?.addEventListener('click', (ev) => {
  if ((ev.target as HTMLInputElement).closest<HTMLButtonElement>('[data-open-proactive-groups]'))
    void openProactiveGroups();
  if ((ev.target as HTMLInputElement).closest<HTMLButtonElement>('[data-open-proactive-owner]'))
    void openOwnerProactivePage();
  if ((ev.target as HTMLInputElement).closest<HTMLButtonElement>('[data-open-proactive-friends]'))
    void openFriendProactivePage();
  if (
    (ev.target as HTMLInputElement).closest<HTMLButtonElement>('[data-open-music-config]') &&
    typeof openMusicConfigPage === 'function'
  )
    void openMusicConfigPage();
  if (
    (ev.target as HTMLInputElement).closest<HTMLButtonElement>('[data-open-tts-studio]') &&
    typeof setConsolePage === 'function'
  ) {
    setConsolePage('persona', { focus: true, target: 'section-voice-tts' });
    if (typeof setPersonaMainTab === 'function') setPersonaMainTab('voice');
  }
});
