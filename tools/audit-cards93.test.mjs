import assert from 'node:assert/strict';
import {test} from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {setTimeout as delay} from 'node:timers/promises';
import {createConsoleOpsHubRoutes} from '../.runtime-ts/src/routes/console-ops-hub.js';
import {createConfigSnapshotManager,MIGRATION_BUNDLE_FORMAT} from '../.runtime-ts/src/config-snapshots.js';
import {createRoleAndPresetFileManager} from '../.runtime-ts/src/bridge/role-preset-files.js';
import {recoverMigration} from '../.runtime-ts/src/v5/migration-files.js';

const cards=(value,count=16)=>Object.fromEntries(Array.from({length:count},(_,i)=>['card'+i+'.md',value]));
function fixture(t) {
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'cards93-'));
  const dir=path.join(root,'roles');
  t.after(()=>fs.promises.rm(root,{recursive:true,force:true,maxRetries:5}));
  const editor=createRoleAndPresetFileManager({rootDir:root,codeRoot:root,stateDir:root,sanitizeRoleName:String});
  let refresh=0;
  const op=createConsoleOpsHubRoutes({ROOT:root,configSnapshots:createConfigSnapshotManager({dataDir:root}),
    invalidateRolePresetCache(){refresh++;editor.invalidateRolePresetCache();}});
  async function send(roles,req={}) {
    let reply;
    await op(Object.assign(req,{method:'POST',headers:{}}),{},new URL('http://localhost/api/ops/migration/import'),{
      readBody:async()=>({bundle:{format:MIGRATION_BUNDLE_FORMAT,roles},applyConfig:false,applySlang:false}),
      sendJson(body,status=200){reply={status,...body};},
    });
    return reply;
  }
  const contents=()=>Object.fromEntries(fs.readdirSync(dir).map(f=>[f,fs.readFileSync(path.join(dir,f),'utf8')]));
  return {root,dir,editor,send,contents,refresh:()=>refresh};
}

function atFlush(t,fn) {
  const open=fs.promises.open;
  return t.mock.method(fs.promises,'open',async (file,...args)=>{
    const handle=await open(file,...args);
    if (path.basename(file)==='plan.json') {
      const sync=handle.sync.bind(handle);
      handle.sync=async()=>{await fn();await sync();};
    }
    return handle;
  });
}

test('64-card complete tree uses bounded publication, preserves aliases and invalidates the hot cache',async t=>{
  const h=fixture(t);
  const rename=t.mock.method(fs,'renameSync');
  const initial=await h.send(cards('prior',64));
  assert.equal(initial.appliedRoles,64);
  assert.equal(h.editor.readRoleContent('card0'),'prior');
  const complete=await h.send(cards('after',64));
  assert.equal(complete.appliedRoles,64);
  assert.equal(h.editor.readRoleContent('card0'),'after');
  assert.deepEqual(h.contents(),cards('after',64));
  assert.equal(h.refresh(),2);
  assert.ok(rename.mock.calls.filter(c=>String(c.arguments[0]).includes('.hakimi-import-')).length<=7);
  const duplicate=await h.send({...cards('x'),'CARD0.md':'y'});
  assert.equal(duplicate.status,400);
  assert.deepEqual(h.contents(),cards('after',64));
  const extra=path.join(h.dir,'keep.txt');
  fs.writeFileSync(extra,'preserved');
  assert.equal((await h.send(cards('subset'))).ok,true);
  assert.deepEqual(h.contents(),{...cards('after',64),...cards('subset'),'keep.txt':'preserved'});
});

test('pre-publish cancellation and edits to a card or directory do not leak partial writes',async t=>{
  const h=fixture(t);
  await h.send(cards('prior'));
  const req={};
  const cancel=atFlush(t,()=>{req.aborted=true});
  assert.match((await h.send(cards('dropped'),req)).error,/取消/);
  cancel.mock.restore();
  assert.deepEqual(h.contents(),cards('prior'));
  for(const target of ['card4.md','other.md']) {
    const edit=atFlush(t,()=>fs.writeFileSync(path.join(h.dir,target),'external'));
    assert.equal((await h.send(cards('after'))).status,400);
    edit.mock.restore();
    assert.equal(fs.readFileSync(path.join(h.dir,target),'utf8'),'external');
    assert.equal(fs.readFileSync(path.join(h.dir,'card5.md'),'utf8'),'prior');
  }
  assert.equal(h.refresh(),1);
});

test('same card concurrent imports serialize behind the migration lock and preserve replacements',async t=>{
  const h=fixture(t);
  await h.send(cards('prior'));
  let second;
  atFlush(t,async()=>{
    if(second)return;
    second=h.send(cards('second'));
    await delay(25);
    assert.deepEqual(h.contents(),cards('prior'));
  });
  assert.equal((await h.send(cards('first'))).appliedRoles,16);
  assert.equal((await second).appliedRoles,16);
  assert.deepEqual(h.contents(),cards('second'));
});

for(const code of ['EROFS','ENOSPC','EBUSY']) test(code+' aborts cleanly without publishing stale cards, retry succeeds',async t=>{
  const h=fixture(t);
  await h.send(cards('prior'));
  const fail=()=>{throw Object.assign(new Error(code),{code});};
  const rename=fs.renameSync;
  const spy=code==='ENOSPC'?atFlush(t,fail):t.mock.method(fs,'renameSync',(from,to)=>{
    if(path.basename(from)===(code==='EROFS'?'roles':'roles.next'))fail();
    return rename(from,to);
  });
  assert.equal((await h.send(cards('dropped'))).status,400);
  spy.mock.restore();
  assert.deepEqual(h.contents(),cards('prior'));
  assert.equal(h.refresh(),1);
  assert.equal((await h.send(cards('retry'))).appliedRoles,16);
});

test('restart recovers durable backups before and after directory publication',async t=>{
  for(const before of [true,false]) {
    const h=fixture(t);
    await h.send(cards('prior'));
    const rename=fs.renameSync;
    const journal=path.join(h.root,'.hakimi-import-pending');
    let interrupted=false;
    const spy=t.mock.method(fs,'renameSync',(from,to)=>{
      if ((before ? path.basename(from)==='roles.next' : from===journal)||interrupted) {
        interrupted=true;
        throw Error('interrupt');
      }
      return rename(from,to);
    });
    assert.equal((await h.send(cards('after'))).status,400);
    spy.mock.restore();
    const file=path.join(journal,'plan.json');
    const plan=JSON.parse(fs.readFileSync(file,'utf8'));
    assert.equal(fs.readFileSync(path.join(journal,'0.old'),'utf8'),'prior');
    plan.pid=2147483646;
    fs.writeFileSync(file,JSON.stringify(plan));
    recoverMigration(h.root);
    assert.deepEqual(h.contents(),cards('prior'));
    assert.equal(fs.existsSync(journal),false);
  }
});
