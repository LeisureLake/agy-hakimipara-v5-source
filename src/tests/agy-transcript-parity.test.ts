import test from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, mkdirSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import * as budget from '../core/agy/prompt-budget-and-preview.js';
import * as transcript from '../core/client-ls/transcript-and-trajectory.js';
import * as maintenance from '../core/client-ls-maintenance.js';
const legacy = <T,>(module: string): Promise<T> =>
  import(pathToFileURL(resolve('compat/src', module + '.js')).href);
test('AGY retains prompt budget, snapshot boundaries, privacy and per-channel guard settings', async () => {
  const old = await legacy<typeof budget>('agy/prompt-budget-and-preview');
  const text =
    '规则'.repeat(500) +
    '\n\n【黑话参考】' +
    '术语'.repeat(1600) +
    '\n\n【本次消息快照】\n' +
    JSON.stringify({ messages: [{ seq: 1, sender: '朋友', text: '猫😺' }] });
  for (const size of [2000, 28000, 3200])
    assert.equal(budget.fitPromptWithinBudget(text, size), old.fitPromptWithinBudget(text, size));
  assert.equal(budget.summarizePromptForLivePreview(text), old.summarizePromptForLivePreview(text));
  const opts = { privateOverride: { enabled: true, maxTurnsPerConv: 102, compressMode: 'zero_token' } };
  for (const session of ['qq:private:11', 'wechat:private:11', 'bili-dm:11', 'qq:group:11'])
    assert.deepEqual(
      budget.resolveEffectiveContextGuard(opts, session),
      old.resolveEffectiveContextGuard(opts, session),
    );
  assert.deepEqual(budget.sanitizeForLive({ args: { token: 'dummy', value: 'hello' } }), {
    args: { token: '[REDACTED]', value: 'hello' },
  });
});
test('Legacy JSONL supports a cold read, incomplete UTF-8 tail, appended step and file replacement', async (t) => {
  const before = await legacy<typeof transcript>('client-ls/transcript-and-trajectory');
  const home = mkdtempSync(join(tmpdir(), 'agy-v5-history-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const dir = join(
    home,
    '.gemini',
    transcript.DAEMON_PRODUCT_DIRS[0]!,
    'brain',
    'sample',
    '.system_generated',
    'logs',
  );
  mkdirSync(dir, { recursive: true });
  const file = join(dir, 'transcript_full.jsonl');
  const msg = (i: number, s: string) =>
    JSON.stringify({ type: 'USER_INPUT', content: s, step_index: i }) + '\n';
  writeFileSync(file, msg(10, '字'.repeat(100000)));
  const cold = await transcript.readTranscriptState('sample', home, () => false);
  assert.deepEqual(cold?.entries, before.readTranscriptEntries('sample', home));
  const bytes = Buffer.from(msg(11, '猫😺'));
  const split = bytes.indexOf('😺') + 1;
  for (const piece of [bytes.subarray(0, split), bytes.subarray(split)]) {
    appendFileSync(file, piece);
    assert.deepEqual(
      transcript.readTranscriptEntries('sample', home),
      before.readTranscriptEntries('sample', home),
    );
  }
  assert.equal(transcript.readTranscriptEntries('sample', home).at(-1)?.content, '猫😺');
  writeFileSync(file, msg(0, '重开'));
  assert.equal(transcript.readTranscriptState('sample', home)?.maxStep, 0);
});
test('Rotation prunes only idle owned archives and checks protection again after reading metadata', async () => {
  const previous = await legacy<typeof maintenance>('client-ls-maintenance');
  const run = async (api: typeof maintenance, protect: boolean) => {
    const requests: string[] = [];
    let active = false;
    const result = await api.cleanupRotatedArchive({
      enabled: true,
      id: 'temp',
      isProtected: () => active,
      rpc: async (method) => {
        requests.push(method);
        active = protect;
        return {
          id: 'temp',
          state: { runState: 'RUN_STATE_IDLE' },
          annotations: { archived: true, tags: ['qq-cat', 'rotated'] },
        };
      },
    });
    assert.equal(requests.length, protect ? 1 : 2);
    return { result, requests };
  };
  for (const protect of [true, false])
    assert.deepEqual(await run(maintenance, protect), await run(previous, protect));
});
test('Independent AGY writers merge identical updates and supersede stale annotation requests', async () => {
  const calls: string[] = [];
  const write = async (_endpoint: maintenance.Endpoint, id: string) => {
    calls.push(id);
    return { ok: true };
  };
  const endpoint = { address: 'local-test' };
  const first = maintenance.archiveWriter(write),
    second = maintenance.archiveWriter(write);
  try {
    const stale = first.update(endpoint, 'sample', true);
    const newest = second.update(endpoint, 'sample', false);
    assert.equal(newest, second.update(endpoint, 'sample', false));
    assert.equal((await stale).superseded, true);
    assert.equal((await newest).ok, true);
    assert.deepEqual(calls, ['sample']);
  } finally {
    first.release();
    second.release();
  }
});

test('AGY session v1 round trip keeps resumable IDs and drops ephemeral external history', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'agy-state-roundtrip-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const stateFile = join(home, 'agy-sessions.json');
  const before = await legacy<typeof import('../core/agy-client.js')>('agy-client');
  const current: typeof before = await import(pathToFileURL(resolve('.runtime/src/agy-client.js')).href);
  const options = {
    stateFile,
    homeDir: home,
    workspaceDir: home,
    resolveKey: (id: string) => 'private:' + id,
  };
  const original = new before.AgyApiClient(options);
  const session = original._ensureSessionRecord('123');
  Object.assign(session, {
    conversationId: 'local-1',
    conversationModel: session.model,
    convTurns: 7,
    lastPromptTokens: 5555,
    rotatedArchiveIds: ['old-1', 'old-2'],
    eventSeq: 20,
  });
  Object.assign(original._ensureSessionRecord('456'), {
    conversationId: 'ext-openai-demo',
    convTurns: 2,
  });
  original.flushStateSync();
  await original.flushStateAsync();
  const upgraded = new current.AgyApiClient(options);
  assert.equal(upgraded._sessions.get('456')?.conversationId, null);
  assert.equal(upgraded._sessions.get('123')?.lastPromptTokens, 5555);
  const row = upgraded._sessions.get('123')!;
  row.lastPrivateCompactAt = 123456;
  row.privateCompactCount = 3;
  row.lastPromptTokens = 0;
  upgraded.flushStateSync();
  await upgraded.flushStateAsync();
  const restarted = new current.AgyApiClient(options);
  assert.equal(restarted._sessions.get('123')?.lastPrivateCompactAt, 123456);
  assert.equal(restarted._sessions.get('123')?.privateCompactCount, 3);
  const restored = new before.AgyApiClient(options);
  const final = restored._sessions.get('123')!;
  assert.equal(final.conversationId, 'local-1');
  assert.equal(final.convTurns, 7);
  assert.equal(final.eventSeq, 20);
  assert.deepEqual(final.rotatedArchiveIds, ['old-1', 'old-2']);
  assert.equal(restored._sessions.get('456')?.convTurns, 0);
});

test('AGY home resolution and isolated storage validation agree on default, disabled, relative, custom and unsafe paths', async () => {
  const old = await legacy<typeof import('../core/v5/agy-home-paths.js')>('agy/bot-home-isolation');
  const current = await import('../core/v5/agy-home-paths.js');
  const dataDir = resolve('fixture-data'),
    realHomeDir = resolve('fixture-home'),
    workspaceDir = join(dataDir, 'workspace');
  const options = { dataDir, workspaceDir, realHomeDir };
  for (const raw of [
    '',
    'profile',
    realHomeDir,
    dataDir,
    workspaceDir,
    join(workspaceDir, 'nested'),
    'bad\nvalue',
    '//network/share',
    'a'.repeat(513),
  ]) {
    assert.deepEqual(
      current.validateSafeBotAgyHomePath(raw, options),
      old.validateSafeBotAgyHomePath(raw, options),
    );
  }
  for (const cfg of [
    {},
    { botAgyHomeEnabled: false },
    { botAgyHomeEnabled: true },
    { botAgyHome: 'legacy' },
    { botAgyHomePath: 'custom', botAgyHomeEnabled: true },
  ]) {
    const params = { dataDir, env: { BOT_AGY_HOME: 'override' } };
    assert.deepEqual(
      current.resolveEffectiveBotAgyHome(cfg, params),
      old.resolveEffectiveBotAgyHome(cfg, params),
    );
  }
});
test('model aliases, quota families, prompt envelopes and nested conversation IDs remain compatible', async () => {
  type Models = typeof import('../core/v5/client-models.js');
  const current: Models = await import(pathToFileURL(resolve('.runtime/src/v5/client-models.js')).href);
  const old = await legacy<Models>('client-ls/model-catalog-and-bootstrap');
  const available = ['gemini-2.5-flash', 'claude-sonnet-low', 'gemini-pro-xhigh', 'gpt-oss'];
  for (const model of [...available, 'flash', 'pro', 'sonnet', 'unknown', '']) {
    assert.equal(current.resolveQuotaModelFamily(model), old.resolveQuotaModelFamily(model));
    assert.equal(current.formatClientModelDisplayName(model), old.formatClientModelDisplayName(model));
    assert.equal(
      current.resolveCompatibleClientLsModel(model, available),
      old.resolveCompatibleClientLsModel(model, available),
    );
  }
  const options = { userTeamsTier: 'free', allowedSortLabels: new Set(['active', 'unavailable']) };
  const supplied = [
    { label: 'active', quotaInfo: {} },
    { label: 'hidden', hidden: true },
    { label: 'unavailable', requiresUpgrade: true },
  ];
  assert.deepEqual(
    current.filterAccessibleClientModels(supplied, options),
    old.filterAccessibleClientModels(supplied, options),
  );
  for (const record of [
    { conversation: { id: 'primary' }, id: 'fallback' },
    { trajectory: { cascadeId: 'sample' } },
    { id: 'bad id' },
    null,
  ]) {
    assert.equal(current.extractConversationId(record), old.extractConversationId(record));
  }
  for (const text of ['QQ', '微信私聊', '【会话令牌】', '[通用适配器]'])
    for (const guidedWake of [true, false]) {
      assert.equal(
        current.buildFirstTurnSystemEnvelope('', text, { guidedWake }),
        old.buildFirstTurnSystemEnvelope('', text, { guidedWake }),
      );
      assert.equal(
        current.buildFollowUpEnvelope(text, { guidedWake }),
        old.buildFollowUpEnvelope(text, { guidedWake }),
      );
    }
});
