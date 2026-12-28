import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
const commit = execFileSync('git', ['-C', '../agyhakimipara', 'rev-parse', 'v4.9.10^{commit}'], {
  encoding: 'utf8',
}).trim();
assert.equal(commit, '8b8878eab1ced5b8e4d557e9f41afa59c7604b84');

type Loader = typeof import('../src/core/extensions-loader.js');
type Market = typeof import('../src/core/extension-market.js');
async function load(base: string) {
  const file = (name: string) => pathToFileURL(path.join(base, 'src', name + '.js')).href;
  const loader: Loader = await import(file('extensions-loader'));
  const market: Market = await import(file('extension-market'));
  return { loader, market };
}
type Version = Awaited<ReturnType<typeof load>>;
const root = fs.mkdtempSync(path.resolve('.market-state-'));
try {
  const archive = path.join(root, 'reference.tar');
  execFileSync('git', [
    '-C',
    '../agyhakimipara',
    'archive',
    '--format=tar',
    '--output=' + archive,
    commit,
    'src',
    'hooks',
    'cat-workspace/.agents/plugins/qq-cat-runtime',
    'package.json',
  ]);
  execFileSync('tar', ['-xf', archive, '-C', root]);

  const old = await load(root);
  const current = await load(path.resolve('.runtime-ts'));
  assert.deepEqual(Object.keys(current.market), Object.keys(old.market));
  const baseline = await exercise(old, old);
  for (const [writer, reader] of [
    [old, current],
    [current, old],
    [current, current],
  ] as const)
    assert.deepEqual(await exercise(writer, reader), baseline);
  console.log(
    'Market matched local install, concurrent conflict, configuration, overwrite, reload and removal',
  );
} finally {
  fs.rmSync(root, { recursive: true, force: true, maxRetries: 4 });
}
async function exercise(writer: Version, reader: Version) {
  const dir = fs.mkdtempSync(path.join(root, 'env-'));
  const opts = {
    stateDir: path.join(dir, 'state'),
    extensionsDir: path.join(dir, 'extensions'),
    sandbox: false,
  };
  function setup(version: Version) {
    const mgr = version.loader.createExtensionManager(opts);
    const market = version.market.createExtensionMarket({
      extensionManager: mgr,
      fetcher: async () => {
        throw Error('unexpected remote request');
      },
    });
    return { mgr, market };
  }
  const input = (version: string) => ({
    files: [
      {
        path: 'probe.mjs',
        content: `export default {id:'probe',name:'Probe',version:'${version}',module:'behavior',defaultConfig:{color:'green'},commands:{'/probe':async()=>({handled:true,reply:'${version}'})}};`,
      },
    ],
  });
  const first = setup(writer);
  const results: unknown[] = [Object.keys(first.market)];
  try {
    await first.mgr.init();
    const installing = first.market.installLocal(input('1.0.0'));
    const conflict = await first.market.remove('probe', { allowLocal: true });
    const installed = await installing;
    assert.equal(installed.ok, true, JSON.stringify(installed));
    assert('status' in conflict && conflict.status === 409);
    await first.mgr.updateConfig('probe', { color: '蓝' });
    results.push(installed, conflict, first.market.getProgress(), await first.mgr.runCommand('/probe'));
  } finally {
    await first.mgr.close();
  }
  const second = setup(reader);
  try {
    await second.mgr.init();
    const { mgr, market } = second;
    const pending = await market.installLocal(input('2.0.0'));
    assert('approvalId' in pending && pending.approvalId);
    const updated = await market.installLocal({}, { overwrite: true, approvalId: pending.approvalId });
    assert.equal(updated.ok, true, JSON.stringify(updated));
    const cfg = mgr.getConfig('probe');
    assert.equal(cfg.color, '蓝');
    results.push(updated, cfg, await mgr.runCommand('/probe'), market.getProgress());
    const removed = await market.remove('probe', { allowLocal: true });
    assert(removed.ok);
    assert.equal(fs.existsSync(path.join(opts.extensionsDir, 'probe')), false);
    results.push(removed.ok, market.getProgress());
  } finally {
    await second.mgr.close();
  }
  return results;
}
