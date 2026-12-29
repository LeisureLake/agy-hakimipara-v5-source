import { DEFAULT_LOCAL_ASR_ENDPOINT, DEFAULT_SMART_CHIME_CONFIG } from './group-defaults.js';
export { DEFAULT_LOCAL_ASR_ENDPOINT, DEFAULT_SMART_CHIME_CONFIG };
import type { SmartConfig } from '../group-enhancements-contracts.js';

function isPlainObjSC(val: unknown): val is SmartConfig {
  return Boolean(val && typeof val === 'object' && !Array.isArray(val));
}

export function clampProbSC(val: unknown, fallback: number) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.round(Math.min(1, Math.max(0, n)) * 1000) / 1000;
}

function clampIntSC(val: unknown, min: number, max: number, fallback: number) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

type NumericSetting = {
  [K in keyof SmartConfig]-?: Required<SmartConfig>[K] extends number ? K : never;
}[keyof SmartConfig];

export function normalizeSmartChimeConfig(raw: unknown = {}, base: SmartConfig = DEFAULT_SMART_CHIME_CONFIG) {
  const b: Required<SmartConfig> = isPlainObjSC(base)
    ? { ...DEFAULT_SMART_CHIME_CONFIG, ...base }
    : { ...DEFAULT_SMART_CHIME_CONFIG };
  const r = isPlainObjSC(raw) ? raw : {};
  // Nullish values inherit the profile. Malformed non-null values use the factory default.
  const probability = (key: NumericSetting) =>
    clampProbSC(r[key] ?? b[key], DEFAULT_SMART_CHIME_CONFIG[key]);
  const integer = (key: NumericSetting, min: number, max: number) =>
    clampIntSC(r[key] ?? b[key], min, max, DEFAULT_SMART_CHIME_CONFIG[key]);
  const endpointRaw = typeof r.asrEndpoint === 'string' ? r.asrEndpoint.trim() : '';
  const modelRaw = typeof r.asrModel === 'string' ? r.asrModel.trim() : '';

  return {
    autoAsrEnabled: r.autoAsrEnabled !== undefined ? r.autoAsrEnabled !== false : b.autoAsrEnabled !== false,
    asrEndpoint: (endpointRaw || b.asrEndpoint || DEFAULT_LOCAL_ASR_ENDPOINT).slice(0, 300),
    asrModel: (modelRaw || b.asrModel || DEFAULT_SMART_CHIME_CONFIG.asrModel).slice(0, 160),
    asrTimeoutMs: integer('asrTimeoutMs', 2000, 60000),
    chimeProbability: probability('chimeProbability'),
    topicRelevanceThreshold: probability('topicRelevanceThreshold'),
    privateAutoVoiceProb: probability('privateAutoVoiceProb'),
    groupAutoVoiceProb: probability('groupAutoVoiceProb'),
    privateAutoStickerProb: probability('privateAutoStickerProb'),
    groupAutoStickerProb: probability('groupAutoStickerProb'),
    chimeCooldownSec: integer('chimeCooldownSec', 0, 3600),
    nonOwnerHourlyCap: integer('nonOwnerHourlyCap', 0, 500),
    streakMaxReplies: integer('streakMaxReplies', 0, 50),
    streakWindowSec: integer('streakWindowSec', 10, 3600),
    burstMaxReplies: integer('burstMaxReplies', 0, 200),
    burstWindowSec: integer('burstWindowSec', 10, 3600),
    noOwnerStreakBrake: integer('noOwnerStreakBrake', 0, 200),
    noOwnerBrakeWindowSec: integer('noOwnerBrakeWindowSec', 0, 86400),
    followUpWindowSec: integer('followUpWindowSec', 0, 600),
    followUpCooldownSec: integer('followUpCooldownSec', 0, 60),
    followUpBoostProb: probability('followUpBoostProb'),
    followUpRelevanceDiscount: probability('followUpRelevanceDiscount'),
    autoVoiceMaxChars: integer('autoVoiceMaxChars', 5, 300),
    autoVoiceTimeoutMs: integer('autoVoiceTimeoutMs', 500, 20000),
    nightQuietStartHour: integer('nightQuietStartHour', 0, 24),
    nightQuietEndHour: integer('nightQuietEndHour', 0, 24),
  };
}
