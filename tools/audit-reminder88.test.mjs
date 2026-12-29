import {test} from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import fs from 'node:fs';
import {tmpdir} from 'node:os';
import {createReminderStore} from '../.runtime-ts/src/reminders.js';
import {createReminderRoutes} from '../.runtime-ts/src/routes/reminders.js';

function setup(t) {
 const dir=fs.mkdtempSync(join(tmpdir(),'reminder-test-'));
 t.after(()=>fs.rmSync(dir,{force:true,recursive:true,maxRetries:3}));
 const filePath=join(dir,'items.json');
 const store=createReminderStore({filePath,log:()=>{}});
 const form={key:'private:777777',time:'10:00',message:'sample'};
 assert.ok(store.add(form).ok);
 const state={allowed:true,count:0,block:true};
 const move=fs.renameSync;
 t.mock.method(fs,'renameSync',(src,dst)=>{
  if(dst===filePath && state.block){
   state.count++;
   throw Object.assign(new Error('occupied'),{code:'EBUSY'});
  }
  return move(src,dst);
 });
 const route=createReminderRoutes({reminderStore:store,agentTokenOk:()=>state.allowed,v2SessionAllowed:()=>true});
 async function call(time,agent=false,method='POST'){
  const headers=agent?{'x-agent-token':'fixture'}:{};
  const path=agent?'/api/socialV2/reminders':'/api/reminders';
  const url=new URL('http://localhost'+path+(method==='POST'?'/add':'')+'?key='+form.key);
  const replies=[];
  assert.equal(await route({method,headers},{},url,{readBody:async()=>({...form,time}),sendJson:(body,status=200)=>replies.push({body,status})}),true);
  assert.equal(replies.length,1);
  return replies[0];
 }
 return {state,call,filePath,dir};
}
test('four occupied reminder writes yield before retrying, leaving the prior file intact',async t=>{
 const {state,call,filePath,dir}=setup(t);
 const before=fs.readFileSync(filePath);
 const start=performance.now();
 const timer=new Promise(resolve=>setTimeout(()=>resolve({elapsed:performance.now()-start,count:state.count}),5));
 const all=Promise.all(['11:00','12:00','13:00','14:00'].map(time=>call(time)));
 const tick=await timer;
 t.diagnostic(JSON.stringify(tick));
 assert.equal(tick.count,4);
 for(const r of await all)assert.equal(r.status,500);
 assert.equal(state.count,12);
 assert.deepEqual(fs.readFileSync(filePath),before);
 assert.deepEqual(fs.readdirSync(dir),['items.json']);
});
test('retry rechecks access and merges the latest saved state',async t=>{
 const {state,call}=setup(t);
 const pending=call('11:00');
 const revoked=call('12:00',true);
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(state.count,2);
 state.allowed=false;
 state.block=false;
 assert.equal((await call('13:00')).status,200);
 assert.equal((await revoked).status,403);
 assert.equal((await pending).status,200);
 state.allowed=true;
 for(const agent of [false,true]){
  const rows=(await call('',agent,'GET')).body.reminders;
  assert.deepEqual(rows.map(row=>row.time).sort(),['10:00','11:00','13:00']);
 }
});
