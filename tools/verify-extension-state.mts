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
const root = fs.mkdtempSync(path.resolve('.extension-roundtrip-'));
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
  const old: Loader = await import(pathToFileURL(path.join(root, 'src/extensions-loader.js')).href);
  const current: Loader = await import(
    pathToFileURL(path.resolve('.runtime-ts/src/extensions-loader.js')).href
  );

  const baseline = await exercise(old, old, true);
  for (const [direction, a, b] of [
    ['4→5', old, current],
    ['5→4', current, old],
    ['5→5', current, current],
  ] as const) {
    const result = await exercise(a, b, a === old);
    assert.deepEqual(result, baseline);
    console.log(
      direction,
      'matched',
      result.keys.length,
      'API keys, queue, watch lifecycle, disabled state and configuration',
    );
  }
} finally {
  fs.rmSync(root, { recursive: true, force: true, maxRetries: 4 });
}

async function exercise(writer: Loader, reader: Loader, legacyWriter: boolean) {
  const stateDir = fs.mkdtempSync(path.join(root, 'synthetic-'));
  const extensionsDir = path.join(stateDir, 'extensions');
  fs.mkdirSync(extensionsDir);
  const file = path.join(extensionsDir, 'probe.mjs');
  function update(reply: string) {
    fs.writeFileSync(
      file,
      `export default {
      id:'probe', name:'probe', version:'1.0.0',
      defaultConfig:{label:'default'},
      commands:{'/probe':async()=>({handled:true,reply:'${reply}'})},
    };`,
    );
    // v4.9.10 keys its ESM cache solely by rounded mtime. Give that reference
    // two distinct revisions. audit-extension106 covers identical mtimes on v5.
    if (legacyWriter) {
      const stamp = reply === 'before' ? 1700000000 : 1700000002;
      fs.utimesSync(file, stamp, stamp);
      assert.equal(Math.round(fs.statSync(file).mtimeMs), stamp * 1000);
    }
  }
  const options = { stateDir, extensionsDir, sandbox: false };
  update('before');
  const first = writer.createExtensionManager(options);
  const keys = Object.keys(first);
  const commands: string[] = [];
  function reply(result: Awaited<ReturnType<typeof first.runCommand>>) {
    assert(result.handled && 'reply' in result);
    return result.reply;
  }
  const status: boolean[] = [];
  try {
    await first.init();
    first.startWatch();
    status.push(first.getStats().watchActive);
    first.stopWatch();
    status.push(first.getStats().watchActive);
    commands.push(reply(await first.runCommand('/probe')));
    update('after');
    const queued = first.reload();
    const result = await first.runCommand('/probe');
    await queued;
    commands.push(reply(result));
    assert.deepEqual(commands, ['before', 'after']);
    assert.deepEqual(status, [true, false]);
    await first.updateConfig('probe', { label: '中文' });
    first.setEnabled('probe', false);
  } finally {
    await first.close();
  }
  const second = reader.createExtensionManager(options);
  try {
    await second.init();
    const enabled = second.list()[0]!.enabled;
    const config = second.getConfig('probe');
    assert.equal(enabled, false);
    assert.equal(config.label, '中文');
    assert.equal((await second.runCommand('/probe')).handled, false);
    second.setEnabled('probe', true);
    assert.equal(reply(await second.runCommand('/probe')), 'after');
    assert.deepEqual(Object.keys(second), keys);
    return { keys, commands, status, enabled, config };
  } finally {
    await second.close();
  }
}
