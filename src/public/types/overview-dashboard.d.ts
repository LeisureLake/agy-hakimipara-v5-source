declare namespace overviewDataChanged {
  let snapshots: WeakMap<HTMLElement, string> | undefined;
}
type OvTiming = { p50: number; p95: number; n: number };
type OvTimings = Record<string, OvTiming>;
type OvCohort = { n: number; backend: string; conversation: string; stages?: OvTimings };
type OvPerf = {
  stages?: OvTimings;
  qqFirstReply?: OvCohort[];
  counts?: Record<string, number>;
  replyTrend?: { recent: Record<string, number>; previous: Record<string, number> };
  groups?: Record<string, Record<string, { stages?: OvTimings }>>;
  n?: number;
  cacheLatency?: Record<string, { requestToTextMs?: OvTiming; endToEndMs?: OvTiming; n: number }>;
  slow?: {
    causes?: { stage: string; n: number }[];
    thresholdMs: number;
    n: number;
    worst?: { stage: string; total: number; ms: number; model: string; ts: number }[];
  };
};
type OvConcurrency = {
  loop?: number;
  live: Record<string, number>;
  peak: Record<string, number>;
  stages: OvTimings;
  top: { label: string; wait?: OvTiming; model?: OvTiming; total: OvTiming }[];
  merged: number;
  pauses: number;
  promotions?: number;
  trajectoryHits?: number;
  trajectoryReads?: number;
  cap: number;
};
type OvDelivery = Record<
  | 'endToEndMs'
  | 'retryWaitMs'
  | 'intakeMs'
  | 'debounceMs'
  | 'prepareMs'
  | 'queueMs'
  | 'beforeSendMs'
  | 'sendQueueMs'
  | 'transportMs',
  OvTiming
> & {
  sampleCount: number;
  retryCount: number;
  outboundCount: number;
  breakdown: Record<string, OvTiming & { sampleCount: number }>;
};
type OvSpeed = {
  concurrency?: OvConcurrency;
  performance?: OvPerf;
  transcriptSource?: Record<string, number>;
  stages?: Record<string, number>;
  tools?: Record<string, number>;
  delivery?: OvDelivery;
  savedLeadMs?: number;
  streamedFirstBubbleTurns?: number;
  sentenceSplitStreamTurns?: number;
  streamHitRatePct?: number;
};
type OvObs = {
  quotaBrake?: { active?: boolean; reason?: string };
  uptimeSec?: number;
  turns?: { replied?: number; silent?: number; replyRatePct?: number };
  latency?: { sampleCount?: number; avgMs?: number };
  memory?: { rssMb?: number };
  modules?: { id: string; ok: boolean; detail?: string }[];
  clientLsSpeedup?: OvSpeed;
};
type OvConfig = V2PresetData &
  V2ExtraSettings & {
    activePreset?: string;
    enabled?: boolean;
    wake?: Partial<{
      sessionWakeOverrides: SessionWakeOverride;
      sessionHintOverrides: Record<string, Partial<SessionHints>>;
      recommendedProbability: number;
      maxWakePerHour: number;
      preSleepWaitEnabled: boolean;
      participationHintEnabled: boolean;
      proactiveHintEnabled: boolean;
    }>;
    proactive?: Partial<{
      enabled: boolean;
      ownerPrivateEnabled: boolean;
      checkIntervalMinMs: number;
      checkIntervalMaxMs: number;
    }>;
    sticker?: KaomojiConfig;
    kaomoji?: KaomojiConfig;
    voice?: { tts?: { enabled?: boolean; engine?: string; spontaneousSpeak?: boolean } };
    smartChime?: { privateAutoVoiceProb?: number; groupAutoVoiceProb?: number };
    factCheck?: { enabled?: boolean };
    send?: { burstEnabled?: boolean };
    tools?: Record<string, boolean>;
    fastPath?: Record<string, boolean>;
  };
type OvWakeHourly = { usedMax?: number; limit?: number; usedTotal?: number };
type OvConfigReply = V2PresetReply & {
  maxConcurrentTurns?: number;
  config?: OvConfig;
  wakeHourly?: OvWakeHourly;
  slang?: SlangConfig;
};
type OvMemory = { ok?: boolean; counts?: Record<string, number>; profiles?: ProfileView[] };
type OvStatus = {
  observability?: OvObs;
  socialV2Paused?: boolean;
  bilibili?: { loggedIn?: boolean; enabled?: boolean; quota?: { commentsLimit?: number; commentsUsed?: number } };
  wechat?: { enabled?: boolean; connected?: boolean; lastPacketAt?: number };
};
type OvMusic = {
  loggedIn?: boolean;
  room?: { active?: boolean; playing?: boolean; track?: { name?: string } };
  profile?: { nickname?: string };
};
type OvLiveTurn = {
  turnKey: string;
  sessionKey: string;
  model: string;
  ts: number;
  state: string;
  stateLabel: string;
  replyText: string;
  replyPreview: string;
  displayLine: string;
  didReply: boolean;
};
type OvLiveEvent = Partial<
  Record<
    | 'type'
    | 'key'
    | 'sessionId'
    | 'turnId'
    | 'model'
    | 'delta'
    | 'toolName'
    | 'tool'
    | 'status'
    | 'response'
    | 'error',
    string
  >
> & { ts?: number; args?: unknown; isError?: boolean };
type OvLiveResult = {
  ok: boolean;
  error?: string;
  sessionNames?: Record<string, string>;
  history?: OvLiveEvent[];
  status?: {
    sessions?: {
      running?: boolean;
      key?: string;
      sessionId?: string;
      currentTool?: string;
      model?: string;
      updatedAt?: number;
    }[];
    activeTurns?: number;
  };
};
type OvSystemResult = {
  hostStatus?: { configured: boolean; source: string; hint: string };
  ok: boolean;
  error?: string;
  metrics?: OvSpeed;
  probe?: Partial<{
    connected: boolean;
    rpcPingMs: number;
    slimActive: boolean;
    mcpToolCount: number;
    durationMs: number;
    mcpReady: boolean;
    mcpStatus: string;
    refreshed: boolean;
  }>;
  deleted?: number;
  scanned?: number;
  skippedActive?: number;
  prunedStale?: number;
};
interface HTMLInputElement {
  __ovSaving?: boolean;
}
type OvControl = HTMLInputElement & { __ovBound?: boolean; __catOvLiveDelegated?: boolean };
