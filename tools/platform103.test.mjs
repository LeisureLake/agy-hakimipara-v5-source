import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';

const runtime = file => import(pathToFileURL(resolve('.runtime-ts/src',file)));
async function scratch(t) {
  const root = await mkdtemp(join(tmpdir(),'platform103-'));
  t.after(() => rm(root,{recursive:true,force:true,maxRetries:3}));
  return root;
}

test('native permission hardening keeps a synthetic nested file readable', async t => {
  const { hardenDir, hardenFile, isHardened } = await runtime('state-acl.mjs');
  const root = await scratch(t);
  const dir = join(root,'state');
  const sub = join(dir,'child');
  const file = join(sub,'marker');
  await mkdir(sub,{recursive:true});
  await writeFile(file,'fixture');
  assert.ok(hardenDir(dir).ok,'native ACL change or verification failed');
  assert.ok(isHardened(dir));
  assert.equal(await readFile(file,'utf8'),'fixture');
  if (process.platform !== 'win32') {
    assert.equal((await stat(sub)).mode & 0o777,0o700);
    assert.equal((await stat(file)).mode & 0o777,0o600);
    const other = join(root,'other');
    await writeFile(other,'fixture');
    assert.ok(hardenFile(other).ok);
    assert.ok(isHardened(other));
    assert.equal((await stat(other)).mode & 0o777,0o600);
  }
});

if (process.platform === 'darwin') {
  test('native sips conversion produces a 9 by 8 grayscale matrix', async () => {
    const {tryDecodeWithSystemToolSync} = await runtime('image-dhash-decoder.js');
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
    assert.equal(tryDecodeWithSystemToolSync(png,'.png')?.length,72);
  });

  test('macOS directory EMFILE injection wakes on real transcript creation', async t => {
    const {transcriptWatchDirs,createTranscriptFileWatcher} = await runtime('client-ls/transcript-and-trajectory.js');
    const home = await scratch(t);
    const id = 'platform103';
    const [dir] = await transcriptWatchDirs(id,home);
    await mkdir(dir,{recursive:true});
    const watch = fs.watch;
    let injected = 0;
    t.mock.method(fs,'watch',(target,...args) => {
      if (target === dir) {
        injected++;
        throw Object.assign(new Error('directory fixture'),{code:'EMFILE'});
      }
      return watch(target,...args);
    });
    const watcher = createTranscriptFileWatcher(id,home);
    try {
      assert.ok(injected > 0);
      const pending = watcher.wait(3000);
      await writeFile(join(dir,'transcript.jsonl'),'{}\n');
      assert.equal(await pending,'fs_event');
    } finally {
      watcher.close();
    }
    assert.equal(await watcher.wait(),'closed');
  });
}
