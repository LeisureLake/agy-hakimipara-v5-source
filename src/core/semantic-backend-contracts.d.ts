export interface Fallback {
  id: string;
  baseUrl: string;
  apiKey: string;
  model: string;
  enabled: boolean;
  disableThinking: boolean;
}

export interface SemanticAuxConfig {
  enabled: boolean;
  deleteCompletedSemanticTurn: boolean;
  backend: 'antigravity' | 'openai-compatible';
  antigravityModel: string;
  openaiBaseUrl: string;
  openaiApiKey: string;
  openaiChatModel: string;
  disableThinking: boolean;
  disableThinkingScope: 'silence_only' | 'all';
  openaiFallbacks: readonly Fallback[];
  embeddingEnabled: boolean;
  embeddingBackend: 'openai-compatible' | 'local-hash';
  embeddingBaseUrl: string;
  embeddingApiKey: string;
  embeddingModel: string;
  wakeEmbedTimeoutMs: number;
  historyEmbedTimeoutMs: number;
  llmSilenceJudgeEnabled: boolean;
  sleepLlmEnabled: boolean;
  timeoutMs: number;
}
