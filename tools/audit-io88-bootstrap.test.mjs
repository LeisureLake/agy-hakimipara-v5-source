import assert from 'node:assert/strict';
import test from 'node:test';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import fs from 'node:fs/promises';
import {createBootstrapFsAndLockManager} from '../.runtime-ts/src/bridge/bootstrap-fs-and-lock.js';

async function setup(t){
 const root=await fs.mkdtemp(join(tmpdir(),'io88-start-'));
 t.after(()=>fs.rm(root,{recursive:true,force:true,maxRetries:3}));
 let state={sessions:{},sessionPolicies:{}};
 const options={ROOT:root,CODE_ROOT:root,PLUGIN_VERSION:'test',STATE_DIR:root,
   STATE_FILE:join(root,'sessions.json'),ROLE_STATE_FILE:join(root,'role.json'),
   ACTIVITY_LOG:join(root,'activity.log'),BRIDGE_LOG:join(root,'bridge.log'),
   getRolesDir:()=>root,canonicalV2Key:key=>key,redactSensitiveText:s=>s.replaceAll('private','***'),
   getState:()=>state,setState:s=>{state=s}};
 const open=()=>createBootstrapFsAndLockManager(options);
 return {root,options,open,m:open()};
}
test('bootstrap restarts restore scoped overrides and protect unreadable session records',async t=>{
 const {root,m,open,options}=await setup(t);
 await fs.writeFile(join(root,'sample.md'),'synthetic');
 m.writeRoleState(null,'active');
 m.setSessionRoleOverride('qq:group:1','sample');
 const reboot=open();
 assert.equal(reboot.resolveSessionRole('qq:group:1'),'sample');
 assert.equal(reboot.resolveSessionRole('qq:group:2'),null);
 assert.throws(()=>reboot.setSessionRoleOverride('qq:group:1','missing'));
 reboot.setSessionRoleOverride('qq:group:1','default');
 assert.equal(open().resolveSessionRole('qq:group:1'),null);
 m.loadState();
 m.saveState();
 await fs.writeFile(options.STATE_FILE,'{');
 reboot.loadState();
 assert.equal(reboot.getStateWritable(),false);
 reboot.saveState();
 assert.equal(await fs.readFile(options.STATE_FILE,'utf8'),'{');
});
test('bootstrap asset tag, capped logs, activity redaction and lock release',async t=>{
 const {root,m}=await setup(t);
 for(const p of ['styles/test.css','views/test.js','console.html']){
  const file=join(root,'public',p);
  await fs.mkdir(join(file,'..'),{recursive:true});
  await fs.writeFile(file,'fixture');
 }
 assert.match(m.getConsoleAssetVer(),/^test-[a-f0-9]{8}$/);
 m.appendActivity('private\nline');
 assert.match(m.readActivityTail(1),/\*\*\* line$/);
 const file=join(root,'roll.log');
 const write=m.createCappedLogger(file,1);
 write('a\n');
 write('b\n');
 assert.equal(await fs.readFile(file+'.1','utf8'),'a\nb\n');
 m.acquireLock();
 assert.equal(await fs.readFile(m.LOCK_FILE,'utf8'),String(process.pid));
 m.releaseLock();
 await assert.rejects(fs.stat(m.LOCK_FILE),{code:'ENOENT'});
});
