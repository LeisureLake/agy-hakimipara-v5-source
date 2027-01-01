import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { serializeSearchState, serpUsage } from './serpapi-quota.js';
import type { Request, Response, Tools } from './contracts/http.js';
import { normalizeReverseImageSearchConfig } from './p2-enhancements.js';
import { publishAtomicText } from './v5/atomic-json-writer.js';

type SettingsData = Record<string, unknown>;
type Local = ReturnType<typeof normalize>;
const snapshots = new Map<string, Local>();

function fileName(stateDir: string) {
  if (!stateDir) throw new Error('Missing state directory');
  return path.resolve(stateDir, 'reverse-image-search.json');
}

function isObject(raw: unknown): raw is SettingsData {
  return !!raw && typeof raw === 'object' && !Array.isArray(raw);
}

async function readLocal(file: string): Promise<SettingsData> {
  try {
    const stat = await fs.lstat(file);
    if (!stat.isFile() || stat.nlink !== 1 || stat.size > 65536) throw new Error('Invalid settings file');
    const raw: unknown = JSON.parse(await fs.readFile(file, 'utf8'));
    if (!isObject(raw)) throw new Error('Invalid settings');
    normalize(raw);
    return raw;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return {};
    snapshots.delete(file);
    throw err;
  }
}

function searchEngine(raw: SettingsData): 'lens' | 'google_vision' {
  // A legacy permission was granted only to Vision, including if temporarily disabled.
  if (raw.engine === undefined) return raw.enabled || raw.allowPublicUpload || raw.apiKey ? 'google_vision' : 'lens';
  if (raw.engine === 'lens' || raw.engine === 'google_vision') return raw.engine;
  throw new Error('Invalid search engine');
}

const limits = {serpDailyLimit: [8,10000], serpMonthlyLimit: [240,100000]} as const;
function budget(raw: SettingsData, key: keyof typeof limits) {
  const n = raw[key];
  if (n === undefined) return limits[key][0];
  if (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > limits[key][1]) throw Error('Invalid search budget');
  return n;
}

function fallbackOptions(raw: SettingsData) {
  return {
    persistentCacheEnabled: raw.cacheEnabled !== false && raw.persistentCacheEnabled === true,
    cacheRevision: typeof raw.cacheRevision === 'string' ? raw.cacheRevision : '',
    naturalLanguageEnabled: raw.naturalLanguageEnabled === true,
    serpApiFallback: raw.engine === 'lens' && raw.serpApiFallback === true && raw.visionFallback !== true,
    serpApiKey: typeof raw.serpApiKey === 'string' ? raw.serpApiKey.trim() : '',
    serpDailyLimit: budget(raw,'serpDailyLimit'), serpMonthlyLimit: budget(raw,'serpMonthlyLimit'),
  };
}

function serviceOptions(raw: SettingsData) {
  const smartRouting = raw.smartRouting !== false;
  return {
    prewarmEnabled: raw.prewarmEnabled !== false,
    cacheEnabled: raw.cacheEnabled !== false,
    smartRouting,
    traceMoeEnabled: smartRouting && raw.traceMoeEnabled === true,
    sauceNaoEnabled: smartRouting && raw.sauceNaoEnabled === true,
    sauceApiKey: typeof raw.sauceApiKey === 'string' ? raw.sauceApiKey.trim() : '',
  };
}

function normalize(raw: SettingsData) {
  const engine = searchEngine(raw);
  const options = normalizeReverseImageSearchConfig({
    enabled: raw.enabled === true, allowPublicUpload: raw.allowPublicUpload === true,
    maxResultsPerEngine: Number(raw.maxResultsPerEngine),
  });
  return {
    ...serviceOptions(raw), ...fallbackOptions(raw), enabled: options.enabled, engine,
    visionFallback: raw.engine === 'lens' && raw.visionFallback === true,
    allowPublicUpload: options.allowPublicUpload,
    allowMembers: raw.allowMembers === true,
    maxResultsPerEngine: Math.min(5, options.maxResultsPerEngine),
    apiKey: typeof raw.apiKey === 'string' ? raw.apiKey.trim() : '',
  };
}

function effective(local: Local) {
  const envKey = process.env.HAKIMI_GOOGLE_VISION_API_KEY?.trim();
  const serpKey = process.env.HAKIMI_SERPAPI_KEY?.trim();
  const sauceKey = process.env.HAKIMI_SAUCENAO_API_KEY?.trim();
  return {
    ...local,
    serpApiKey: serpKey || local.serpApiKey,
    serpKeySource: serpKey ? 'env' : local.serpApiKey ? 'file' : 'none',
    sauceApiKey: sauceKey || local.sauceApiKey,
    sauceKeySource: sauceKey ? 'env' : local.sauceApiKey ? 'file' : 'none',
    apiKey: envKey || local.apiKey,
    keySource: envKey ? 'env' : local.apiKey ? 'file' : 'none',
  };
}

// Queue guards need a synchronous decision. A cold or failed read never grants access.
export function readReverseImageSettings(stateDir: string) {
  return effective(snapshots.get(fileName(stateDir)) ?? normalize({}));
}

export async function reloadReverseImageSettings(stateDir: string) {
  const file = fileName(stateDir);
  return serializeSearchState(file, async () => {
    const local = normalize(await readLocal(file));
    snapshots.set(file, local);
    return effective(local);
  });
}

function publicView(settings: ReturnType<typeof effective>) {
  const {
    persistentCacheEnabled, naturalLanguageEnabled, serpApiFallback, serpKeySource, serpDailyLimit, serpMonthlyLimit,
    engine, enabled, prewarmEnabled, cacheEnabled, smartRouting, traceMoeEnabled, sauceNaoEnabled,
    visionFallback, allowPublicUpload, allowMembers, maxResultsPerEngine, keySource, sauceKeySource,
  } = settings;
  return {
    persistentCacheEnabled, naturalLanguageEnabled, serpApiFallback, serpKeySource, serpDailyLimit, serpMonthlyLimit,
    engine, enabled, prewarmEnabled, cacheEnabled, smartRouting, traceMoeEnabled, sauceNaoEnabled,
    visionFallback, allowPublicUpload, allowMembers, maxResultsPerEngine, keySource, sauceKeySource,
    hasSerpApiKey: Boolean(settings.serpApiKey), hasApiKey: Boolean(settings.apiKey), hasSauceApiKey: Boolean(settings.sauceApiKey),
  };
}

function invalidInput(input: SettingsData) {
  if ('engine' in input && !['google_vision', 'lens'].some(engine => engine === input.engine)) return '不支持该搜图引擎。';
  for (const flag of ['persistentCacheEnabled','naturalLanguageEnabled','serpApiFallback','clearSerpApiKey','enabled', 'visionFallback', 'allowPublicUpload', 'allowMembers', 'clearApiKey',
    'prewarmEnabled', 'cacheEnabled', 'smartRouting', 'traceMoeEnabled', 'sauceNaoEnabled', 'clearSauceApiKey']) {
    if (flag in input && typeof input[flag] !== 'boolean') return '请检查开关值。';
  }
  const n = input.maxResultsPerEngine;
  if (n !== undefined && (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > 5)) return '结果数量应为 1 至 5 的整数。';
  return validateCredentials(input);
}

function validateCredentials(input: SettingsData) {
  try {
    budget(input, 'serpDailyLimit');
    budget(input, 'serpMonthlyLimit');
  } catch { return '请检查 SerpApi 每日和每月限额。'; }
  for (const field of ['apiKey', 'sauceApiKey', 'serpApiKey']) {
    const key = input[field];
    if (field in input && !validKey(key)) return '密钥格式不正确。';
  }
  return '';
}

function validKey(key: unknown) {
  return typeof key === 'string' && /^[\x21-\x7e]{0,256}$/.test(key.trim());
}

function authorizationError(settings: ReturnType<typeof effective>) {
  if (settings.serpApiFallback && !settings.serpApiKey) return '请配置 SerpApi 密钥，或关闭备用。';
  if (settings.sauceNaoEnabled && !settings.sauceApiKey) return '请配置 SauceNAO 密钥，或关闭插画搜索。';
  if (settings.enabled && !settings.allowPublicUpload) return '启用前须允许将指定图片发送给 Google。';
  if (settings.enabled && (settings.engine === 'google_vision' || settings.visionFallback) && !settings.apiKey) {
    return '请先配置 Google Cloud Vision API 密钥，或只使用 Lens。';
  }
  return '';
}

function mergeCredentials(local:Local, input:SettingsData) {
  const current = effective(local);
  const fields: SettingsData = { ...local, ...input };
  for (const [field, clear, source] of [
    ['serpApiKey', 'clearSerpApiKey', current.serpKeySource],
    ['apiKey', 'clearApiKey', current.keySource],
    ['sauceApiKey', 'clearSauceApiKey', current.sauceKeySource],
  ] as const) {
    const key = String(input[field] ?? '').trim();
    if (key && (input[clear] || source === 'env')) return '当前无法替换本地密钥。';
    fields[field] = input[clear] ? '' : key || local[field];
  }
  return fields;
}

function mergeSettings(local: Local, input: SettingsData, hasEngine: boolean) {
  const fields = mergeCredentials(local,input);
  if (typeof fields === 'string') return fields;
  if (!hasEngine && isLegacyVision(input)) fields.engine = 'google_vision';
  if (input.clearSerpApiKey) fields.serpApiFallback = false;
  if (input.clearApiKey) fields.visionFallback = false;
  if (fields.engine === 'lens' && fields.visionFallback && fields.serpApiFallback) return '只能选择一个 Lens 备用服务。';
  fields.cacheRevision = randomUUID();
  const next = normalize(fields);
  if (input.clearSauceApiKey) next.sauceNaoEnabled = false;
  if (input.clearApiKey) {
    next.visionFallback = false;
    if (next.engine === 'google_vision') Object.assign(next, { enabled: false, allowPublicUpload: false, allowMembers: false });
  }
  return next;
}

function isLegacyVision(input: SettingsData) {
  return input.enabled && input.apiKey && !('engine' in input) && !('visionFallback' in input);
}

type SettingsContext = { STATE_DIR: string; onImageSearchSettingsChanged?: () => void };
async function saveSettings(ctx: SettingsContext, input: SettingsData) {
  const file = fileName(ctx.STATE_DIR);
  return serializeSearchState(file, async () => {
    const raw = await readLocal(file);
    const local = normalize(raw);
    const next = mergeSettings(local, input, 'engine' in raw);
    if (typeof next === 'string') return next;
    const settings = effective(next);
    const error = authorizationError(settings);
    if (error) return error;
    await publishAtomicText(file, JSON.stringify({ ...raw, ...next }) + '\n');
    snapshots.set(file, next);
    ctx.onImageSearchSettingsChanged?.();
    return settings;
  });
}

export function createReverseImageRoutes(ctx: SettingsContext) {
  return async (req: Request, _res: Response, url: URL, { readBody, sendJson, consoleAuthenticated }: Tools & { consoleAuthenticated?: boolean }) => {
    if (url.pathname !== '/api/reverse-image-search/config') return false;
    const fail = (error: string, status = 400) => { sendJson({ ok: false, error }, status); return true; };
    if (consoleAuthenticated !== true || req.headers['x-agent-token'] !== undefined || req.headers['x-agent-call'] !== undefined) {
      return fail('仅控制台管理员可设置以图搜图。', 403);
    }
    if (req.method !== 'GET' && req.method !== 'POST') return fail('不支持该方法。', 405);
    let input: unknown;
    if (req.method === 'POST') {
      try { input = await readBody({ maxBytes: 4096 }); }
      catch { return fail('请检查搜图设置的格式和长度。'); }
      if (!isObject(input)) return fail('设置格式错误。');
      const error = invalidInput(input);
      if (error) return fail(error);
    }
    try {
      const settings = isObject(input) ? await saveSettings(ctx, input) : await reloadReverseImageSettings(ctx.STATE_DIR);
      if (typeof settings === 'string') return fail(settings);
      sendJson({ ok: true, config: { ...publicView(settings), ...await serpUsage(ctx.STATE_DIR) } });
      return true;
    } catch {
      return fail('无法读写本地搜图设置，请检查数据目录权限和文件格式。', 500);
    }
  };
}
