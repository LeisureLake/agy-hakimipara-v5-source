import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {stripSensitiveEnv} from '../.runtime-ts/src/plugin-host.js';
import {createAgyDailySchedule} from '../.runtime-ts/src/agy-daily-schedule.js';

function root(t){
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'host88-'));
 t.after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
 return tmp;
}
test('#344 isolated env keeps launcher PATH and protects host profile',t=>{
 const home=root(t);
 const env=stripSensitiveEnv({PATH:'bin',APPDATA:'not-allowed',LOCALAPPDATA:'not-allowed',USERPROFILE:'not-allowed',
   PYTHONPATH:'not-allowed',SESSION_KEY:'not-allowed'},{sandboxHomeDir:home});
 assert.equal(env.USERPROFILE,home);
 assert.equal(env.PATH,'bin');
 assert.ok(!Object.values(env).includes('not-allowed'));
});
test('#335 generation explicitly requests brief fields, without changing the reference name',async t=>{
 const name='蓝色画室旧窗台旁的米白色花瓶';
 let prompt='';
 const slots=Array.from({length:6},(_,i)=>({start:String(i*4).padStart(2,'0')+':00',end:i===5?'23:59':String(i*4+4).padStart(2,'0')+':00',props:name,activity:'画画',mood:'平静'}));
 const scheduler=createAgyDailySchedule({rootDir:root(t),getStudioItems:()=>[{category:'prop',name,id:'ref'}],
  chatJsonFn:async ({systemPrompt,userPrompt})=>{prompt=systemPrompt+userPrompt;return {slots};}});
 scheduler.updateConfig({linkImageStudio:true});
 const day=await scheduler.generateDay({force:true});
 assert.match(prompt,/activity.{0,12}字/);
 assert.match(prompt,/outfitNote.{0,14}字/);
 assert.match(prompt,/严格 JSON/);
 assert.ok(prompt.includes(name));
 assert.equal(day.slots.at(0).start,'00:00');
 assert.equal(day.slots.at(-1).end,'23:59');
 assert.ok(day.slots.some(s=>s.props===name));
});
