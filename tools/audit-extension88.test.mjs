import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createExtensionManager} from '../.runtime-ts/src/extensions-loader.js';

function profile(t) {
 const stateDir=fs.mkdtempSync(join(tmpdir(),'ext88-'));
 const extensionsDir=join(stateDir,'extensions');
 t.after(()=>fs.rmSync(stateDir,{recursive:true,force:true,maxRetries:4}));
 fs.mkdirSync(extensionsDir);
 const calls=[];
 fs.writeFileSync(join(extensionsDir,'demo.mjs'),"export default {id:'demo',name:'Demo',version:'1.0.0',settings:[{key:'note',type:'text',default:''}],onConfigChange({log}){log('fixture-changed')}};");
 const open=()=>createExtensionManager({stateDir,extensionsDir,sandbox:false,log:line=>calls.push(line)});
 return {stateDir,open,calls};
}
test('interrupted settings and enablement never claim success or notify hooks, rollback survives restart',async t=>{
 const {stateDir,open,calls}=profile(t);
 const manager=open();
 try{
  await manager.init();
  assert.equal((await manager.updateConfig('demo',{note:'first'})).ok,true);
  assert.ok(calls.some(line=>line.includes('fixture-changed')));
  calls.length=0;
  const stub=t.mock.method(fs,'renameSync',()=>{throw Object.assign(Error('busy'),{code:'EBUSY'})});
  const reply=await manager.updateConfig('demo',{note:'second'});
  assert.equal(reply.ok,false);
  assert.equal(reply.status,500);
  assert.equal(manager.getConfig('demo').note,'first');
  assert.equal(manager.setEnabled('demo',false).ok,false);
  assert.ok(!calls.some(line=>line.includes('fixture-changed')));
  assert.equal(manager.purgeState('demo'),false);
  stub.mock.restore();
  assert.ok(!fs.readdirSync(stateDir).some(f=>f.endsWith('.tmp')));
 }finally{await manager.close()}
 const reopened=open();
 try{
  await reopened.init();
  assert.equal(reopened.getConfig('demo').note,'first');
  assert.equal(reopened.setEnabled('demo',false).ok,true);
 }finally{await reopened.close()}
});
test('malformed and unreadable plugin stores stay protected from replacement',async t=>{
 for(const bad of ['{','{"configs":[]}','{"configs":{"demo":false}}',null]){
  const {stateDir,open}=profile(t);
  const file=join(stateDir,'extensions-config.json');
  const flags=join(stateDir,'extensions-state.json');
  fs.writeFileSync(flags,'{');
  if(bad===null)fs.mkdirSync(file);else fs.writeFileSync(file,bad);
  const manager=open();
  try {
   await manager.init();
   assert.equal((await manager.updateConfig('demo',{note:'ignored'})).ok,false);
   assert.equal(manager.setEnabled('demo',false).ok,false);
   assert.equal(fs.readFileSync(flags,'utf8'),'{');
   if(bad===null)assert.ok(fs.statSync(file).isDirectory());
   else assert.equal(fs.readFileSync(file,'utf8'),bad);
  }finally{await manager.close()}
 }
});
