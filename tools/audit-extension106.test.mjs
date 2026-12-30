import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, mkdir, writeFile, utimes, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createExtensionManager} from '../.runtime-ts/src/extensions-loader.js';

test('single-file reload sees equal-sized edits with the same file timestamp', async (t) => {
  const stateDir = await mkdtemp(join(tmpdir(), 'reload-'));
  t.after(() => rm(stateDir, {recursive:true, force:true, maxRetries:4}));
  const extensionsDir = join(stateDir, 'extensions');
  await mkdir(extensionsDir);
  const file = join(extensionsDir, 'probe.mjs');
  async function update(value) {
    await writeFile(file, `export default {id:'probe',name:'probe',version:'1.0.0',
      commands:{'/probe':async()=>({handled:true,reply:'${value}'})}};`);
    await utimes(file, 1700000000, 1700000000);
  }
  const manager = createExtensionManager({stateDir, extensionsDir, sandbox:false});
  try {
    await update('first');
    await manager.init();
    assert.equal((await manager.runCommand('/probe')).reply,'first');
    for (const expected of ['other','third','other']) {
      await update(expected);
      const pending = manager.reload();
      const [result] = await Promise.all([manager.runCommand('/probe'), pending]);
      assert.equal(result.reply,expected);
    }
  } finally {
    await manager.close();
  }
});
