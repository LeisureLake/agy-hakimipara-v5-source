import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {getCrossPetArtInstallDir,uninstallCrossPetArtPack} from '../.runtime-ts/src/pet-art-store.js';

test('356 art removal detaches a changed child without traversing its target',async t=>{
  const root=await fs.promises.mkdtemp(join(tmpdir(),'art-change-'));
  const stateDir=join(root,'state');
  const pack=getCrossPetArtInstallDir(stateDir);
  const entry=join(pack,'fixture'),target=join(root,'target');
  await fs.promises.mkdir(entry,{recursive:true});
  await fs.promises.mkdir(target);
  await fs.promises.writeFile(join(target,'marker'),'keep');
  t.after(()=>fs.promises.rm(root,{force:true,recursive:true,maxRetries:3}));
  let checks=0;
  const original=fs.lstatSync;
  // Inject one change between the path guard and the deletion-time stat.
  // Both stats and the unlink use the OS, inside this one disposable tree.
  t.mock.method(fs,'lstatSync',function(file,...args){
    if(file===entry && ++checks===3){
      fs.renameSync(entry,join(root,'retired'));
      fs.symlinkSync(target,entry,process.platform==='win32'?'junction':'dir');
    }
    return original(file,...args);
  });
  assert.equal(uninstallCrossPetArtPack({stateDir}).ok,true);
  assert.equal(checks,3);
  assert.equal(fs.existsSync(pack),false);
  assert.equal(await fs.promises.readFile(join(target,'marker'),'utf8'),'keep');
});
