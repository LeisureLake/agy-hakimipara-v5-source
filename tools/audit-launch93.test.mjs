import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createWhaleBridgeLauncher} from '../.runtime-ts/src/whale-bridge-launcher.js';
import {createNcmTogetherManager} from '../.runtime-ts/src/ncm-together.js';

function fixture(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'launch93-'));
 t.after(()=>fs.promises.rm(dir,{recursive:true,force:true,maxRetries:4}));
 return dir;
}
function child(){
 const p=Object.assign(new EventEmitter(),{pid:12345,stdin:{write(){},end(){}},stdout:new EventEmitter(),stderr:new EventEmitter(),kill(){}});
 setImmediate(()=>{
   p.stdout.emit('data','{"running":false}');
   p.emit('exit',0,null);
   p.emit('close',0);
 });
 return p;
}
test('managed bridge stages config and bootstrap only in the selected sandbox',async t=>{
 const dir=fixture(t), installDir=path.join(dir,'Webrige');
 for(const name of ['Webrige.exe','bridge/engine.py','bridge/__main__.py',process.platform==='win32'?'python/python.exe':'python/bin/python3']){
   const file=path.join(installDir,name);
   fs.mkdirSync(path.dirname(file),{recursive:true});
   fs.writeFileSync(file,'stub');
 }
 const app=createWhaleBridgeLauncher({
   stateDir:dir,includeSystemScan:false,getWhaleConfig:()=>({enabled:true,inboundToken:'fixture-only-93',managedLauncher:{installDir,autoRestart:false}}),
   getBotEndpointUrl:()=> 'http://127.0.0.1:3120/webhook/wechat',spawnImpl:child
 });
 const result=await app.start({manual:true});
 assert.equal(result.ok,true);
 assert.equal(JSON.parse(fs.readFileSync(path.join(app.managedRoot,'data/config.json'))).gateway.wechat.enabled,true);
 assert.ok(fs.statSync(path.join(app.managedRoot,'hakimi_bridge_boot.py')).size>0);
 await new Promise(resolve=>setImmediate(resolve));
});
test('desktop polling starts and stops with a synthetic directory and no external process',async t=>{
 const dir=fixture(t);
 fs.writeFileSync(path.join(dir,'NetEaseTestMusic.exe'),'stub');
 const calls=[];
 let ticks=0,scans=0;
 const timer=setInterval(()=>ticks++,5);
 t.after(()=>clearInterval(timer));
 for(const [api,key] of [[fs,'readdirSync'],[fs.promises,'readdir']]){
   const original=api[key].bind(api);
   t.mock.method(api,key,(folder,...args)=>{
     if(folder!==dir)return original(folder,...args);
     scans++;
     if(api===fs.promises)return new Promise(r=>setTimeout(r,200)).then(()=>original(folder,...args));
     Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,200);
     return original(folder,...args);
   });
 }
 const app=createNcmTogetherManager({
   stateFile:path.join(dir,'empty.json'),cacheDir:dir,
   getConfig:()=>({enabled:true,processHookEnabled:true,clientPath:dir}),
   spawnImpl:(_file,args)=>{calls.push(args.at(-1));return child()}
 });
 try{
   const start=performance.now();
   app.startProcessHook();
   for(let i=0;i<50&&!calls.length;i++)await new Promise(r=>setTimeout(r,10));
   if(process.platform==='win32'){
     console.log({elapsed:performance.now()-start,ticks,scans});
     assert.match(calls[0],/NetEaseTestMusic/);
     assert.equal(scans,1);
     assert.ok(ticks>=5);
   }
   else assert.deepEqual(calls,[]);
 }finally{app.stopProcessHook()}
});
