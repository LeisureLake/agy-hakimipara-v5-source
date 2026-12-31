import {
  buildIdiomLlmDirective,
  type detectIdiomTrigger,
  formatIdiomHelpText,
  formatIdiomNotFoundReply,
  formatLocalIdiomReply,
  lookupIdiomLocal,
  type normalizeIdiomAnalyzerConfig,
  resolveIdiomEntry,
} from '../idiom-analyzer.js';

type Trigger = ReturnType<typeof detectIdiomTrigger>;
type Config = ReturnType<typeof normalizeIdiomAnalyzerConfig>;
type History = { word: string; sender: string; triggerMode: string; source: string; preview: string };
type IdiomPlan =
  | { kind: 'none' }
  | { kind: 'help'; text: string }
  | { kind: 'local'; text: string; forward: 'force' | 'never'; history: History & { mode: 'local' }; activity: string }
  | {
      kind: 'llm';
      pending: { word: string; entry: ReturnType<typeof lookupIdiomLocal>; directive: string; mode: string; sender: string };
      history: History & { mode: 'llm' };
      activity: string;
    };

// The host owns session routing, delivery receipts, history writes and model scheduling.
export async function planIdiom(trigger: Trigger, config: Config, sender: string): Promise<IdiomPlan> {
  if (!trigger.triggered) return { kind: 'none' };
  const { word, mode } = trigger;
  if (!word) return mode === 'slash' ? { kind: 'help', text: formatIdiomHelpText(config) } : { kind: 'none' };

  if (trigger.useLlm) {
    // Model requests only need local reference material. Never wait for the online dictionary here.
    const entry = lookupIdiomLocal(word);
    const directive = buildIdiomLlmDirective({ word, entry, config, sender });
    return {
      kind: 'llm',
      pending: { word, entry, directive, mode, sender },
      history: {
        word, sender, mode: 'llm', triggerMode: mode, source: entry?.source || 'web_search',
        preview: `已直唤大模型润色（参考来源：${entry?.source || '待联网核实'}）`,
      },
      activity: `[idiom_analyze] 触发大模型成语解析「${word}」（${mode}）`,
    };
  }

  const entry = await resolveIdiomEntry(word, { enableOnline: config.enableOnlineLookup !== false });
  const text = entry
    ? formatLocalIdiomReply(entry, { showDerivation: config.showDerivation, prefix: config.replyPrefix })
    : formatIdiomNotFoundReply(word, { prefix: config.replyPrefix });
  const source = entry?.source || 'not_found';
  return {
    kind: 'local',
    text,
    forward: config.packAsForward ? 'force' : 'never',
    history: { word, sender, mode: 'local', triggerMode: mode, source, preview: text.slice(0, 260) },
    activity: `[idiom_analyze] 0-Token 秒回「${word}」（${source}）`,
  };
}

export function reservesIdiomCommand(text: string) {
  return /^\/(?:成语|idiom)(?:\s|$|[\u4e00-\u9fff])/iu.test(text) &&
    !/^\/成语(?:加白|移白|白名单)(?:\s|$)/u.test(text);
}
