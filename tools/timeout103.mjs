// Optional preload for a new isolated soak controller. Never subscribe in the measured bridge.
import {subscribe,unsubscribe} from 'node:diagnostics_channel';
import {createWriteStream,existsSync} from 'node:fs';
import {basename} from 'node:path';

const routes=new Map([
 ['/api/ops/migration/import','import-roles'],['/api/system/lite-runtime','lite-status'],
 ['/api/agy-schedule/config','schedule'],['/api/live/status','live-status'],
 ['/api/live/inject','inject'],['/api/live/abort','abort'],
 ['/v1/chat/completions','chat'],['/v1/models','models'],['/','root']
]);
function labels(method,path){
 return {method:['GET','POST','HEAD'].includes(method)?method:'other',
  route:routes.get(path.split('?',1)[0])??'other'};
}

export function watchController(write){
 const pending=new WeakMap();
 let ready=false;
 function begin({request}){
  if(!/^http:\/\/127\.0\.0\.1:\d+$/.test(request.origin)||!request.path?.startsWith('/api/'))return;
  pending.set(request,{start:performance.now(),...labels(request.method,request.path)});
 }
 function headers({request,response}){
  const item=pending.get(request);
  if(item)item.status=response.statusCode;
 }
 function end({request,error}){
  const item=pending.get(request);
  if(!item)return;
  pending.delete(request);
  const {start,...fields}=item;
  const ms=Math.round(performance.now()-start);
  if(!error&&item.route==='lite-status'&&item.status===200)ready=true;
  if(!error&&ms<1000&&item.status<400)return;
  const result=!error?'complete':['AbortError','TimeoutError'].includes(error.name)?error.name:'error';
  write({kind:'console',ready,...fields,phase:item.status?'body':'headers',ms,result});
 }
 function rejected({request,response}){
  if(response.statusCode===400)write({kind:'model',...labels(request.method,request.url),status:400});
 }
 const hooks=[
  ['undici:request:create',begin],['undici:request:headers',headers],
  ['undici:request:trailers',end],['undici:request:error',end],['http.server.response.finish',rejected]
 ];
 for(const [topic,fn] of hooks)subscribe(topic,fn);
 return ()=>{for(const [topic,fn] of hooks)unsubscribe(topic,fn)};
}

if(basename(process.argv[1]??'')==='bench-lite86.mjs'&&process.env.HAKIMI_SOAK89_SECONDS&&existsSync('.isolated91')){
 const log=createWriteStream('timeout103-'+process.pid+'-'+Date.now()+'.jsonl',{flags:'wx',mode:0o600});
 const detach=watchController(event=>log.write(JSON.stringify({at:new Date(),...event})+'\n'));
 log.on('error',()=>{
  detach();
  process.stderr.write('timeout103: diagnostic file unavailable, do not treat this run as evidence\n');
 });
 process.once('beforeExit',()=>{detach();log.end()});
}
