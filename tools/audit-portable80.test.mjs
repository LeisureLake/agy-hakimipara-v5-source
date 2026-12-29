import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { MINIMAL_CORE_VERIFY_FILES, verifyPluginRuntimeFiles } from '../.runtime-ts/src/install-manifest.js';
import { verifyStagedFiles } from '../.runtime-ts/src/v5/update-incremental.js';

async function scratch(t) {
  const dir = await fs.mkdtemp(join(tmpdir(), 'portable80-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  return dir;
}

test('minimal MCP bootstrap can load runtime paths without an installed plugin', async t => {
  const root = await scratch(t);
  const file = join(root, 'runtime-paths.mjs');
  await fs.copyFile('.runtime-ts/src/runtime-paths.js', file);
  const api = await import(pathToFileURL(file));
  assert.equal(api.resolveDataDir(root), root);
  assert.equal(api.resolveNodeRuntimeExecutable({ execPath: process.execPath }).command, process.execPath);
});

test('preflight and final verifier agree on minimal, empty and missing files', async t => {
  const dir = await scratch(t);
  for (const parts of MINIMAL_CORE_VERIFY_FILES) {
    const file = join(dir, ...parts);
    await fs.mkdir(dirname(file), { recursive: true });
    await fs.writeFile(file, 'data');
  }
  await fs.writeFile(join(dir, 'package.json'), '{"version":"2.0.0"}');
  await verifyStagedFiles(dir);
  const check = () => verifyPluginRuntimeFiles(dir, { requireFull: false, errorPrefix: '下载的更新包不完整' });
  check();
  const file = join(dir, ...MINIMAL_CORE_VERIFY_FILES.at(-1));
  await fs.writeFile(file, '');
  for (const missing of [false, true]) {
    if (missing) await fs.unlink(file);
    const err = await verifyStagedFiles(dir).then(() => null, e => e);
    assert.match(err.message, /缺失或空文件/);
    assert.throws(check, { message: err.message });
  }
});
