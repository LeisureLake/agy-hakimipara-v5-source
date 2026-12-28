type MemoryGroupDetail = {
  scope?: string;
  ok: boolean;
  summary?: string;
  facts?: MemoryFact[];
  archivedFacts?: MemoryFact[];
};
type MemoryConflict = {
  leftFact: MemoryFact;
  rightFact: MemoryFact;
  scope: string;
  reason: string;
  factKey: string;
  createdAt: number;
  id: number;
};
type MemoryWikiPage = {
  updatedAt: number;
  kind: string;
  title: string;
  wikiKey: string;
  scope: string;
  factCount: number;
  markdown: string;
};
type MemoryContact = { id: string; name: string; remark?: string; nick?: string };
type IdentityContacts = { qq?: MemoryContact[]; wechat?: MemoryContact[] };
type IdentityData = {
  ownerPair: {
    dualConfigured?: boolean;
    resolvedOwnerWechatUid?: string;
    ownerWechatId?: string;
    ownerQQ?: string;
  } | null;
  links: { id: string; enabled: boolean; label: string; qq: string; wechat: string }[];
  resolvedLinks: { id: string; isOwner: boolean; wechatUid: string; wechat: string }[];
  availableContacts?: IdentityContacts | undefined;
};
type GroupAlias = { qqUserId: string; wxUserId: string; note?: string };
type GroupLink = {
  aliasNotePriority: string;
  id: string;
  label: string;
  sourceScope: string;
  targetScope: string;
  enabled: boolean;
  memberAliases: GroupAlias[];
  maxPeerFacts: number;
  maxPeerChars: number;
  peerRepeatCooldownMin: number;
  shareSlang: boolean;
  includePeerRecent: boolean;
  inheritIdentityLinks: boolean;
  direction: string;
};
type GroupLinkData = {
  linkedGroups: GroupLink[];
  availableGroups: { scope: string; label: string }[];
  unresolved?: { ruleId: string; wxUserId: string }[];
  candidateMatches?: Array<GroupAlias & { displayName: string }>;
};
type MemoryWordGraph = {
  scope: string;
  hasGraph: boolean;
  wordCount: number;
  edgeCount: number;
  expanded: { word: string; weight: number }[];
  topEdges: { co: number; dayCount: number; weight: number; a: string; b: string }[];
};
type AuditResponse = {
  wordGraph?: MemoryWordGraph;
  failed?: number;
  ok: boolean;
  error?: string;
  reason?: string;
  replayed?: number;
  archivedSuccessorId?: number;
  restoredId?: number;
  supersededIds?: number[];
  conflictCreated?: boolean;
  merged?: boolean;
  deepConsolidated?: number;
  deepPendingProfiles?: number;
  deepChecked?: boolean;
  sleep?: { updatedProfiles: number };
  newConflicts?: number;
  result?: { ok?: boolean; mergedFacts?: number; updatedProfiles?: number };
};
type SemanticConfig = {
  enabled: boolean;
  llmSilenceJudgeEnabled: boolean;
  sleepLlmEnabled: boolean;
  embeddingEnabled: boolean;
  backend: string;
  antigravityModel: string;
  openaiBaseUrl: string;
  openaiChatModel: string;
  embeddingBackend: string;
  embeddingBaseUrl: string;
  embeddingModel: string;
  hasOpenaiApiKey: boolean;
  hasEmbeddingApiKey: boolean;
};
type SemanticReport = AuditResponse & {
  config?: SemanticConfig;
  embeddingStats?: {
    totalFacts?: number;
    embeddedFacts?: number;
    mismatchedFacts?: number;
    models?: { model: string; dim: number; count: number }[];
    targetModel?: string;
  };
  silenceStats?: { llmEvaluated?: number; llmOverrides?: number; llmFallbacks?: number };
  autoSynced?: { embedded: number };
  chat?: { ok: boolean; model: string; error?: string; latencyMs: number };
  embedding?: { ok: boolean; dim: number; error?: string; latencyMs: number };
  upgraded?: number;
  failed?: number;
  lastError?: string;
  processed?: number;
  embedded?: number;
};
type EpisodeReport = AuditResponse & {
  items: {
    note: string;
    excerpts: { who: string; text: string }[];
    start: string;
    end: string;
    count: number;
    pinned: boolean;
    hidden: boolean;
    id: number;
  }[];
  input: number;
  cached: number;
  enabled: boolean;
  more: boolean;
  stats?: { calls?: number; hits?: number; chars?: number; last_ids?: string };
};
type RecallReport = AuditResponse & {
  recalls: {
    createdAt: number;
    scope: string;
    speakerId: string;
    hitCount: number;
    query: string;
    preview: string;
  }[];
};
type WikiReport = AuditResponse & {
  pages: MemoryWikiPage[];
  watermarks: { scope: string; lastEventId: number; pendingEvents: number }[];
};
type DlqReport = AuditResponse & {
  items: {
    createdAt: number;
    payload?: { events?: unknown[] };
    status: string;
    id: number;
    taskType: string;
    scope: string;
    retryCount: number;
    maxRetries: number;
    errorMessage: string;
  }[];
  stats?: Partial<Record<'pending' | 'replayed' | 'failed' | 'discarded', number>>;
};
type MemoryHubReport = AuditResponse & {
  upcomingFestival?: { label: string };
  todaySolar: string;
  todayLunar: string;
  specialDays: {
    daysUntil: number;
    title: string;
    dateLabel: string;
    countdownText: string;
    scope: string;
    id: number;
  }[];
  promises: { status: string; actor: string; due_at: number; id: number; content: string; scope: string }[];
  selfFacts: {
    category: string;
    was_value: string;
    statement: string;
    value: string;
    hits: number;
    scope: string;
    id: number;
  }[];
  wordGraph?: MemoryWordGraph;
};
