// Optional local comparison requires the pre-refactor Git object.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const file = 'src/core/v5/qq-wake.ts';
const previous = 'd00ea47';
async function wakeFunction(text) {
  const tree = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const fn = tree.statements.find(n => ts.isFunctionDeclaration(n) && n.name?.text === 'buildWakeText');
  assert.ok(fn);
  // Keep file-local declarations together when a wake step is extracted.
  // Do not execute module initializers or load the live bridge for this microbenchmark.
  const helpers = tree.statements
    .filter(n => ts.isFunctionDeclaration(n) && n !== fn && n.body)
    .map(n => n.getText(tree));
  const code = ts.transpileModule([...helpers, 'export ' + fn.getText(tree)].join('\n'), {
    compilerOptions: { target: ts.ScriptTarget.ES2023, module: ts.ModuleKind.ESNext },
  }).outputText;
  return (await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'))).buildWakeText;
}
const current = await wakeFunction(readFileSync(file, 'utf8'));
const runs = { current };
if (process.argv.includes('--compare')) {
  runs.previous = await wakeFunction(execFileSync('git', ['show', previous + ':' + file], { encoding: 'utf8' }));
}
const unread = Array.from({ length: 12000 }, (_, seq) => ({
  seq, time: 1700000000000 + seq, text: seq === 11990 ? '昨天说过什么' : '消息' + seq, userId: 1,
}));
const snapshot = { wakeState: { unread }, wakeSnapshot: { messages: unread.slice(-500) } };
const measurements = {};
for (const mode of ['provider', 'disabled', 'enabled']) {
  const base = {
    cfg: { socialV2: { memoryV2: { enabled: mode !== 'disabled' } } },
    buildWakePromptV2: (_key, _reason, options) => JSON.stringify(options),
    sqliteMemory: { episodes: { recall: ({ query }) => ({ block: query }) } },
  };
  const invoke = fn => fn(base, {
    key: 'qq:group:1', dietMeta: {}, providerActive: mode === 'provider' && { context: 'local' },
  }, {}, snapshot, {}, { preCachedImages: [] }, { guidedWake: false, snapBlock: '' });
  const expected = invoke(current);
  assert.equal(JSON.parse(expected).episodeLine, mode === 'enabled' ? '昨天说过什么' : '');
  const results = {};
  for (const [name, fn] of Object.entries(runs)) {
    for (let i = 0; i < 30; i++) assert.equal(invoke(fn), expected);
    const times = [];
    for (let i = 0; i < 300; i++) {
      const start = performance.now();
      const output = invoke(fn);
      times.push((performance.now() - start) * 1000);
      assert.equal(output, expected);
    }
    times.sort((a, b) => a - b);
    results[name] = { medianUs: times[149], p95Us: times[284], p99Us: times[296] };
  }
  measurements[mode] = results;
}
console.log(JSON.stringify({ unread: unread.length, shown: 500, samples: 300, measurements }, null, 2));
