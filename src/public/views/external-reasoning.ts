declare var HakimiReasoning: Readonly<{
  provider: (url?: string) => string;
  labels: Record<string, string>;
  formats: Record<string, string>;
  resolve: (config: Partial<ReasoningConfig>) => {
    label?: string | undefined;
    format: string;
    choices: readonly string[];
    name: string;
    effort: string;
    budgetMode: boolean;
    min: number;
    max: number;
    protocol: string;
    vision: boolean;
    budget: number | null;
  };
}> &
  Record<string, unknown>;
type ReasoningConfig = {
  openaiBaseUrl: string;
  openaiModel: string | undefined;
  deepseekEffort?: string;
  openaiReasoning?: { format?: string; reported?: unknown; effort?: string; budget?: number | null };
};
// The browser build links the shared policy as a classic script.
declare const reasoningPolicy: typeof HakimiReasoning;
globalThis.HakimiReasoning = reasoningPolicy;
