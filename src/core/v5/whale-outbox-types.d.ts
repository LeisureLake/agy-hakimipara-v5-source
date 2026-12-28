import type { IncomingMessage as Req, ServerResponse as Res } from 'node:http';
import type { Auth, Webhook, Launcher, RuntimeState } from '../whale/send-permission-and-status.js';
import type { WhaleRecord, WhaleWeChatIdStore } from '../whale/id-store-and-config.js';
import type { Conversation, Forward } from '../whale/parity-helpers.js';
import type { History } from '../whale/extension-and-admin-dispatch.js';
import type path from 'node:path';

export type Fields = Record<string, unknown>;
export type Id = number | string;
export type Notify = () => void;
export type Waiters = Set<Notify>;
export type ReminderStore = ReturnType<typeof import('../reminders.js').createReminderStore>;
export type Options = {
  idStore: WhaleWeChatIdStore;
  launcher: Launcher;
  runtimeState: RuntimeState;
  getCfg?: () => { wechat?: { selfName?: string } };
  readWhaleConfig: () => Webhook;
  getDshReady?: () => boolean;
  getSocialV2State?: (key: string) => Conversation | null;
  saveSocialV2State?: (opts: { key: string }) => void;
  whaleForwardStore?: Map<string, Forward> | null;
  rememberSelfSentMessageId?: ((key: string, id: string) => void) | null;
  reminderStore?: ReminderStore | null;
  isOnline: () => boolean;
  verifyAuth: Auth;
  recordConversationHistory: (entry: History) => void;
  log?: (s: string) => void;
};
export type Receipt = {
  ok: boolean;
  status?: string | undefined;
  error?: string;
  id?: string;
  sentMsgId?: string;
  unconfirmed?: boolean;
  lateAck?: Promise<Receipt>;
  queued?: boolean;
  patId?: string;
  actionId?: string;
  jobId?: string;
  fileName?: string;
  bytes?: number;
  transport?: string;
};
export type Callback = (out: Receipt) => void;
export type JobBase = {
  id: string;
  sessionKey: string;
  claimedAt: number;
  createdAt: number;
  cleanupOnFinish: boolean;
  stagedFilePath: string;
  waiters: Callback[];
  chat: string;
  chatUsername: string;
  fileName?: string;
  mime?: string;
};
export type Sticker = JobBase & { path: string; generation: number; status: string; error?: string };
export type Action = JobBase & {
  kind: string;
  patId?: string;
  targetUid?: string;
  targetName?: string;
  targetMsgId?: string;
  path?: string;
  stagedSubDir?: string;
  bytes?: number;
  shareCard?: Fields;
  syntheticMsgId?: string;
  startedAt?: number;
  expiresAt?: number;
  canClaim?: () => boolean;
};
export type Care = {
  id: string;
  sessionKey: string;
  createdAt: number;
  wxid: string;
  name: string;
  text: string;
  isGroup: boolean;
};
export type Text = Omit<Care, 'isGroup'> & {
  chatType: string;
  claimedAt: number;
  atName: string;
  quoteMsgId?: string;
  mentions?: string[];
  syntheticMsgId?: string;
  onReceipt?: Callback | null;
  retryCount?: number;
  reminderClaim?: Parameters<ReminderStore['ackDue']>[0];
};
export type Member = { user_id: Id; nickname: string; card: string; wxid: string };
export type Target = WhaleRecord | Id;
export type SendOpts = {
  target?: Target;
  text?: string;
  atName?: string;
  mentions?: string[];
  quoteMsgId?: string;
  quote_msg_id?: string;
  syntheticMsgId?: string;
  onReceipt?: Callback;
  waitMs?: number;
  targetUid?: string;
  targetName?: string;
  canClaim?: (() => boolean) | null | undefined;
  sendAsFile?: boolean;
  fileName?: string;
  sourceFilePath?: string;
  filePath?: string;
  wxid?: string;
};
export type SendArg = Target | SendOpts;
export type Share = {
  target?: Target;
  kind?: string;
  title?: unknown;
  desc?: unknown;
  url?: unknown;
  audioUrl?: unknown;
  thumbUrl?: unknown;
  syntheticMsgId?: string;
  waitMs?: number;
};
export type Send = (data: Fields, status?: number) => void;
export type FileTools = { maxBytes?: number; fileName?: string; mime?: string; sendJson: Send };
export type HttpTools = {
  res?: Res | null;
  readBody: () => Promise<Fields>;
  sendJson: Send;
  isLoopback?: boolean;
};

export type OutboxState = Required<Pick<Options,
  'idStore' | 'runtimeState' | 'launcher' | 'getCfg' | 'readWhaleConfig' | 'getDshReady' | 'getSocialV2State' | 'whaleForwardStore' | 'reminderStore' | 'isOnline' | 'verifyAuth' | 'recordConversationHistory' | 'log'
>> & {
  recentPatAcks: Fields[];
  groupMembersByGroupId: Map<number, Map<string, Member>>;
  noteObservedGroupMember: (groupNumId: Id, senderNumId: Id, senderName: unknown, cardName?: string, wxid?: string) => void;
  rememberSentMessageBinding: (sessionKey: string, syntheticId: unknown, realMsgId?: string) => void;
  notifyOutboxPollWaiters: (waiterSet: Waiters) => void;
  cancelControlledPat: (act: Action, error: string) => void;
  checkControlledPat: (act: Action) => boolean;
  waitForControlledPat: (item: Action) => Promise<Receipt>;
  closeOutboxWaiters: () => void;
  parseLongPollWaitMs: (urlObj: URL, maxWaitMs?: number) => number;
  waitOnOutboxSignal: (waiterSet: Waiters, waitMs: number, req: Req, res: Res | null) => Promise<void>;
  stickerGeneration: number;
  stickerJobs: Map<string, Sticker>;
  textOutboxQueue: Map<string, Text>;
  careOutboxQueue: Map<string, Care>;
  bridgeActionQueue: Map<string, Action>;
  sentOutboxMsgMap: Map<string, { sessionKey: string; realMsgId: string; }>;
  bridgeActionPollWaiters: Set<Notify>;
  reminderPollWaiters: Set<Notify>;
};

export type WhaleFiles = {
  inferWhaleMediaMeta: (fileName?: string, fallbackMime?: string) => { mime: string; mediaKind: string; };
  serveSafeStagedFile: (req: Req, res: Res | null, stagedPath: string, { maxBytes, fileName, mime, sendJson }: FileTools) => true | Promise<boolean>;
};
