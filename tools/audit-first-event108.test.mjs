import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {mkdtemp, mkdir, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {EventEmitter} from 'node:events';
import {createTranscriptFileWatcher, transcriptWatchDirs} from '../.runtime-ts/src/client-ls/transcript-and-trajectory.js';

test('a silent directory watcher cannot lose the initial transcript or wake on unrelated files', async t=>{
  const root=await mkdtemp(join(tmpdir(),'first-event108-'));
  t.after(()=>rm(root,{recursive:true,force:true,maxRetries:3}));
  const [dir]=await transcriptWatchDirs('example',root);
  await mkdir(dir,{recursive:true});
  const watch=fs.watch;
  t.mock.method(fs,'watch',(target,...args)=>{
    if(target!==dir) return watch(target,...args);
    const silent=new EventEmitter();
    silent.close=()=>silent.emit('close');
    return silent;
  });
  for(const [name,expected] of [['other.jsonl','timeout'],['transcript.jsonl','fs_event']]){
    const watcher=createTranscriptFileWatcher('example',root);
    try {
      const wake=watcher.wait(850);
      await writeFile(join(dir,name),'{}\n');
      assert.equal(await wake,expected);
    } finally { watcher.close(); }
    assert.equal(await watcher.wait(),'closed');
  }
});
