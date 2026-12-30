import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createBuiltinHakimiHeart} from '../.runtime-ts/src/memory/hakimi-heart-core.js';
import {fresh} from '../.runtime-ts/src/memory/hakimi-heart-engine.js';
import {createAgySessionResolvers} from '../.runtime-ts/src/bridge/lifecycle-and-whale-wiring.js';
import {createWakeAndRoleHelpers} from '../.runtime-ts/src/bridge/social-v2-wake-and-role-helpers.js';
import {getLiveHistory} from '../.runtime-ts/src/v5/agy-client-models.js';
function dir(t){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'heart86-'));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 return root;
}
function legacy(root,kind){
 const f=path.join(root,kind,'hakimi-heart','.hakimi-cache','heart-v1.json');
 fs.mkdirSync(path.dirname(f),{recursive:true});
 fs.writeFileSync(f,JSON.stringify({old:{...fresh(Date.now()),hybrid:true,extra:42}}));
}
for(const bad of ['{','null','{"sessions":[]}', '{"sessions":{"bad":null}}','EACCES']){
 test('preserve archive '+bad,async t=>{
 const stateDir=dir(t), file=path.join(stateDir,'hakimi-heart.json');
 legacy(stateDir,'mods');
 fs.writeFileSync(file,bad);
 const read=fs.readFileSync;
 if(bad==='EACCES') t.mock.method(fs,'readFileSync',(f,...args)=>{
   if(f===file)throw Object.assign(Error('blocked'),{code:'EACCES'});
   return read(f,...args);
 });
 for(let i=0;i<2;i++){
 const h=createBuiltinHakimiHeart({stateDir});
 h.updateConfig({enabled:true});
 h.observeMessage({sessionKey:'qq:private:10',text:'hello',isOwnerSession:true});
 await h.flush();
 assert.equal(read(file,'utf8'),bad);
 }
 });
}
test('extensions only, migration once, preserve unknown state and prevent stale writes',t=>{
 const stateDir=dir(t), file=path.join(stateDir,'hakimi-heart.json');
 legacy(stateDir,'extensions');
 const h=createBuiltinHakimiHeart({stateDir});
 assert.deepEqual(h.getUiSnapshot().keys,['old']);
 const data=JSON.parse(fs.readFileSync(file));
 assert.equal(data.sessions.old.hybrid,false);
 assert.equal(data.sessions.old.extra,42);
 data.newField=100;data.config.future=true;
 fs.writeFileSync(file,JSON.stringify(data));
 h.updateConfig({enabled:false});
 assert.deepEqual(JSON.parse(fs.readFileSync(file)),data);
 const restart=createBuiltinHakimiHeart({stateDir});
 restart.updateConfig({enabled:false});
 assert.equal(JSON.parse(fs.readFileSync(file)).config.future,true);
 assert.equal(JSON.parse(fs.readFileSync(file)).newField,100);
});
test('external keys retain identity without inheriting session access',()=>{
 for(const sid of ['ext:bot~telegram:1:dm:2','ext:bot~discord:1:group:2','ext:unknown:1']){
 const r=createAgySessionResolvers({learnerSessions:new Set([sid,'other']),findSocialV2StateReadOnly:()=>({agentToken:'wrong'})});
 assert.equal(r.resolveKey(sid),sid);
 assert.equal(r.resolveSessionToken(sid),'');
 assert.equal(r.resolveMcpProfile(sid),'');
 assert.equal(r.resolveKey('other'),'slang:learner');
 }
});
test('live history maps only confirmed legacy keys before limiting',()=>{
 const client={_maxLiveHistory:100,_liveHistory:['group:101','wechat:group:101','qq:group:101'].map(key=>({key}))};
 const key='qq:group:101';
 assert.equal(getLiveHistory.call(client,{key}).length,1);
 const resolveKey=k=>k==='group:101'?key:k;
 assert.deepEqual(getLiveHistory.call(client,{key,resolveKey}).map(x=>x.key),[key,key]);
 assert.equal(client._liveHistory[0].key,'group:101');
 client._liveHistory.push({type:'model_changed',key:'wechat:group:101'});
 assert.equal(getLiveHistory.call(client,{key,resolveKey}).length,2);
});
test('final user macro distinguishes owner and ordinary friend',t=>{
 const root=dir(t);
 fs.writeFileSync(path.join(root,'guide.md'),'你好 {{user}}');
 const cfg={ownerQQ:'12345'};
 const h=createWakeAndRoleHelpers({ROLES_DIR:root,sanitizeRoleName:x=>x,getCfg:()=>cfg,getRoleInjectMaxChars:()=>5000,getSocialV2:()=>({conversations:new Map()}),canonicalV2Key:k=>k,parsePlatformKey:()=>null,selectRoleText:(s,m,v)=>s.replace("{{user}}",v.userName)});
 const hint=k=>h.roleHintForMode('v1','guide',k);
 assert.match(hint('qq:private:12345'),/主人/);
 for(const k of ['qq:private:23456','wechat:private:12345',null])assert.match(hint(k),/你好 你/);
});
