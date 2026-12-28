import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createContext, runInContext } from 'node:vm';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

function load(root: string) {
  const ctx = createContext({ URL, console: { warn() {} } });
  const run = (code: string): unknown => runInContext(code, ctx, { timeout: 2000 });
  const script = (name: string) => run(readFileSync(join(root, 'public', 'views', name + '.js'), 'utf8'));
  for (const name of [
    'view-registry',
    'store',
    'external-reasoning',
    'market-diagnostics',
    'memory-growth',
  ])
    script(name);
  return { run, script };
}

test('classic scripts preserve global views, subscriptions and collision history on reload', async () => {
  async function check(root: string) {
    const { run, script } = load(root);
    run(`const changes=[];
 const off=HakimiStore.subscribe('panel',(value,prev,key)=>changes.push([value,prev,key]));
 HakimiStore.set('panel','a');
 HakimiStore.markDirty('panel');
 HakimiViews.register('profile',{v:1});`);
    script('view-registry');
    script('store');
    await run(`(async()=>{
 HakimiViews.register('profile',{v:2});
 HakimiStore.set('panel','b');off();HakimiStore.set('panel','c');
 await Promise.all([1,2].map(i=>HakimiStore.runSingleFlight('refresh',async()=>{changes.push(i)})));
 })()`);
    return run(
      `JSON.stringify([changes,HakimiStore.snapshot(),HakimiStore.isDirty('panel'),HakimiViews.require('profile').v,HakimiViews.getCollisions().length,typeof renderGrowthProfiles,typeof renderPluginDiagnostics])`,
    );
  }
  const result = await check('dist');
  assert.equal(result, await check('compat'));
  assert.equal(
    result,
    JSON.stringify([
      [['a', null, 'panel'], ['b', 'a', 'panel'], 1],
      { panel: 'c' },
      true,
      1,
      1,
      'function',
      'function',
    ]),
  );
});
test('control panel model settings retain 4.9.10 protocols, budget limits and labels', () => {
  const a = load('compat'),
    b = load('dist');
  for (const [host, model] of [
    ['api.openai.com', 'gpt-5.2'],
    ['api.deepseek.com', 'deepseek-v4-pro'],
    ['openrouter.ai', 'openai/o3'],
    ['dashscope.aliyuncs.com', 'qwen3-plus'],
    ['example.invalid', 'unknown'],
  ]) {
    for (const format of ['auto', 'disabled', 'budget', 'openai', 'router']) {
      const cfg = {
        openaiBaseUrl: 'https://' + host + '/v1',
        openaiModel: model,
        openaiReasoning: { format, budget: 1024, effort: 'on' },
      };
      const code = 'JSON.stringify(HakimiReasoning.resolve(' + JSON.stringify(cfg) + '))';
      assert.equal(a.run(code), b.run(code));
    }
  }
});
