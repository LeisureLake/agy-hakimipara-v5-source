export type Id = string | number;
export type Platform = 'qq' | 'wechat';
export type Scope = 'contacts' | 'groups';
export type Pauses = Record<Platform, Record<Scope, boolean>>;
type Peer = { groups: Set<string>; friends: Set<string> };
export type Friend = {
  id?: Id;
  name?: string;
  user_id: Id;
  nickname?: string;
  remark?: string;
  platform?: string;
  contactKey?: string;
  sessionKey?: string;
};
export type Group = {
  id?: Id;
  name?: string;
  group_id: Id;
  group_name?: string;
  platform?: string;
  contactKey?: string;
  sessionKey?: string;
};
export type Snapshot = {
  friends?: Friend[] | null;
  groups?: Group[] | null;
  dismissedFriendUids?: Id[] | null;
  persist?: boolean;
  allowEmptyGroups?: boolean;
};
export type Stored = Snapshot & {
  contactPauses?: Pauses;
  qqGroups?: Id[];
  qqFriends?: Id[];
  wechatGroups?: Id[];
  wechatFriends?: Id[];
};
export type StoredIds = {
  entries?: Record<string, { id: Id; is_group?: boolean; remark?: string; name?: string; nickname?: string }>;
};
export interface Contacts {
  at: number;
  hydrated: boolean;
  friends: Friend[];
  groups: Group[];
  friendPlatformMap: Map<string, Friend>;
  friendMap: Map<string, Friend>;
  groupPlatformMap: Map<string, string>;
  groupMap: Map<string, string>;
  dismissedFriendUids: Set<string>;
  quarantinedContacts: object[];
}
type Profile = { userId?: Id; dmNickname?: string; nickname?: string };
export type Overview = { profiles: Profile[] | null };
export type SessionRow = { key?: string; sessionId?: string; displayName?: string };
export type Model = { provider: string; model: string | undefined; reasoningEffort?: string };
export type Params = { workspaceId: string; agentPreset?: string; sessionId?: string };
type ResponseOf<T> = {
  result: { ok: true; value: T } | { ok: false; error?: { code?: string | number; message?: string } };
};
export type Config = {
  security?: { interceptNotify?: boolean; interceptNotifyOwner?: boolean };
  consolePort?: number;
  wechat?: Record<string, unknown>;
  onebot?: { httpUrl?: string };
  allow?: { groups?: Id[]; private?: Id[] };
  ownerQQ?: Id | null;
  backend?: string;
  agy?: {
    sessionModelOverrides?: Record<string, { model: string; effort?: string }>;
    backendMode?: string;
    externalApi?: object;
    model?: string;
    effort?: string;
  };
  dsh?: { provider?: string; model?: string; reasoningEffort?: string };
  sessionCwd?: string;
  socialV2?: { agentPreset?: string };
  agentPreset?: string;
  workspaceTitle?: string;
};
type Api = {
  backendMode?: string;
  getExternalApiConfig?(opts: { maskSecret: boolean }): { geminiModel?: string; openaiModel?: string };
  sessions: {
    selectModel(params: Model & { sessionId: string }): Promise<ResponseOf<{ selected: Model }>>;
    create(params: Params): Promise<ResponseOf<{ sessionId: string }>>;
  };
  workspace: {
    create(params: { path: string }): Promise<ResponseOf<{ workspace: { workspaceId: string }; created: boolean }>>;
    rename(params: { workspaceId: string; title: string }): Promise<unknown>;
    archiveSession(opts: { sessionId: string }): Promise<unknown>;
  };
  events: { follow(sid: string): void };
};
type GroupResult = { group_name?: string; groupName?: string; name?: string };
type Rpc = (method: string, params: { group_id: number }, opts: { timeoutMs: number }) => Promise<GroupResult & { data?: GroupResult }>;
type Bot = {
  isConnected: boolean;
  selfInfo?: { user_id: Id; nickname?: string };
  lastError?: string;
  getFriendList(opts: { timeoutMs: number }): Promise<Friend[]>;
  getGroupList(opts: { timeoutMs: number }): Promise<Group[]>;
  call?: Rpc;
  request: Rpc;
};
type Whale = {
  isTransportReady(): boolean;
  asOneBotTransport(): Bot;
  isOnline(): boolean;
  hasMappedContacts(): boolean;
  listFriends(): Friend[];
  listGroups(): Group[];
};
type Event = {
  self_id: Id;
  user_id: Id;
  sender?: { user_id?: Id };
  status?: { online?: boolean };
  post_type?: string;
  meta_event_type?: string;
};
export type WechatClient = {
  _connectionEpoch?: number;
  isConnected: boolean;
  onPrivateMessage(handler: (event: Event) => Promise<void>): void;
  onGroupMessage(handler: (event: Event & { group_id: Id }) => Promise<void>): void;
  onEvent(handler: (event: Event) => void): void;
  on(name: 'open' | 'close' | 'error', handler: (err: Error) => void): void;
  getLoginInfo(): Promise<{ user_id?: Id; nickname?: string }>;
};
type State = {
  sessions: Record<string, string>;
  sessionSlots?: Record<string, Record<string, string>>;
  sessionPolicies: Record<string, unknown>;
};
export interface ContactsOptions {
  ROOT: string;
  CODE_ROOT: string;
  STATE_DIR: string;
  CONTACTS_CACHE_FILE: string;
  WECHAT_ID_MAP_FILE: string;
  DSH_CONTROL_TIMEOUT_MS: number;
  BOUND_SESSION_ID_RE: RegExp;
  getCfg(): Config;
  getState(): State;
  getApi(): Api;
  getBot(): Bot;
  getWechatBot(): Bot | null;
  getWechatLauncher(): { getStatus(): object } | null;
  getWhaleWechatAdapter?(): Whale | null;
  getConsoleServerRef(): { address(): { port: number } | null } | null;
  getCurrentMode(): string;
  getDshPresetIds(): string[];
  getSessionEpoch(): number;
  getModelSelectionEpoch(): number;
  getSocialV2(): {
    conversations: ReadonlyMap<string, { groupName?: string; title?: string; recentMessages?: { sender?: string; isSelf?: boolean }[] }>;
  };
  sqliteMemory: {
    getMemberDetail(opts: { groupId: string; userId: string }): { profile?: Profile } | null;
    getOverview(opts: { groupId: string }): { profiles?: Profile[] } | null;
  };
  reverse: Map<string, string>;
  sessionPromises: Map<string, Promise<string>>;
  modelAppliedSessions: Map<string, number>;
  sessionTransportMap: Map<string, string>;
  qqEntityIds: Peer;
  wechatEntityIds: Peer;
  wechatHealth: {
    connected: boolean;
    accountOnline: boolean | null;
    selfId: string;
    nickname: string;
    lastPacketAt: number;
    lastError: string;
  };
  onebotHealth: {
    lastPacketAt: number;
    lastPacketKind: string;
    good: boolean | null;
    goodSource: string;
    goodError: string;
    goodCheckedAt: number;
  };
  memContactsCache: Contacts;
  readJsonSafe<T>(path: string, fallback: T): T;
  atomicWriteJson(path: string, data: object): void;
  withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T>;
  encodeSelfKey(key: string): string;
  modePreset(key: string, mode: string, cfg: Config): string | null | undefined;
  sessionPolicy(key: string): string;
  isSessionAllowedInCurrentMode(key: string): boolean;
  isCurrentSession(key: string, id: string): boolean;
  retireSession(key: string): void;
  saveState(): void;
  hasKnownTokenFragment(raw: string): boolean;
  redactSensitiveText?: ((raw: string) => string) | null;
  shouldAuditKey(key: string): boolean;
  sendToQQ(key: string, text: string, opts?: { ai: boolean }): Promise<unknown>;
  handleIncoming(kind: string, id: Id, event: Event & { _channel: string }, cfg: Config): Promise<unknown>;
  resolveOwnerWechatUid?(): Id | null;
  onWechatConnected?: (() => void) | null;
  sleep(ms: number): Promise<void>;
  appendActivity(text: string): void;
  log(...args: unknown[]): void;
}

/** Defaults are resolved by normalizeOptions before the session services start. */
export type RunnerOptions = Required<ContactsOptions>;
