import { normalizeExternalApiConfig, sanitizeExternalUrlBase } from '../core/v5/external-config.js';
import type { Line, Config } from './chat.js';
type Result = {
  choices?: { message?: { content?: string } }[];
  candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[];
};
export function textModel(
  config: Config,
  role: string,
  request = fetch,
  env: NodeJS.ProcessEnv = process.env,
) {
  const raw = config.agy?.externalApi ?? {};
  const provider = env.HAKIMI_LITE_PROVIDER || config.agy?.backendMode || '';
  if (provider !== 'openai-compat' && provider !== 'gemini-api')
    throw Error('请在 agy.backendMode 或 HAKIMI_LITE_PROVIDER 中指定 openai-compat 或 gemini-api');
  const gemini = provider === 'gemini-api';
  const flatGemini = String(raw.provider || raw.targetProvider || '').trim() === 'gemini-api';
  const explicit = raw[gemini ? 'geminiBaseUrl' : 'openaiBaseUrl'];
  const selected = explicit === undefined && flatGemini === gemini ? raw.baseUrl : explicit;
  if (selected && !sanitizeExternalUrlBase(selected)) throw Error('简洁模式模型地址无效');
  const ext = normalizeExternalApiConfig(raw);
  const apiKey = String(env.HAKIMI_LITE_API_KEY || ext[gemini ? 'geminiApiKey' : 'openaiApiKey'] || '');
  const base = gemini ? ext.geminiBaseUrl : ext.openaiBaseUrl;
  const model = gemini ? ext.geminiModel : ext.openaiModel;
  const url = new URL(
    gemini
      ? base.replace(/\/v1beta$/, '') + '/v1beta/models/' + encodeURIComponent(model) + ':generateContent'
      : base.replace(/\/chat\/completions$/, '') + '/chat/completions',
  );
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (!local && url.protocol !== 'https:') throw Error('远程模型地址需使用 HTTPS');
  if (!local && !apiKey) throw Error('简洁模式未配置模型密钥');
  const system = '你是 QQ 聊天助手。只输出发给对方的纯文本，不使用工具和命令。\n' + role.slice(0, 8000);
  return async (lines: readonly Line[], signal: AbortSignal) => {
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (apiKey)
      headers[gemini ? 'x-goog-api-key' : 'authorization'] = gemini ? apiKey : 'Bearer ' + apiKey;
    const messages = lines.map(({ role, content, speaker }) => ({
      role,
      content: role === 'user' && speaker ? '[群友' + speaker + '] ' + content : content,
    }));
    const body = gemini
      ? {
          systemInstruction: { parts: [{ text: system }] },
          contents: messages.map((x) => ({
            role: x.role === 'assistant' ? 'model' : 'user',
            parts: [{ text: x.content }],
          })),
        }
      : { model, messages: [{ role: 'system', content: system }, ...messages], stream: false };
    const res = await request(url, {
      method: 'POST',
      redirect: 'error',
      headers,
      body: JSON.stringify(body),
      signal,
    });
    if (!res.ok) throw Error('模型请求失败 ' + res.status);
    const result = (await res.json()) as Result;
    const reply = gemini
      ? result.candidates?.[0]?.content?.parts
          ?.filter((p) => !p.thought)
          .map((x) => x.text)
          .join('')
      : result.choices?.[0]?.message?.content;
    if (typeof reply !== 'string' || !reply.trim()) throw Error('没有文本回复');
    return reply;
  };
}
