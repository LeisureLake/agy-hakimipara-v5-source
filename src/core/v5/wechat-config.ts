import fs from 'node:fs';
import path from 'node:path';
import { DEFAULT_ONEBOT_LAUNCHER_CONFIG, normalizeOneBotLauncherConfig } from '../onebot-launcher.js';
import { DEFAULT_WHALE_WEBHOOK_CONFIG, normalizeWhaleWebhookConfig } from '../whale-wechat-adapter.js';

type Row = Record<string, unknown>;

export const DEFAULT_WECHAT_CONFIG = Object.freeze({
  enabled: false,
  autoStart: false,
  selfName: '微信哈基米',
  ownerWechatId: '',
  watch: '',
  reversePath: '/onebot/v11/wechat',
  launcher: DEFAULT_ONEBOT_LAUNCHER_CONFIG,
  whaleWebhook: DEFAULT_WHALE_WEBHOOK_CONFIG,
});

/** Resolve a bundled desktop bridge without changing saved preferences when switching installations. */
export function resolveBundledWechatBridge(codeRoot: string, preference?: unknown) {
  const legacy = path.resolve(codeRoot, 'sidecars', 'wechat-bridge', 'bridge.mjs');
  let legacyDesktopAvailable = false;
  try {
    if (fs.statSync(legacy, { throwIfNoEntry: false })?.isFile()) {
      const fd = fs.openSync(legacy, 'r');
      try {
        const head = Buffer.alloc(192);
        const count = fs.readSync(fd, head, 0, head.length, 0);
        const header = head.subarray(0, count).toString('utf8');
        legacyDesktopAvailable = !header.includes('export const WECHAT_BRIDGE_V5 = true');
      } finally {
        fs.closeSync(fd);
      }
    }
  } catch {
    // A missing or unreadable legacy launcher should not disable the bundled TypeScript driver.
    legacyDesktopAvailable = false;
  }
  const typescript = preference === 'typescript' || !legacyDesktopAvailable;
  return {
    script: typescript ? path.resolve(codeRoot, 'src', 'v5', 'wechat-bridge.js') : legacy,
    legacyDesktopAvailable,
    typescript,
  };
}

export function normalizeWechatConfig(raw: Row = {}, existing: Row = DEFAULT_WECHAT_CONFIG) {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const prev: Row = existing && typeof existing === 'object' ? existing : DEFAULT_WECHAT_CONFIG;
  const revRaw = String(src.reversePath !== undefined ? src.reversePath : prev.reversePath || '/onebot/v11/wechat').trim();
  const reversePath = (revRaw.startsWith('/') ? revRaw : `/${revRaw}`).replace(/\/+$/, '') || '/onebot/v11/wechat';
  const rawOwnerWx = String(src.ownerWechatId !== undefined ? src.ownerWechatId : prev.ownerWechatId || '').trim();
  const ownerWechatId = rawOwnerWx
    .replace(/^wechat:private:/i, '')
    .trim()
    .slice(0, 64);
  return {
    enabled: src.enabled !== undefined ? Boolean(src.enabled) : Boolean(prev.enabled),
    autoStart: src.autoStart !== undefined ? Boolean(src.autoStart) : Boolean(prev.autoStart),
    selfName:
      String(src.selfName !== undefined ? src.selfName : prev.selfName || '微信哈基米')
        .trim()
        .slice(0, 40) || '微信哈基米',
    ownerWechatId,
    ...((src.desktopBridge === undefined ? prev.desktopBridge : src.desktopBridge) === 'typescript' ? { desktopBridge: 'typescript' as const } : {}),
    watch: String(src.watch !== undefined ? src.watch : prev.watch || '')
      .trim()
      .slice(0, 500),
    reversePath,
    launcher: normalizeOneBotLauncherConfig(
      src.launcher !== undefined ? src.launcher : (prev.launcher ?? DEFAULT_ONEBOT_LAUNCHER_CONFIG),
      (prev.launcher as object) ?? DEFAULT_ONEBOT_LAUNCHER_CONFIG,
    ),
    whaleWebhook: normalizeWhaleWebhookConfig(
      src.whaleWebhook !== undefined ? src.whaleWebhook : (prev.whaleWebhook ?? DEFAULT_WHALE_WEBHOOK_CONFIG),
      (prev.whaleWebhook as object) ?? DEFAULT_WHALE_WEBHOOK_CONFIG,
    ),
  };
}
