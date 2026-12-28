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
    const target = d.replace(/js$/, 'ts');
    const dep = graph.has(target) ? target : target.replace(/\.ts$/, '.d.ts');
    if (graph.has(dep)) graph.get(file).add(dep);
  }
}
if (inward.routes > 83 || inward.bridge > 33) problems.push(JSON.stringify(inward));
// The static graph must be acyclic. Count every lazy edge in a separate full
// graph, including import() types absent from the emitted JavaScript.
function reachable(start) {
  const found = new Set([start]);
  for (const file of found) for (const dep of graph.get(file)) found.add(dep);
  return found;
}
const closure = new Map(sources.map(file => [file, reachable(file)]));
const visited = new Set();
const components = [];
for (const file of sources) {
  if (visited.has(file)) continue;
  const group = [...closure.get(file)].filter(other => closure.get(other).has(file)).sort();
  group.forEach(name => visited.add(name));
  if (group.length > 1 || graph.get(file).has(file)) components.push(group);
}
// These optional lookups happen after module initialization. Permit removal,
// never expansion. A static cycle also fails the independent static check below.
const known = [
  ['safe-fetch.ts', 'v5/fetch-addresses.ts', 'v5/public-video-request.ts'],
  ['social-video-extractor.ts', 'v5/public-video.ts'],
];
for (const group of components) {
  if (!known.some(list => list.join('|') === group.join('|'))) problems.push(group);
}
const reports = JSON.parse(execFileSync(process.execPath, ['tools/architecture-audit.mjs'], {encoding:'utf8'}));
for (const r of reports.slice(1)) {
  if (r.cycles.length || r.syncIO > 1447 || r.largest[0].lines > 1000)
    problems.push([r.root, r.cycles, r.syncIO, r.largest[0]]);
}
const summary = JSON.parse(execFileSync(process.execPath, ['tools/verify-maintenance.mts', '--strict'], {encoding:'utf8'}));
if (summary.sourceFilesOver1000) problems.push(summary);
console.log({ summary, sources: sources.length, components, inward, synchronousIO: reports[2].syncIO });
assert.deepEqual(problems, []);
