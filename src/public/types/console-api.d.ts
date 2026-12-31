declare function api(
  path: '/api/contacts/cache' | `/api/contacts/cache/${string}`,
  method?: 'POST',
  body?: Record<string, unknown>,
): Promise<AddonReply & { paused?: ContactPause }>;
declare function api(path: '/api/onebot/contacts'): Promise<ContactPage>;
declare function api(
  path: '/api/open-browser',
  method: 'POST',
  body: Record<string, unknown>,
): Promise<AddonReply & { url?: string }>;
declare function api(
  path:
    | `/api/system/update-check${string}`
    | '/api/system/update-channel'
    | '/api/system/update-notify-config'
    | '/api/system/update-apply'
    | '/api/system/version',
  method?: 'POST',
  body?: Record<string, unknown>,
): Promise<UpdateResult>;
declare function api(path: '/api/system/update-progress'): Promise<AddonReply & { progress?: UpdateProgress }>;
declare function api(
  path: `${BotEndpoint}/history`,
  method?: 'POST',
  payload?: { scope: string; rate: BotRate | null },
): Promise<BotApiResponse & { rows: BotRound[]; rates: Record<string, BotRate> }>;
declare function api(path: `${BotEndpoint}/avatar/${string}`): Promise<{ image?: string }>;
declare function api(
  path: `${BotEndpoint}/stickers`,
  method: 'POST',
  payload: { scope: string; action: 'preview'; id: string },
): Promise<BotApiResponse & { items: string }>;
declare function api(
  path: `${BotEndpoint}/stickers`,
  method: 'POST',
  payload: { scope: string; action: string; id: string | undefined; data: string | undefined; keyword: string },
): Promise<BotApiResponse & { items: BotSticker[] }>;
declare function api(
  path: BotEndpoint | `${BotEndpoint}/test`,
  method?: 'POST',
  payload?: Record<string, string | boolean>,
): Promise<BotApiResponse & { username: string; status: string; config: Record<string, string | boolean> }>;
declare function api(path: HeartEndpoint, method: string, body?: HeartConfig): Promise<HeartResponse>;
declare function api(
  path: '/api/extensions/market/list' | '/api/extensions/market/list?force=1' | '/api/extensions/market/progress',
): Promise<MarketResponse>;
declare function api(path: MarketPostPath, method: 'POST', body: Record<string, unknown>): Promise<MarketResponse>;
declare function api(
  path: '/api/open-browser',
  method: 'POST',
  body: { url: string },
): Promise<{ ok: boolean; url?: string }>;
declare function api(
  path: '/api/extensions/action',
  method: 'POST',
  body: { id: string; action: string; payload?: unknown },
): Promise<PanelReply>;
declare function api(
  path: `/api/extensions/setup-guide?id=${string}`,
): Promise<{ ok: boolean; error?: string; guide?: SetupGuide }>;
declare function api(
  path: '/api/extensions/market/export' | `/api/extensions/market/publish-${string}`,
  method?: 'POST',
  payload?: Record<string, unknown>,
): Promise<PublishResult>;
declare function api(path: `/api/memory-v2/avatar?${string}`): Promise<{ ok: boolean; dataUri?: string }>;
declare function api(
  route: '/api/memory-v2/growth',
  method: 'POST' | 'GET',
  payload?: GrowthChange,
): Promise<{ ok: boolean; profiles: GrowthProfile[] }>;
declare function api(path: '/api/ncm/status'): Promise<NcmSnapshot & { ok: boolean }>;
declare function api(path: `/api/ncm/${string}`, method: 'POST', body: Record<string, unknown>): Promise<NcmResult>;
declare function api(path: SoulCatalogPath): Promise<
  SoulResult & {
    cards?: SoulCard[];
    filteredCount?: number;
    totalCount?: number;
    stale?: boolean;
    warning?: string;
    channelId?: string;
  }
>;
declare function api(path: `/api/roles/soul-market/preview?${string}`): Promise<SoulResult & SoulPreview>;
declare function api(
  path: '/api/roles/soul-market/import-url',
  method: 'POST',
  payload: Record<string, unknown>,
): Promise<SoulResult & SoulPreview>;
declare function api(
  path: '/api/roles/soul-market/adopt',
  method: 'POST',
  payload: Record<string, unknown>,
): Promise<
  SoulResult & {
    conflict?: boolean;
    message?: string;
    role: string;
    selfRefSync?: { synced?: boolean };
    appliedGlobal?: boolean;
  }
>;
declare function api(path: HistoryPath, method?: 'POST', body?: Record<string, never>): Promise<HistoryReply>;
declare function api(
  path: '/api/small-model-hub',
  method?: 'POST',
  payload?: Record<string, unknown>,
): Promise<HubSnapshot>;
declare function api(
  path: '/api/semantic-aux/test',
  method: 'POST',
  body: { openaiFallbacksRevision?: string | undefined },
): Promise<{
  ok: boolean;
  error?: string;
  chat?: { ok?: boolean; position?: number; model: string; latencyMs: number; error?: string };
}>;
declare function api(path: '/api/voice/tts/config', method?: 'POST', data?: Record<string, unknown>): Promise<TtsReply>;
declare function api(
  path: '/api/voice/tts/preview',
  method: 'POST',
  data: Record<string, unknown>,
): Promise<{
  ok: boolean;
  error?: string;
  audioBase64?: string;
  mimeType?: string;
  bytes?: number;
  hasRoleBinding?: boolean;
  roleName?: string;
  engineUsed?: string;
}>;
declare function api(path: StabilityPath, method: 'GET' | 'POST', body?: QuickConfig): Promise<StabilityResponse>;
declare function api(
  path: '/api/whitelist',
  method: 'POST',
  body: WhitelistSnapshot,
): Promise<WhitelistSnapshot & { ok: boolean; error?: string }>;
declare function api(path: '/api/whitelist'): Promise<WhitelistSnapshot>;
declare function api(path: WechatUiPath, method?: 'POST', body?: Record<string, unknown>): Promise<WechatUiReply>;
declare function api(path: `/api/stickers/manage?${string}`): Promise<StickerPage>;
declare function api(path: `/api/stickers/official-packs${string}`): Promise<StickerStore>;
declare function api(
  path: `/api/stickers/${string}`,
  method: 'POST',
  body: Record<string, unknown>,
): Promise<StickerAction>;
declare function api(
  path: '/api/socialV2/config',
  method?: 'POST',
  body?: { kaomoji: KaomojiConfig },
): Promise<OvConfigReply>;
declare function api(path: `/api/tokens/series?${string}`): Promise<UsageReply & UsageSeries>;
declare function api(path: '/api/tokens/summary?limit=200'): Promise<UsageReply & UsageSummary>;
declare function api(path: UsageTurnsPath): Promise<UsageReply & UsageTurns>;
declare function api(path: '/api/tokens/recent?limit=40'): Promise<UsageReply & RecentUsage>;
declare function api(path: '/api/usage/prompt-audit?limit=20'): Promise<UsageReply & UsageAudit>;
declare function api(path: `/api/tokens/daily-bill?${string}`): Promise<UsageReply & UsageBill>;
declare function api(path: `/api/usage/savings-estimate?${string}`): Promise<UsageReply & UsageSavings>;
declare function api(path: '/api/tokens/reset', method: 'POST', body: Record<string, never>): Promise<UsageReply>;
declare function api(path: `/api/douyin/${string}`, method?: 'POST', body?: Record<string, unknown>): Promise<DyReply>;
declare function api(
  path: `/api/shared-memory/${string}`,
  method?: 'POST',
  body?: Record<string, unknown>,
): Promise<SharedMemoryReply>;
declare function api(
  path: '/api/context-guard' | '/api/context-guard/compact',
  method?: 'POST',
  body?: Record<string, unknown>,
): Promise<GuardReply>;
declare function api(
  path: '/api/extensions' | '/api/extensions/toggle' | '/api/extensions/access' | '/api/extensions/reload',
  method?: 'POST',
  body?: Record<string, unknown>,
): Promise<ExtensionTableReply>;
declare function api(
  path: '/api/ref-images' | `/api/ref-images/${string}`,
  method?: 'POST',
  body?: Record<string, unknown>,
): Promise<StudioReply>;
declare function api(
  path: '/api/socialV2/config' | '/api/socialV2/custom-preset',
  method: 'POST',
  body: Record<string, unknown>,
): Promise<OvConfigReply>;
declare function api(
  path:
    | '/api/socialV2/states'
    | '/api/socialV2/session-wake'
    | '/api/socialV2/wake-config'
    | '/api/socialV2/wake-quota-reset',
  method?: 'POST',
  body?: Record<string, unknown>,
): Promise<V2WakeReply>;
declare function api(
  path: `/api/onebot/launcher/${string}`,
  method?: 'POST',
  body?: Record<string, unknown>,
): Promise<V2LauncherReply>;
declare function api(
  path: '/api/doctor' | '/api/doctor/fix',
  method?: 'POST',
  body?: Record<string, unknown>,
): Promise<V2DoctorReply>;
declare function api(
  path: `/api/companion/${string}`,
  method?: 'POST',
  body?: Record<string, unknown>,
): Promise<CompanionReply>;
declare function api(
  path: `/api/agy-schedule/${string}`,
  method?: 'POST',
  body?: Record<string, unknown>,
): Promise<DayReply>;
declare function api(
  path: `/api/group-styles${string}`,
  method?: 'POST',
  body?: Record<string, unknown>,
): Promise<GroupStyleReply>;
declare function api(path: `/api/pet/${string}`, method?: 'POST', body?: Record<string, unknown>): Promise<PetReply>;
declare function api(
  path: `/api/slang${string}`,
  method?: 'POST' | 'PATCH' | 'DELETE',
  body?: Record<string, unknown>,
): Promise<SlangReply>;
declare function api(
  path: '/api/security' | '/api/console/token',
  method?: 'POST',
  body?: Record<string, unknown>,
): Promise<SettingsReply>;
declare function api(
  path: `/api/remote-task/${string}`,
  method?: 'POST',
  body?: Record<string, unknown>,
): Promise<RemoteTaskReply>;
declare function api(
  path: `/api/join-requests/${string}`,
  method?: 'POST',
  body?: Record<string, unknown>,
): Promise<JoinReply>;
declare function api(path: '/api/live/status'): Promise<OvLiveResult & LiveSnapshot>;
declare function api(path: '/api/memory-v2/overview'): Promise<OvMemory>;
declare function api(
  path: `/api/system/${string}`,
  method: 'POST',
  body: Record<string, unknown>,
): Promise<OvSystemResult>;
declare function api(
  path: '/api/engine/model' | '/api/engine/model?refresh=1' | '/api/engine/session-model',
  method?: 'POST',
  body?: Record<string, unknown>,
): Promise<ModelReply>;
declare function api(
  path: '/api/live/translate' | '/api/live/inject' | '/api/live/abort',
  method: 'POST',
  body: Record<string, unknown>,
): Promise<LiveActionResult>;
declare function api(path: '/api/onebot/launcher'): Promise<V2LauncherReply>;
declare function api(
  path: `/api/onebot/${string}`,
  method?: 'POST',
  body?: Record<string, unknown>,
): Promise<ObConsoleReply>;
declare function api(
  path: '/api/generic/admin/config',
  method?: 'POST',
  body?: Record<string, unknown>,
): Promise<ObChannelReply>;
declare function api(path: `/api/agy/${string}`, method: 'POST', body: Record<string, unknown>): Promise<ObEngineReply>;

declare function api(
  path: '/api/restart?recycle=1',
  method: 'POST',
  body: Record<string, unknown>,
): Promise<{ ok: boolean; previousBootId?: string; message?: string }>;
declare function api(path: '/api/tokens/summary?limit=1'): Promise<UsageReply & UsageSummary>;
declare function api(
  path:
    | '/api/extensions/scheduler'
    | '/api/extensions/config'
    | '/api/extensions/test-command'
    | '/api/extensions/market/config'
    | '/api/extensions/scaffold',
  method?: 'POST',
  body?: Record<string, unknown>,
): Promise<
  MarketResponse & {
    hookError?: string;
    elapsedMs?: number;
    handled?: boolean;
    reply?: string;
    rawResult?: unknown;
  }
>;
declare function api(route: `/api/memory-v2/starmap?${string}`): Promise<StarMapReply>;
declare function api(
  route: '/api/memory-v2/fact-update' | '/api/memory-v2/fact-archive',
  method: 'POST',
  body: Record<string, unknown>,
): Promise<{ ok: boolean; error?: string }>;
declare function api(
  path: '/api/permissions',
  method?: 'POST',
  payload?: Record<string, unknown>,
): Promise<{ ok: boolean; config?: PermissionConfig; error?: string }>;
declare function api(path: `/api/memory-v2/preview?${string}`): Promise<{
  ok: boolean;
  error?: string;
  groupPrompt?: string;
  dmPrompt?: string;
  groupExplain?: RecallExplanation;
  dmExplain?: RecallExplanation;
  explain?: RecallExplanation;
}>;
declare function api(path: `/api/memory-v2/overview${string}`): Promise<MemoryOverview>;
declare function api(path: `/api/memory-v2/affection${string}`): Promise<AffectionReport>;
declare function api(
  path:
    | '/api/memory-v2/member-consolidate'
    | '/api/memory-v2/profile-delete'
    | '/api/memory-v2/profile'
    | '/api/memory-v2/affection/set'
    | '/api/memory-v2/affection/eval'
    | '/api/memory-v2/fact'
    | '/api/memory-v2/relation'
    | '/api/memory-v2/relation-delete',
  method: 'POST',
  payload: Record<string, unknown>,
): Promise<MemberChangeReply>;
declare function api(path: `/api/memory-v2/member-consolidate/status?${string}`):Promise<MemberChangeReply>;
declare function api(path: `/api/memory-v2/member-detail?${string}`): Promise<MemberDetail & { ok: boolean }>;
declare function api(path: `/api/memory-v2/episodes?${string}`): Promise<EpisodeReport>;
declare function api(path: `/api/memory-v2/group-detail?${string}`): Promise<MemoryGroupDetail>;
declare function api(path: `/api/memory-v2/conflicts?${string}`): Promise<AuditResponse & { conflicts: MemoryConflict[] }>;
declare function api(path: `/api/memory-v2/events?${string}`): Promise<
  AuditResponse & {
    events: {
      nickname: string;
      userId: string;
      scope: string;
      text: string;
      createdAt: number;
      isSelf: boolean;
    }[];
  }
>;
declare function api(path: `/api/memory-v2/recalls?${string}`): Promise<RecallReport>;
declare function api(path: `/api/memory-v2/wiki?${string}`): Promise<WikiReport>;
declare function api(path: `/api/memory-v2/dlq?${string}`): Promise<DlqReport>;
declare function api(path: `/api/memory-v2/v20-hub?${string}`): Promise<MemoryHubReport>;
declare function api(
  path: '/api/silence-judge',
  method?: 'POST',
  body?: Record<string, unknown>,
): Promise<
  AuditResponse & {
    config?: { mode?: string; threshold?: number };
    stats?: {
      totalEvaluated?: number;
      wouldSkip?: number;
      skipRatePct?: number;
      actuallyBlocked?: number;
      estimatedSavedTokens?: number;
    };
  }
>;
declare function api(
  path: '/api/semantic-aux' | '/api/semantic-aux/test' | '/api/semantic-aux/sync-embeddings',
  method?: 'POST',
  body?: Record<string, unknown>,
): Promise<SemanticReport>;
declare function api(
  path: '/api/memory-v2/identity-links',
  method?: 'POST',
  body?: Record<string, unknown>,
): Promise<IdentityData & AuditResponse>;
declare function api(
  path: '/api/memory-v2/linked-groups',
  method?: 'POST',
  body?: Record<string, unknown>,
): Promise<GroupLinkData & AuditResponse>;
declare function api(
  path:
    | '/api/memory-v2/habit-review'
    | '/api/memory-v2/topic-approval'
    | '/api/memory-v2/fact-undo-supersede'
    | '/api/memory-v2/fact-restore'
    | '/api/memory-v2/fact-delete'
    | '/api/memory-v2/conflict-resolve'
    | '/api/memory-v2/affection/config'
    | '/api/memory-v2/group-summary'
    | '/api/memory-v2/flush'
    | '/api/memory-v2/sleep'
    | '/api/memory-v2/dlq-replay'
    | '/api/memory-v2/dlq-discard'
    | '/api/memory-v2/special-day'
    | '/api/memory-v2/promise'
    | '/api/memory-v2/word-graph-rebuild'
    | '/api/memory-v2/self-fact-delete',
  method?: 'POST',
  body?: Record<string, unknown>,
): Promise<AuditResponse>;
declare function api(
  path: '/api/memory-v2/episodes',
  method: 'POST',
  body: Record<string, unknown>,
): Promise<AuditResponse & { items: { id: number; at: number; text: string; who: string }[] }>;
declare function api(path: `/api/roles/content?${string}`): Promise<RoleReply & { content: string }>;
declare function api(path: `/api/roles/avatar?${string}`): Promise<OpsImageData>;
declare function api(path: `/api/roles/snapshots?${string}`): Promise<RoleReply & { snapshots?: RoleSnapshot[] }>;
declare function api(
  path: `/api/roles/snapshot-content?${string}`,
): Promise<RoleReply & { snapshot?: { content: string } }>;
declare function api(path: `/api/roles/bond-diary?${string}`): Promise<RoleBondReply>;
declare function api(path: `/api/roles/lorebook?${string}`): Promise<RoleReply & { entries?: LoreEntry[] }>;
declare function api(
  path: `/api/preset/sim-prompt?${string}`,
): Promise<RoleReply & { content: string; warnings: string[]; status?: { label?: string; installed?: boolean } }>;
declare function api(path: '/api/roles'): Promise<RoleLibrary>;
declare function api(
  path:
    | '/api/role'
    | '/api/roles'
    | '/api/roles/rollback'
    | '/api/roles/avatar'
    | '/api/roles/co-create'
    | '/api/roles/session'
    | '/api/roles/import-card'
    | '/api/roles/sync-self-ref',
  method: 'POST',
  body: Record<string, unknown>,
): Promise<RoleEditReply>;
declare function api(
  path: '/api/roles/lorebook',
  method: 'POST',
  body: Record<string, unknown>,
): Promise<RoleReply & { entries?: LoreEntry[] }>;
declare function api(
  path: '/api/roles/export-submission-pack',
  method: 'POST',
  body: Record<string, unknown>,
): Promise<RolePublishReply>;
declare function api(path: '/api/roles/bond-diary', method: 'POST', body: Record<string, unknown>): Promise<RoleBondReply>;
declare function api(
  path: '/api/roles/share-inspect',
  method: 'POST',
  body: Record<string, unknown>,
): Promise<RoleReply & RoleShareAudit>;
declare function api(
  path: '/api/music/status' | '/api/music/config',
  method?: 'POST',
  body?: Record<string, unknown>,
): Promise<MusicReply>;
declare function api(path: '/api/music/test', method?: 'POST', body?: Record<string, unknown>): Promise<MusicTestReply>;
declare function api(
  path: '/api/trpg/config',
  method?: 'POST',
  body?: Record<string, unknown>,
): Promise<AddonReply & { config?: TrpgPreferences }>;
declare function api(
  path: '/api/trpg/sheets',
  method?: 'POST',
  body?: Record<string, unknown>,
): Promise<AddonReply & { items?: TrpgSheet[]; pcCards?: TrpgSheet[] }>;
declare function api(
  path: '/api/trpg/sheets/import',
  method?: 'POST',
  body?: Record<string, unknown>,
): Promise<AddonReply & { sheet?: TrpgSheet; importedAttrCount?: number; importedMacroCount?: number }>;
declare function api(
  path: '/api/trpg/docs' | '/api/trpg/docs/delete' | '/api/trpg/docs/upload',
  method?: 'POST',
  body?: Record<string, unknown>,
): Promise<AddonReply & TrpgDocs & { pack?: TrpgPack }>;
declare function api(
  path: '/api/trpg/decks' | '/api/trpg/decks/delete' | '/api/trpg/decks/upload',
  method?: 'POST',
  body?: Record<string, unknown>,
): Promise<AddonReply & TrpgDecks & { deck?: TrpgDeck }>;
declare function api(
  path: '/api/trpg/logs',
  method?: 'POST',
  body?: Record<string, unknown>,
): Promise<AddonReply & { items?: TrpgLogItem[] }>;
declare function api(
  path:
    | '/api/trpg/logs/delete'
    | '/api/trpg/sheets/delete'
    | '/api/trpg/pcs/delete'
    | '/api/fact-check/records/clear'
    | '/api/idiom-analyzer/records/clear',
  method?: 'POST',
  body?: Record<string, unknown>,
): Promise<AddonReply>;
declare function api(
  path: '/api/trpg/test-roll',
  method?: 'POST',
  body?: Record<string, unknown>,
): Promise<AddonReply & { repeat: number; results: { total: number; detail: string }[]; total: number }>;
declare function api(
  path: '/api/trpg/decks/test-draw',
  method?: 'POST',
  body?: Record<string, unknown>,
): Promise<AddonReply & { deckKey: string; key: string; results: string[] }>;
declare function api(
  path: '/api/fact-check/config',
  method?: 'POST',
  body?: Record<string, unknown>,
): Promise<AddonReply & { config?: CheckPreferences }>;
declare function api(
  path: '/api/fact-check/records',
  method?: 'POST',
  body?: Record<string, unknown>,
): Promise<AddonReply & { items?: CheckRecord[] }>;
declare function api(
  path: '/api/fact-check/test-detect',
  method?: 'POST',
  body?: Record<string, unknown>,
): Promise<
  AddonReply & {
    matchedSignals: string[];
    cached: boolean;
    triggered: boolean;
    mode: string;
    reason: string;
    score: number;
  }
>;
declare function api(
  path:
    | '/api/idiom-analyzer/config'
    | '/api/idiom-analyzer/test'
    | '/api/idiom-analyzer/dict/upload'
    | '/api/idiom-analyzer/dict/reset',
  method?: 'POST',
  body?: Record<string, unknown>,
): Promise<IdiomReply>;
declare function api(
  path: '/api/idiom-analyzer/records',
  method?: 'POST',
  body?: Record<string, unknown>,
): Promise<AddonReply & { items?: IdiomRecord[] }>;
declare function api(
  path:
    | '/api/qzone/status'
    | '/api/qzone/status?verify=1'
    | '/api/qzone/config'
    | '/api/qzone/test-cookie'
    | '/api/qzone/action'
    | '/api/qzone/clear-pause',
  method?: 'POST',
  body?: Record<string, unknown>,
): Promise<QzoneReply>;
declare function api(
  path:
    | '/api/tabletop/config'
    | '/api/tabletop/status'
    | '/api/tabletop/tables/disband'
    | '/api/tabletop/packs/delete'
    | '/api/tabletop/packs/upload',
  method?: 'POST',
  body?: Record<string, unknown>,
): Promise<AddonReply & TabletopStatus & { config?: TabletopPreferences; pack?: GamePack }>;
declare function api(
  path: `/api/trpg/docs/search?${string}`,
): Promise<
  AddonReply & { hits: { group: string; title: string; aliases: string[]; content: string }[]; totalDocs: number }
>;
declare function api(
  path: `/api/trpg/logs/export?${string}`,
): Promise<AddonReply & { content: string; mimeType: string; fileName: string }>;
declare function api(
  path: '/api/whitelist/proactive-groups',
  method?: 'POST',
  body?: Record<string, unknown>,
): Promise<AddonReply & { groups?: { id: string; name: string; enabled: boolean }[]; masterEnabled?: boolean }>;
declare function api(path: '/api/socialV2/owner-proactive/status'): Promise<OwnerStatus>;
declare function api(
  path: '/api/socialV2/owner-proactive/action',
  method: 'POST',
  body: Record<string, unknown>,
): Promise<AddonReply & { status?: OwnerStatus; reason?: string; triggered?: boolean }>;
declare function api(
  path: '/api/socialV2/friend-proactive',
  method?: 'POST',
  body?: Record<string, unknown>,
): Promise<FriendPage>;
declare function api(path: '/api/usage/prompt-audit?limit=1'): Promise<AddonReply & { latest?: { totalTokens: number } }>;
declare function api(
  path:
    | '/api/socialV2/activity'
    | '/api/socialV2/reset'
    | '/api/socialV2/feedback'
    | '/api/socialV2/feedback-clear'
    | '/api/socialV2/tool-log/clear',
  method?: 'POST',
  body?: Record<string, unknown>,
): Promise<V2Activity>;
declare function api(path: '/api/socialV2/tool-log?limit=200'): Promise<AddonReply & { entries?: V2ToolRow[] }>;
declare function api(path: '/api/bili/admin/joined-groups'): Promise<AddonReply & { groups?: BiliGroup[] }>;
declare function api(path: `/api/bili/admin/group-members?${string}`): Promise<AddonReply & { members?: BiliMember[] }>;
declare function api(path: `/api/bili/admin/status${string}`): Promise<BiliAdmin>;
declare function api(path: `/api/bili/admin/video-preview?${string}`): Promise<VideoPreview>;
declare function api(path: '/api/bili/admin/config', method: 'POST', body: Record<string, unknown>): Promise<BiliAdmin>;
declare function api(
  path: `/api/bili/admin/${string}`,
  method: 'POST',
  body: Record<string, unknown>,
): Promise<BiliAction>;
declare function api(path: '/api/ui-prefs', method?: 'POST', body?: AppearancePayload): Promise<AppearanceReply>;
declare function api(
  path: '/api/ui-prefs/bg' | '/api/ui-prefs/bg/clear',
  method?: 'POST',
  body?: Record<string, unknown>,
): Promise<OpsImageData & { error?: string }>;
declare function api(path: '/api/sessions'): Promise<{ sessions: ConsoleSession[]; contextGuard?: SessionGuard }>;
declare function api(path: `/api/socialV2/state?${string}`): Promise<V2Activity>;
declare function api(
  path: `/api/socialV2/initial-prompt?${string}`,
): Promise<AddonReply & { text?: string; maxChars?: number }>;
declare function api(
  path:
    | '/api/roles/rename'
    | '/api/roles/create'
    | '/api/roles/update'
    | '/api/roles/delete'
    | '/api/roles/limit'
    | '/api/preset/sim-prompt'
    | '/api/preset/sim-prompt/restore',
  method: 'POST',
  body: Record<string, unknown>,
): Promise<SessionRoleReply>;
declare function api(
  path: '/api/voice/list?probe=1',
): Promise<
  AddonReply & {
    voices: SessionVoices[];
    limits?: Partial<{ maxSeconds: number; maxBytes: number; maxPerMinute: number }>;
  }
>;
declare function api(
  path: '/api/voice/send',
  method: 'POST',
  body: Record<string, unknown>,
): Promise<
  AddonReply &
    Partial<{ dryRun: boolean; detail: string; messageId: number; verified: boolean; whitelisted: boolean }>
>;
declare function api(
  path: '/api/reminders' | `/api/reminders/${string}`,
  method?: 'POST',
  body?: Record<string, unknown>,
): Promise<AddonReply & { reminders?: SessionReminder[]; deliveryState?: string; reason?: string }>;
declare function api(
  path: '/api/socialV2/session-hints',
  method: 'POST',
  body: Record<string, unknown>,
): Promise<
  AddonReply & {
    overrides?: Record<string, Partial<SessionHints>>;
    global?: SessionHints;
    effective?: SessionHints;
  }
>;
declare function api(
  path:
    | '/api/socialV2/wake'
    | '/api/session/reset'
    | '/api/socialV2/initial-prompt'
    | '/api/role-mode'
    | '/api/test-send'
    | '/api/workspace/reset',
  method: 'POST',
  body: Record<string, unknown>,
): Promise<AddonReply & { archivedCount?: number; message_id?: number; deleted?: boolean; chars?: number }>;
declare function api(
  path: string,
  method?: string | { method?: string; body?: unknown },
  body?: unknown,
  retried?: number,
): Promise<unknown>;
