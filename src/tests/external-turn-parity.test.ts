import test from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const modules = (base: string) => ({
  backend: import(pathToFileURL(resolve(base, 'src/external-chat-backend.js')).href) as Promise<
    typeof import('../core/external-chat-backend.js')
  >,
  tools: import(pathToFileURL(resolve(base, 'src/external-chat-tools.js')).href) as Promise<
    typeof import('../core/external-chat-tools.js')
  >,
});
const current = modules('.runtime'),
  legacy = modules('compat');
test('External model settings, overrides, reasoning history and compaction retain 4.9.10 semantics', async () => {
  const [now, old] = await Promise.all([current.backend, legacy.backend]);
  const previous = {
    openaiBaseUrl: 'http://localhost:16600',
    openaiModel: 'local',
    openaiApiKey: 'dummy-local-only',
  };
  for (const patch of [
    {},
    { provider: 'gemini-api', model: 'models/my-model' },
    { openaiBaseUrl: 'http://localhost:5555', temperature: 2.5 },
    { maxTokens: 999999, geminiThinkingBudget: 0 },
    { clearApiKey: true, visionEnabled: false },
  ]) {
    const config = now.normalizeExternalApiConfig(patch, previous);
    assert.deepEqual(config, old.normalizeExternalApiConfig(patch, previous));
    assert.deepEqual(now.maskExternalApiConfig(config), old.maskExternalApiConfig(config));
  }
  const simulate = (api: typeof now) => {
    const store = new api.ExternalConversationStore();
    for (let i = 0; i < 55; i++)
      store.appendTurn('demo', {
        provider: 'openai-compat',
        model: 'local',
        userText: '用户' + i,
        assistantText: '消息' + i,
        reasoning: '示例' + i,
        reasoningFor: 'local',
      });
    const compact = store.compactInPlace('demo', { keepRecentMessages: 6, summaryText: '历史摘要' });
    const local = store.getMessages('demo', { reasoningModel: 'local' }),
      other = store.getMessages('demo', { reasoningModel: 'alt' });
    assert.ok(local.some((m) => m.reasoning));
    assert.ok(other.every((m) => !m.reasoning));
    return { compact, local, other };
  };
  assert.deepEqual(simulate(now), simulate(old));
});
test('Interleaved tool call fragments and Gemini nested schema retain arguments', async () => {
  const run = (api: Awaited<typeof current.tools>) => {
    const map: import('../core/external-chat-tools.js').CallMap = new Map();
    api.mergeOpenAiToolCallDeltas(map, [
      { index: 1, id: 'B', function: { name: 'read', arguments: '{}' } },
      { index: 0, id: 'A', function: { name: 'get_', arguments: '{"q":' } },
    ]);
    api.mergeOpenAiToolCallDeltas(map, [
      { index: 0, function: { name: 'time', arguments: '"北京时间"}' } },
    ]);
    return [
      api.finalizeOpenAiToolCalls(map),
      api.toGeminiToolsPayload([
        {
          name: 'query',
          parameters: {
            type: 'object',
            properties: { words: { type: 'array', items: { type: 'string', default: 'hello' } } },
          },
        },
      ]),
    ];
  };
  assert.deepEqual(run(await current.tools), run(await legacy.tools));
});
test('Inline lookup merges usage from both SSE completions including cached and reasoning tokens', async () => {
  const api = await current.backend;
  let round = 0;
  const result = await api.executeExternalChatTurn({
    sessionKey: 'group:1',
    promptText: '【本次消息快照】\n{"readThroughSeq":5}',
    extCfg: { openaiBaseUrl: 'http://localhost:19090/v1', openaiModel: 'local' },
    onInlineHostLookup: async () => ({
      handled: true,
      continuationPrompt: '<lookup-result type="history">测试</lookup-result>',
    }),
    fetchImpl: async () => {
      const content =
        round++ === 0 ? '<lookup type="history" query="测试"/>' : '<cat-reply seq="5">收到</cat-reply>';
      const frame = {
        choices: [{ delta: { content } }],
        usage: {
          prompt_tokens: 10,
          completion_tokens: 4,
          prompt_tokens_details: { cached_tokens: 3 },
          completion_tokens_details: { reasoning_tokens: 1 },
        },
      };
      return new Response('data: ' + JSON.stringify(frame) + '\n\ndata: [DONE]\n\n', {
        headers: { 'content-type': 'text/event-stream' },
      });
    },
  });
  assert.equal(round, 2);
  assert.equal(result.inlineLookupHops, 1);
  assert.equal(result.usage.cache_read_tokens, 6);
  assert.equal(result.usage.thinking_tokens, 2);
  assert.equal(result.usage.total_tokens, 28);
});
