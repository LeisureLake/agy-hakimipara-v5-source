import type { Live } from './social-v2-persistence.js';
export type Sticker = {
  id?: string | undefined;
  file?: string | undefined;
  url?: string | undefined;
  desc?: string | undefined;
  localNote?: string | undefined;
};
export type StickerLoad = {
  stickerId?: string;
  sessionKey?: string;
  getStickerImageData?(
    id: string,
    sessionKey?: string,
  ): Promise<(Sticker & { entry?: Sticker; buffer?: Buffer }) | null>;
  readStickerImageBuffer?(item: Sticker): Promise<Buffer | { buffer?: Buffer } | null>;
};
export type Config = {
  agy?: { backendMode: string; externalApi?: { visionEnabled?: boolean } };
  slang?: { learnerPreset?: string };
  consolePort?: number;
  consoleToken?: string;
};
export type Api = {
  sessions: {
    create(opts: { sessionId: string; agentPreset: string }): Promise<unknown>;
    prompt(opts: {
      sessionId: string;
      mode: 'queue';
      rawEnvelope: boolean;
      registerSandbox: boolean;
      promptPreview: string;
      content: { type: 'text'; text: string }[];
    }): Promise<{ result?: { ok?: boolean } }>;
  };
  events: { follow?(sid: string): void };
  rotateSessionConversation?(sid: string, reason: string): void;
};
export type Common = {
  STATE_DIR: string;
  getDshReady(): boolean;
  getIsAgyBackend(): boolean;
  getApi(): Api;
  getSocialV2(): object;
  getSocialV2State(key: string): Live;
  saveSocialV2State(): void;
  sqliteMemory: object;
  sharedMemory: object;
  companionState: object;
  agyDailySchedule: object;
  genericChannelLocks: Map<string, Promise<void>>;
  learnerSessions: Set<string>;
  learnerCollectors: Map<string, unknown>;
  waitLearnerTurn(sid: string, timeoutMs: number): Promise<string> & { cancel?(reason: string): void };
  ensureChatModel(sid: string, key: string): Promise<unknown>;
  resolveSessionRole(key: string): string | null;
  readRoleState(): object;
  allowed: object;
  getOwnerInteropContext: object;
  sanitizeUntrustedText(raw: string): string;
  redactKnownTokensOnly(raw: string): string;
  appendActivity: object;
  log(line: string): void;
  rememberProtectedCredential(value: string): void;
  memContactsCache: object;
};
export type WhaleAdapterInputs = import('../whale-wechat-adapter.js').WhaleAdapterOptions;
export type NativeInputs =
  | 'getSocialV2State'
  | 'getApi'
  | 'sqliteMemory'
  | 'sharedMemory'
  | 'companionState'
  | 'agyDailySchedule'
  | 'allowed'
  | 'getOwnerInteropContext'
  | 'appendActivity'
  | 'memContactsCache';
export interface WhaleOptions
  extends
    Omit<Common, NativeInputs>,
    Required<Pick<WhaleAdapterInputs, NativeInputs>>,
    Required<Pick<StickerLoad, 'getStickerImageData' | 'readStickerImageBuffer'>> {
  getCfg(): Config;
  getApi(): Api & NonNullable<ReturnType<NonNullable<WhaleAdapterInputs['getApi']>>>;
  getCurrentMode(): string;
  groupStyleManager?: Required<WhaleAdapterInputs>['groupStyleManager'];
  silenceJudge: Required<WhaleAdapterInputs>['silenceJudge'];
  reminderStore: Required<WhaleAdapterInputs>['reminderStore'];
  trpgStore?: Required<WhaleAdapterInputs>['trpgStore'];
  repeatChain?: Required<WhaleAdapterInputs>['repeatChain'];
  resolveSessionWakeOverride?: Required<WhaleAdapterInputs>['resolveSessionWakeOverride'];
  extensionManager?: Required<WhaleAdapterInputs>['extensionManager'];
  wechatHealth: Required<WhaleAdapterInputs>['wechatHealth'];
  wechatEntityIds: Required<WhaleAdapterInputs>['wechatEntityIds'];
  sessionTransportMap: Required<WhaleAdapterInputs>['sessionTransportMap'];
  applyContactsSnapshot: Required<WhaleAdapterInputs>['applyContactsSnapshot'];
  isOwnerUser: Required<WhaleAdapterInputs>['isOwnerUser'];
  isOwnerWechatSessionKey(key: string): boolean;
  desktopPetRuntime?: {
    notifyCrossChannelOwnerMessage?(msg: {
      channel: 'wechat';
      sourceKey: string;
      direction: string;
      text: string;
    }): void;
  };
  writeRoleState: Required<WhaleAdapterInputs>['writeRoleState'];
  readRoleContent: Required<WhaleAdapterInputs>['readRoleContent'];
  roleFilePath: Required<WhaleAdapterInputs>['roleFilePath'];
  sanitizeRoleName: Required<WhaleAdapterInputs>['sanitizeRoleName'];
  getRoleInjectMaxChars(): number;
  genericWakeCounter: Required<WhaleAdapterInputs>['genericWakeCounter'];
  getVisibleStickerEntries(entries: Sticker[], key: string): Sticker[];
  getStickerEntries(): Sticker[];
  confirmedSlangListV2?: ((sessionKey: string, opts: { query: string; limit: number }) => object[]) | null;
  toModelMedia?:
    | ((
        buf: Buffer,
        mime: string,
        label: string,
      ) => Promise<{ ok: boolean; buffer?: Buffer; mimeType?: string }>)
    | null;
  semanticAux?: NonNullable<WhaleAdapterInputs['semanticAux']> & {
    describeImageWithLlm?(options: {
      base64Data: string;
      mimeType: string;
      contextText: string;
      timeoutMs: number;
    }): Promise<string | null>;
  };
  sanitizeDisplayName(raw: string): string;
  hasKnownTokenFragment(text: string): boolean;
  seenForwardIds?: Map<string, Set<string>> | null;
  rememberSelfSentMessageId?: Required<WhaleAdapterInputs>['rememberSelfSentMessageId'];
}
