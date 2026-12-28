// Opt-in live verification. Uses the current user's authorized AGY installation.
// The two prompts are synthetic. Do not log answers, session IDs, paths or environment.
import { AgyApiClient, executeAgyCliPrintTurn } from '../.runtime-ts/src/agy-client.js';
import { getClientLsHostStatus } from '../.runtime-ts/src/client-ls-runner.js';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readdirSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

if (!process.argv.includes('--live')) {
  console.error('使用 --live 执行真实 AGY 模型探测和两次短会话请求，会使用账号额度。');
  process.exitCode = 2;
} else {
  const workspaceDir = mkdtempSync(join(tmpdir(), 'hakimi-interop-'));
  const result = { checkedAt: new Date().toISOString(), stage: 'startup' };
  try {
    const client = new AgyApiClient({ workspaceDir, backendMode: 'auto', warmPoolEnabled: false });
    const { binaryPath } = client;
    const version = execFileSync(binaryPath, ['--version'], {
      cwd: workspaceDir, encoding: 'utf8', timeout: 15000, windowsHide: true,
      env: { ...process.env, AGY_CLI_DISABLE_AUTO_UPDATE: 'true' },
    }).trim();
    result.version = version.match(/\d+\.\d+\.\d+/)?.[0] ?? 'unknown';
    result.stage = 'discovery';
    result.desktopHost = getClientLsHostStatus().source;
    const status = await client.refreshClientLsStatus({ force: true });
    result.desktopConnected = Boolean(status.connected);
    const initial = await client.fetchAvailableModels({ force: true });
    result.autoCatalog = initial.source;
    client.setBackendMode('agy-cli');
    const [catalog, concurrent] = await Promise.all([client.fetchAvailableModels(), client.fetchAvailableModels()]);
    const cached = await client.fetchAvailableModels();
    if (!catalog.probed || catalog.source !== 'agy-cli' || !catalog.models.length ||
        !cached.probed || !concurrent.probed || cached.models.length !== catalog.models.length) throw Error();
    result.catalogSize = catalog.models.length;
    result.concurrentAndCached = true;
    const model = catalog.models.find(m => m.id === 'gemini-4-neon-low')?.id ??
      catalog.models.find(m => m.id.endsWith('-low'))?.id ?? catalog.models[0].id;
    result.model = model;
    const marker = 'OK' + randomBytes(5).toString('hex');
    result.turns = [];
    async function send(promptText, conversationId = '') {
      let deltas = 0;
      const turn = await executeAgyCliPrintTurn({
        binaryPath, workspaceDir, model, planOnly: true, promptText, conversationId, timeoutMs: 65000,
        onTextDelta: () => { deltas++; },
      });
      const matched = turn.response.trim() === marker;
      result.turns.push({ matched, deltas, elapsedMs: turn.timings.totalMs, backend: turn.timings.backend });
      if (turn.aborted || !turn.conversationId || !matched) throw Error();
      return turn.conversationId;
    }
    result.stage = 'new';
    const id = await send('Do not use tools or files. Reply with exactly this string, without punctuation: ' + marker);
    result.stage = 'resume';
    const resumed = await send('Without tools or files, repeat exactly your previous response, no punctuation.', id);
    result.sameConversation = id === resumed;
    if (!result.sameConversation || !result.turns.some(t => t.deltas > 0)) throw Error();
    result.stage = 'passed';
  } catch (error) {
    result.error = error?.timedOut ? 'timeout' : 'verification_failed';
    process.exitCode = 1;
  } finally {
    if (!readdirSync(workspaceDir).length) rmdirSync(workspaceDir);
    console.log(JSON.stringify(result, null, 2));
  }
}
