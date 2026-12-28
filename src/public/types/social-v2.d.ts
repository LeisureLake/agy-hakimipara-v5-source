type V2FormField = HTMLElement & { value: string | number };
interface Window {
  __v2UnifiedAutoSaveActive?: boolean;
  __lgRangeDragging?: boolean;
}
interface HTMLElement {
  __lgCloseTimer?: number;
  __v2HubDelegated?: boolean;
}
type V2ExtraSettings = Partial<{
  agentPreset: string;
  provideRecommendations: boolean;
  autoReplyCheckMs: number;
  wake: Partial<{
    defaultMode: string;
    recommendedDefaultInfinite: boolean;
    recommendedSleepMinMs: number;
    recommendedSleepMaxMs: number;
    recommendedKeywords: string[];
    recommendedAtMention: boolean;
    recommendedNameMention: boolean;
    recommendedQuestion: boolean;
    recommendedPoke: boolean;
    recommendedHint: string;
    sleepMinMs: number;
    sleepMaxMs: number;
    maxWakePerMinute: number;
    batchWindowMs: number;
    noActionLimit: number;
    maxWakeConfigReminders: number;
    preSleepWaitMs: number;
    lockAgentWakeOverride: boolean;
    promptProfile: string;
    chineseThinkingEnabled: boolean;
    messageMergeEnabled: boolean;
    messageMergeWaitMs: number;
    privateMessageMergeWaitMs: number;
    messageMergeMaxWaitMs: number;
  }>;
  proactive: Partial<{ friendPrivateEnabled: boolean; idleThresholdMs: number; probability: number }>;
  sticker: Partial<{
    syncTtlMs: number;
    maxListCount: number;
    promptMaxStickers: number;
    includeInPrompt: boolean;
    includeBuiltinStickers: boolean;
    collect: Partial<{
      enabled: boolean;
      maxPerMinute: number;
      maxPerHour: number;
      maxRemarkChars: number;
      shareAcrossGroups: boolean;
    }>;
  }>;
  send: Partial<{
    fastReturnAfterFirst: boolean;
    burstMaxMessages: number;
    burstIntervalMinMs: number;
    burstIntervalMaxMs: number;
    stickerGapMs: number;
    longGapProbability: number;
    longGapMinMs: number;
    longGapMaxMs: number;
    maxSendPerMinute: number;
    maxSendPerHour: number;
    maxImagesPerMinute: number;
    maxImagesPerHour: number;
    ownerMaxImagesPerMinute: number;
    ownerMaxImagesPerHour: number;
    ownerPrivateOverride: Record<string, number>;
    maxMessageChars: number;
    maxGapMs: number;
    gapBaseMs: number;
    gapPerCharMs: number;
    recommendedHint: string;
  }>;
  wait: Partial<{
    defaultMs: number;
    minMs: number;
    maxMs: number;
    defaultQuietMs: number;
    minQuietAfterNewMs: number;
  }>;
  context: Partial<{
    recentLimit: number;
    unreadLimit: number;
    contextWindow: number;
    longMessageFold: { enabled?: boolean };
  }>;
  feedback: Partial<{ maxLength: number; notifyOwnerOnError: boolean }>;
  smartChime: Partial<{ chimeProbability: number }>;
  repeatChain: Partial<{ enabled: boolean; threshold: number; maxChars: number; allowInAtOnly: boolean }>;
  groupWelcome: Partial<{ enabled: boolean; mode: string; template: string }>;
  tabletop: TabletopPreferences;
  trpg: TrpgPreferences;
  factCheck: CheckPreferences;
  longForward: { enabled?: boolean };
  qqFace: { enabled?: boolean };
}>;
type V2Trigger = Partial<{
  atMention: boolean;
  nameMention: boolean;
  question: boolean;
  poke: boolean;
  keywords: string[];
  speakerIds: string[];
  anyMessage: boolean;
  probability: number;
}>;
type ToolWakeState = Partial<{
  mode: string;
  infinite: boolean;
  sleepUntil: number;
  sleepMs: number;
  triggers: V2Trigger;
  wakeCount: number;
  confirmedAt: number;
  confirmedBy: string;
}>;
type V2Activity = AddonReply &
  Partial<{
    entries: unknown[];
    wakeConfig: ToolWakeState;
    wakeSafety: { guaranteed?: boolean; stale?: boolean };
    lastWakeReason: string;
    lastAiReplyAt: number;
    unreadCount: number;
    paused: boolean;
  }>;
type ToolInput = ToolWakeState &
  Partial<{
    config: ToolWakeState;
    timeoutMs: number;
    minNewMessages: number;
    quietMs: number;
    messages: string | unknown[];
    gapMode: string;
    gapMs: number;
    gaps: number[];
    replyToMessageId: string;
    key: string;
    targetUserId: string;
    id: string;
    messageId: string;
    limit: number;
  }>;
type V2ToolRow = {
  time: number;
  tool: string;
  key: string;
  type: string;
  ok?: boolean;
  args: unknown;
  error?: string;
};
type HubFeature = {
  name: string;
  id: string;
  cat: string;
  cost: string;
  short?: string;
  desc: string;
  tool?: boolean;
  input?: HTMLInputElement;
  el?: string;
  defaultOn?: boolean;
  extra?: string;
  slang?: 'enabled' | 'onlineLookup' | 'autoExtract' | 'autoResearch' | 'autoConfirm';
  body?: (on: boolean) => Record<string, unknown>;
};
type V2SaveOptions = { preserveFocused?: boolean; preserveActivePreset?: boolean; silentAutoSave?: boolean };
