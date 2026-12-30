import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setImmediate as tick} from 'node:timers/promises';
import {createUsageAndSystemRoutes} from '../.runtime-ts/src/routes/usage-and-system.js';

test('async update acknowledges immediately but hands off only a published backup', {timeout:10000},async t=>{
  const ROOT=await fs.promises.mkdtemp(join(tmpdir(),'update107-'));
  t.after(()=>fs.promises.rm(ROOT,{recursive:true,force:true,maxRetries:5}));
  await fs.promises.writeFile(join(ROOT,'config.json'),'{}');
  const copying=Promise.withResolvers(), resume=Promise.withResolvers();
  const applying=Promise.withResolvers(), finish=Promise.withResolvers();
  const copy=fs.promises.copyFile;
  t.mock.method(fs.promises,'copyFile',async(src,...args)=>{
    if(src===join(ROOT,'config.json')){ copying.resolve(); await resume.promise; }
    return copy(src,...args);
  });
  let started=false,settled=false;
  const routes=createUsageAndSystemRoutes({
    ROOT,CODE_ROOT:ROOT,getCfg:()=>({}),getInstalledPluginDir:()=>ROOT,
    log(){},appendActivity(){},readConfigObject:()=>({}),atomicWriteJson(){},
    async performOnlineUpdate(){
      started=true;
      applying.resolve();
      await finish.promise;
      return {ok:true,current:{version:'fixture',shortSha:'fixture'}};
    }
  });
  const replies=[];
  const call=()=>routes({method:'POST',headers:{}},{},new URL('http://localhost/api/system/update-apply'),{
    readBody:async()=>({async:true,restart:false,channel:'beta'}),
    sendJson:(body,status=200)=>replies.push({body,status})
  });
  const request=call().then(()=>{settled=true});
  try {
    await copying.promise;
    assert.equal(replies[0].body.accepted,true);
    await call();
    assert.equal(replies[1].status,409);
    assert.equal(started,false);
    assert.equal(settled,false,'route returned during the backup');
    resume.resolve();
    await request;
    const root=join(ROOT,'state','update-backups');
    const entries=await fs.promises.readdir(root);
    assert.equal(entries.length,1);
    assert.match(entries[0],/^backup-/);
    assert.equal(await fs.promises.readFile(join(root,entries[0],'config.json'),'utf8'),'{}');
    await applying.promise;
    assert.equal(globalThis.__qqCatUpdateBusy,true);
    await call();
    assert.equal(replies[2].status,409);
    finish.resolve();
    await tick();
    assert.equal(globalThis.__qqCatUpdateBusy,false);
    assert.equal(replies.length,3);
  } finally {
    resume.resolve();
    finish.resolve();
    await request;
    await tick();
  }
});
