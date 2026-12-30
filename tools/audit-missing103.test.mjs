import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {getFallbackReasons} from '../.runtime-ts/src/runtime-error-telemetry.js';
import {createWakeAndRoleHelpers} from '../.runtime-ts/src/bridge/social-v2-wake-and-role-helpers.js';

function fixture(t,initial){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'role-cache103-'));
  const file=path.join(dir,'role-inject.json');
  const flush=globalThis.__qqCatFlushRoleInjectStore;
  let writes=0;
  t.after(()=>{
    globalThis.__qqCatFlushRoleInjectStore=flush;
    fs.rmSync(dir,{recursive:true,force:true,maxRetries:3});
  });
  if(initial!==undefined)fs.writeFileSync(file,initial);
  const open=()=>createWakeAndRoleHelpers({ROLE_INJECT_FILE:file,ROLES_DIR:dir,sanitizeRoleName:s=>s,atomicWriteJson(target,value){
    assert.equal(target,file);
    writes++;
    fs.writeFileSync(target,JSON.stringify(value));
  }});
  return {file,open,writes:()=>writes};
}

test('role injection cache: absent is writable and next load retains unknown fields',t=>{
  const {file,open,writes}=fixture(t);
  const first=open();
  fs.writeFileSync(path.join(path.dirname(file),'actor.md'),'synthetic');
  assert.match(first.roleCardSignature('actor'),/^actor:[0-9]+:9$/);
  assert.deepEqual(first.roleInjectStore(),{});
  assert.equal(fs.existsSync(file),false);
  first.roleInjectStore().alpha={sig:'x',n:1,extra:'retained'};
  first.saveRoleInjectStore({immediate:true});
  const next=open();
  next.roleInjectStore().beta={sig:'y',n:2};
  next.saveRoleInjectStore();
  globalThis.__qqCatFlushRoleInjectStore();
  assert.equal(writes(),2);
  assert.deepEqual(JSON.parse(fs.readFileSync(file,'utf8')),{alpha:{sig:'x',n:1,extra:'retained'},beta:{sig:'y',n:2}});
});
for(const initial of ['{','"value"','null','[]','true']){
  test('role injection cache: invalid document stays protected '+initial,t=>{
    const {file,open,writes}=fixture(t,initial);
    const session=open();
    session.roleInjectStore().alpha={sig:'x',n:1};
    session.saveRoleInjectStore();
    globalThis.__qqCatFlushRoleInjectStore();
    session.saveRoleInjectStore({immediate:true});
    assert.equal(session.roleInjectStore().alpha.n,1);
    assert.equal(writes(),0);
    assert.equal(fs.readFileSync(file,'utf8'),initial);
  });
}
test('role injection cache: failed read cannot overwrite saved data and reopening retries',t=>{
  const initial='{"saved":{"sig":"old","n":7}}';
  const {file,open,writes}=fixture(t,initial);
  const original=fs.readFileSync;
  const read=t.mock.method(fs,'readFileSync',function(target,...args){
    if(target===file)throw Object.assign(new Error('denied'),{code:'EACCES'});
    return original.call(this,target,...args);
  });
  const session=open();
  assert.deepEqual(session.roleInjectStore(),{});
  read.mock.restore();
  assert.equal(getFallbackReasons()['bridge.role-inject:lookup:protected'].category,'EACCES');
  session.roleInjectStore().alpha={sig:'x',n:1};
  session.saveRoleInjectStore({immediate:true});
  assert.equal(writes(),0);
  assert.equal(fs.readFileSync(file,'utf8'),initial);
  assert.equal(open().roleInjectStore().saved.n,7);
});
