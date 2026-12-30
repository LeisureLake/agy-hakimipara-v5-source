import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {setTimeout as pause} from 'node:timers/promises';
import {watchController} from './timeout103.mjs';
import {createSyntheticModel} from './soak93.mjs';

test('controller observes timeout route and model rejection without collecting payloads',async t=>{
 const records=[];
 t.after(watchController(event=>records.push(event)));
 const model=await createSyntheticModel();
 t.after(()=>model.close());
 const base=model.config.externalApi.openaiBaseUrl;
 const response=await fetch(base+'/chat/completions?privateQuery',{method:'POST',body:'privateMessage'});
 assert.equal(response.status,400);
 await response.text();
 assert.equal(model.counts().unexpected,1);
 assert.ok(records.some(x=>x.kind==='model'&&x.route==='chat'&&x.method==='POST'));
 const server=createServer((req,res)=>{
  if(req.url==='/api/system/lite-runtime')return;
  res.writeHead(200);res.write('privateBody');
 });
 t.after(()=>{server.closeAllConnections();server.close()});
 server.listen(0,'127.0.0.1');
 await once(server,'listening');
 const res=await fetch('http://127.0.0.1:'+server.address().port+'/api/ops/migration/import?privateQuery',
  {method:'POST',headers:{'x-console-token':'privateToken'},signal:AbortSignal.timeout(1000)});
 await assert.rejects(res.text(),{name:'TimeoutError'});
 for(let i=0;i<50&&!records.some(x=>x.route==='import-roles');i++)await pause(10);
 assert.ok(records.some(x=>x.kind==='console'&&x.route==='import-roles'&&x.phase==='body'&&x.result!=='complete'));
 const status='http://127.0.0.1:'+server.address().port+'/api/system/lite-runtime';
 await assert.rejects(fetch(status,{signal:AbortSignal.timeout(150)}),{name:'TimeoutError'});
 for(let i=0;i<50&&!records.some(x=>x.route==='lite-status');i++)await pause(10);
 assert.ok(records.some(x=>x.route==='lite-status'&&x.phase==='headers'&&x.result!=='complete'));
 assert.doesNotMatch(JSON.stringify(records),/private|127\.0\.0\.1|\/api\//);
});
