export type ControllerConfig = {
  syncToSharedMemory?: boolean;
  browserPath?: string;
  debugPort?: number;
  muteOnLaunch?: boolean;
  silentMinimize?: boolean;
};
export type ControllerOptions = {
  stateDir?: string;
  getConfig?: () => ControllerConfig | undefined;
  fetchImpl?: typeof fetch;
  log?: (msg: string) => void;
};
export type ReadyOptions = { openHome?: boolean; pauseOnOpen?: boolean; mute?: boolean; minimize?: boolean };
export type PageState = {
  captchaDetected?: boolean;
  loginRequired?: boolean;
  url?: string;
  canonicalUrl?: string;
  title?: string;
  author?: string;
  danmaku?: string[];
  isLive?: boolean;
};
export type Capture = {
  ok: boolean;
  state?: PageState;
  reason?: string;
  base64?: string;
  frameCount?: number;
};
export type Profile = { name: string; secUid: string; conversationId: string; convType: string };
export type SidebarRow = Profile & {
  rawName: string;
  previewMentionsSelf: boolean;
  unreadCount: number;
  timeText: string;
  sidebarRight: number;
};
export type ChatMessage = {
  fromMe: boolean;
  text: string;
  senderName: string;
  secUid: string;
  mentionsSelf: boolean;
  sharedVideoId: string;
};
export type ActionResult = { ok: boolean; reason?: string; error?: string };
export type ActionStep = ActionResult & { sidebarRight?: number } & (
    { needCdpClick: true; clickX: number; clickY: number } | { needCdpClick?: false }
  );
export type ChatStep = ActionStep & {
  expectedTitle?: string;
  actualName?: string;
  secUid?: string;
  conversationId?: string;
  convType?: string;
};
export type ReadStep = ActionStep & {
  msgs?: ChatMessage[];
  convType?: string;
  headerMismatch?: boolean;
  currentHeader?: string;
  expectedTitle?: string;
};
export type ChatOptions = {
  targetSecUid?: string;
  conversationId?: string;
  convType?: string;
  mentions?: unknown;
};
export type ReadOptions = {
  allowedNames?: string[];
  allowedSecUids?: string[];
  selfName?: string;
  maxOpen?: number;
};
