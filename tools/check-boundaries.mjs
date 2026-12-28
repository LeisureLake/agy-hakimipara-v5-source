import ts from 'typescript';
import { readFileSync, readdirSync } from 'node:fs';
import { posix } from 'node:path';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';

// Count unique local dependencies, including import types, re-exports and literal dynamic imports.
// Large assembly points may shrink but should not accumulate unrelated services.
const budgets = {
  'agy-client.ts': 18,
  'bridge.ts': 42,
  'client-ls-runner.ts': 18,
  'bridge/config-and-token-guard.ts': 25,
  'bridge/qq-send-chain-and-prompt-queue.ts': 18,
  'bridge/v2-media-and-voice-actions.ts': 16,
  'bridge/v5-bridge-bootstrap.ts': 31,
  'bridge/v5-bridge-channels.ts': 33,
  'bridge/v5-bridge-contracts.d.ts': 52,
  'bridge/v5-bridge-delivery.ts': 29,
  'bridge/v5-bridge-tools.ts': 19,
  'bridge/v5-social-config.ts': 16,
  'bridge/wake-prompt-and-scheduler.ts': 17,
  'routes/console-admin.ts': 17,
  'routes/index.ts': 25,
  'routes/social-v2-media.ts': 18,
  'v5/memory-records.ts': 20,
  'v5/social-settings.ts': 24,
};
const sources = readdirSync('src/core', { recursive: true })
  .map(p => p.replaceAll('\\', '/')).filter(p => /\.m?ts$/.test(p));
const graph = new Map(sources.map(f => [f, new Set()]));
const problems = [];
// Both back-edges are lazy and are used only after module initialization.
// Never exempt a static import, or any other loader. Report them separately.
const optionalAdapters = new Map([
  ['v5/public-video.ts', '../social-video-extractor.js'],
  ['v5/public-video-request.ts', '../safe-fetch.js'],
]);
const deferred = [];
const inward = { routes: 0, bridge: 0 };
for (const file of sources) {
  const text = readFileSync('src/core/' + file, 'utf8');
  const imports = ts.preProcessFile(text, true, true).importedFiles;
  const deps = new Set(imports.map(i => i.fileName).filter(d => d.startsWith('.'))
    .map(d => posix.join(posix.dirname(file), d)));
  if (deps.size > (budgets[file] ?? 15)) problems.push(file + ' imports ' + deps.size);
  if (deps.has('v2-hybrid-speedup.js')) problems.push(file + ' uses the public compatibility facade');
  if (/^bridge\/v5-bridge-/.test(file) && /:\s*Bridge(?:Assembly|Services)\s*[,)=;]/.test(text))
    problems.push(file + ' depends on all bridge services');
  if (/^v5\/wake-(policy|ownership)\.ts$/.test(file) && imports.length)
    problems.push(file + ' must stay independent of infrastructure');
  for (const d of deps) {
    const layer = d.split('/')[0];
    if (Object.hasOwn(inward, layer) && !/^(routes\/|bridge\/|bridge\.ts$)/.test(file)) {
      if (!file.startsWith('v5/')) problems.push(file + ' imports ' + d);
      else inward[layer]++;
    }
    // Shared browser/Node reasoning table is intentionally a plain script.
    const shared = file === 'v5/external-config.ts' && d === '../public/views/external-reasoning.js';
    if (!shared && /^\.\.\/(public|desktop|tests|scripts)\//.test(d)) problems.push(file + ' imports ' + d);
    const adapter = optionalAdapters.get(file);
    if (adapter && d === posix.join(posix.dirname(file), adapter) &&
        imports.filter(i => i.fileName === adapter).length === 1 && text.includes("await import('" + adapter + "')")) {
      deferred.push([file, d]);
      continue;
    }
    const target = d.replace(/js$/, 'ts');
    const dep = graph.has(target) ? target : target.replace(/\.ts$/, '.d.ts');
    if (graph.has(dep)) graph.get(file).add(dep);
  }
}
if (inward.routes > 83 || inward.bridge > 33) problems.push(JSON.stringify(inward));
const seen = new Set(), stack = new Set();
function walk(file) {
  if (stack.has(file)) problems.push('dependency cycle ' + [...stack, file].slice([...stack].indexOf(file)).join(' -> '));
  if (seen.has(file)) return;
  seen.add(file);
  stack.add(file);
  graph.get(file).forEach(walk);
  stack.delete(file);
}
sources.forEach(walk);
const reports = JSON.parse(execFileSync(process.execPath, ['tools/architecture-audit.mjs'], {encoding:'utf8'}));
for (const r of reports.slice(1)) {
  if (r.cycles.length || r.syncIO > 1447 || r.largest[0].lines > 1000)
    problems.push([r.root, r.cycles, r.syncIO, r.largest[0]]);
}
console.log({ sources: sources.length, deferred, inward, synchronousIO: reports[2].syncIO });
assert.deepEqual(problems, []);
