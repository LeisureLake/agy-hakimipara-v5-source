type LiveSession = {
  sessionId?: string;
  key: string;
  conversationId?: string;
  model?: string;
  effort?: string;
  running?: boolean;
  queued?: number;
  currentTool?: string;
  updatedAt?: number;
  displayName?: string;
};
type LiveStatus = {
  backend?: string;
  defaultModel?: string;
  defaultEffort?: string;
  quotaFallbackBackend?: string;
  externalApi?: EngineConfig;
  quotaFallbackActive?: boolean;
  sessions?: LiveSession[];
  activeTurns?: number;
};
type LiveMessage = { text?: string; message?: string; content?: string };
type LiveToolArguments = LiveMessage &
  Partial<
    Record<
      | 'TypeName'
      | 'typeName'
      | 'type_name'
      | 'reply'
      | 'stickerId'
      | 'id'
      | 'keyword'
      | 'name'
      | 'emotion'
      | 'caption'
      | 'prompt'
      | 'query'
      | 'scene'
      | 'url',
      string
    >
  > & { messages?: string | (string | LiveMessage)[] };
type LiveArgs = LiveToolArguments | string | null | undefined;
type LiveEventData = Omit<OvLiveEvent, 'args' | 'error'> & {
  callId?: string | undefined;
  effort?: string;
  conversationId?: string;
  seq?: number;
  promptPreview?: string;
  args?: LiveArgs;
  error?: unknown;
  durationSeconds?: number;
  output?: unknown;
  entries?: string[];
  text?: string;
  usage?: Record<string, number>;
};
type LiveSnapshot = { history?: LiveEventData[]; sessionNames?: Record<string, string>; status?: LiveStatus };
type LiveUtterance = { text: string; failed: boolean };
type LiveToolEntry = { rawName: string; label: string; done: boolean; isError: boolean };
type LivePendingTool = {
  callId?: string | undefined;
  toolName: string;
  card: HTMLDetailsElement;
  pill: HTMLElement;
  durEl: HTMLElement;
  detail: HTMLElement;
  done: boolean;
  spokenRefs: LiveUtterance[];
  toolMeta: LiveToolEntry;
};
type LiveView = Record<
  | 'el'
  | 'keyPill'
  | 'statusPill'
  | 'modelEl'
  | 'convEl'
  | 'timeEl'
  | 'promptEl'
  | 'bodyEl'
  | 'activityEl'
  | 'activityTextEl'
  | 'activityElapsedEl'
  | 'decisionEl'
  | 'toolsSummaryEl'
  | 'toolsListEl'
  | 'footerEl',
  HTMLElement
> &
  Record<
    | 'activeTextEl'
    | 'activeThinkingEl'
    | 'activeThinkingDetails'
    | 'activeThinkingTitleEl'
    | 'activeThinkingPreviewEl'
    | 'activeThinkingMetaEl',
    HTMLElement | null
  > & {
    startedAt: number;
    running: boolean;
    lastBlockType: string;
    activeThinkingChars: number;
    openTools: LivePendingTool[];
    toolsList: LiveToolEntry[];
    spokenEntries: LiveUtterance[];
    hasTextDelta: boolean;
    imageSubagentCalled?: boolean;
  };
type LiveActionResult = {
  ok: boolean;
  translated?: boolean;
  text?: string;
  stopped?: boolean;
  error?: string;
  key?: string;
};
