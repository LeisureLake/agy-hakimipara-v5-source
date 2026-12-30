// Isolated bridge stress fixture. One simulated session, bounded card set and fresh values each window.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';

// The synthetic child reports fixed phase names only. Never use its request/reply
// IPC channel for unsolicited events: token and measurement calls share it.
export async function traceImportPhases(){
 const {default:disk}=await import('node:fs');
 const {subscribe}=await import('node:diagnostics_channel');
 const mark=phase=>process.stderr.write('\n[phase107] '+phase+'\n');
 const endpoint='/api/ops/migration/import';
 subscribe('http.server.request.start',({request})=>{
   if(request.url===endpoint)mark('request');
 });
 subscribe('http.server.response.finish',({request})=>{
   if(request.url===endpoint)mark('complete');
 });
 const create=fs.mkdtemp;
 fs.mkdtemp=function(prefix,...args){
   if(typeof prefix==='string'&&prefix.endsWith('.hakimi-import-stage-'))mark('staging');
   return create.call(this,prefix,...args);
 };
 const rename=disk.renameSync;
 disk.renameSync=function(from,to){
   const publish=typeof to==='string'&&to.endsWith('.hakimi-import-pending');
   const retire=typeof from==='string'&&from.endsWith('.hakimi-import-pending');
   if(publish)mark('publish');
   if(retire)mark('retire');
   const result=rename.call(this,from,to);
   if(publish)mark('switch');
   if(retire)mark('cleanup');
   return result;
 };
 process.prependListener('message',key=>{if(key==='stop')mark('stop')});
}

const cardCount=seq=>seq%5===1?64:16;
const cid='soak93-fallback';
const expected=seq=>4096+seq;

// The controller stages the fixture before the QQ connection opens. These writes do not
// count as work on the bridge event loop. The first profile has no transcript.
export async function stageWindow(dir,seq){
 const logs=path.join(dir,'.gemini','users','synthetic','.gemini','antigravity','brain',cid,'.system_generated','logs');
 await fs.mkdir(logs,{recursive:true});
 const record={type:'PLANNER_RESPONSE',input_tokens:4096,cache_read_tokens:seq};
 await fs.writeFile(path.join(logs,'transcript.jsonl'),'x'.repeat(32768)+'\n'+JSON.stringify(record)+'\n');
}

// Invoked by the isolated meter on the same main thread as QQ and the HTTP console.
export async function readFallback(dir){
 const {preparePromptTokens,getSessionContextStats}=await import('../.runtime-ts/src/v5/agy-client-sessions.js');
 const sessionId='synthetic-stats';
 const session={sessionId,conversationId:cid,lastPromptTokens:0,turnSeq:0};
 const host={_homeDir:dir,_hasCustomSpawn:false,_sessions:new Map([[sessionId,session]])};
 const start=performance.now();
 await preparePromptTokens(host,sessionId);
 assert.ok(session.lastPromptTokens>0,'missing transcript token fallback');
 const stats=getSessionContextStats.call(host,sessionId);
 assert.equal(stats.lastPromptTokens,session.lastPromptTokens);
 return {promptTokens:stats.lastPromptTokens,tokenMs:performance.now()-start};
}

export async function mixedWindow(dir,seq,request,lookup){
 const cardNames=Array.from({length:cardCount(seq)},(_,i)=>'soak93-'+i+'.md');
 const roles=Object.fromEntries(cardNames.map(name=>[name,(name+'-'+seq).padEnd(4096,'x')]));
 const bundle={format:'agy-hakimipara-migration-v1',config:{},roles};
 const start=performance.now();
 const [tokens,roleMs,consoleMs]=await Promise.all([
  lookup(),
  request('/api/ops/migration/import',{bundle,applyConfig:false,applyRoles:true,applySlang:false}).then(data=>{
   assert.equal(data.appliedRoles,cardNames.length);
   assert.equal(data.appliedConfig,false);
   assert.equal(data.appliedSlang,false);
   return performance.now()-start;
  }),
  request().then(status=>{
   assert.equal(status.active,false);
   return performance.now()-start;
  })
 ]);
 assert.equal(tokens.promptTokens,expected(seq),'stale or missing fallback');
 for(const name of cardNames){
  const actual=await fs.readFile(path.join(dir,'roles',name),'utf8');
  assert.ok(actual===roles[name],'published role does not match this window');
 }
 return {promptTokens:tokens.promptTokens,tokenMs:tokens.tokenMs,roleCards:cardNames.length,roleMs,consoleMs};
}

export function summarizeWork(rows){
 assert.ok(rows.length,'no mixed-load windows');
 for(const row of rows){
  assert.equal(row.roleCards,cardCount(row.seq));
  assert.equal(row.promptTokens,expected(row.seq));
  for(const ms of [row.tokenMs,row.roleMs,row.consoleMs])assert.ok(Number.isFinite(ms)&&ms>=0);
 }
 const peak=key=>Math.max(...rows.map(row=>row[key]));
 return {tokenFallbacks:rows.length,roleCards:rows.reduce((n,r)=>n+r.roleCards,0),
  tokenPeakMs:peak('tokenMs'),rolePeakMs:peak('roleMs'),consolePeakMs:peak('consoleMs')};
}

import {DatabaseSync} from 'node:sqlite';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {setTimeout as pause} from 'node:timers/promises';

async function until(check,label,timeout=12000){
 const start=performance.now();
 while(!(await check())){
  assert.ok(performance.now()-start<timeout,label);
  await pause(25);
 }
}

export async function createSyntheticModel(){
 let turn,streams=0,unexpected=0;
 const server=createServer(async(req,res)=>{
  let raw='';
  for await(const chunk of req) raw+=chunk;
  if(req.url==='/v1/models')return res.end(JSON.stringify({data:[{id:'synthetic-model'}]}));
  const next=turn;
  if(!next || !JSON.parse(raw).stream || !raw.includes(next.marker)){
   unexpected++;
   res.writeHead(400);return res.end();
  }
  turn=null;
  streams++;
  next.received=true;
  res.on('close',()=>{if(!res.writableEnded)next.cancelled=true});
  next.reply=()=>{
   res.writeHead(200,{'Content-Type':'text/event-stream'});
   const usage={prompt_tokens:64,completion_tokens:12,total_tokens:76};
   const item={role:'assistant',content:'<cat-reply>'+next.answer+'</cat-reply>'};
   for(const delta of [item,{}])res.write('data: '+JSON.stringify({
    choices:[{delta,finish_reason:delta.content?null:'stop'}],...(!delta.content?{usage}:{})
   })+'\n\n');
   res.end('data: [DONE]\n\n');
  };
 });
 server.listen(0,'127.0.0.1');await once(server,'listening');
 return {
  config:{backendMode:'openai-compat',externalApi:{openaiApiKey:'fixture-only',
   openaiBaseUrl:'http://127.0.0.1:'+server.address().port+'/v1',openaiModel:'synthetic-model'}},
  expect(marker,answer){assert.ok(!turn);return turn={marker,answer};},
  counts(){return {streams,unexpected}},
  close(){server.closeAllConnections();server.close()}
 };
}

async function liveCounts(request){
 const {status}=await request('/api/live/status?limit=1');
 const sessions=status.sessions.length;
 const running=status.sessions.filter(row=>row.running).length;
 const queued=status.sessions.reduce((n,row)=>n+row.queued,0);
 assert.equal(status.activeTurns,running);
 return {sessions,running,queued};
}

async function queueAndCancel({request,model,send,seq,key}){
 const marker='sampleStop'+seq+'X';
 const held=model.expect(marker,'mustCancel');
 send(marker,501);
 await until(()=>held.received,'no initial model request');
 await request('/api/live/inject',{key,text:'sampleQueued'+seq+'X'});
 const counts=await liveCounts(request);
 assert.equal(counts.running,1);
 assert.equal(counts.queued,1);
 const {stopped}=await request('/api/live/abort',{key});
 assert.equal(stopped,true);
 await until(()=>held.cancelled,'mock request did not close');
 await until(async()=>!(await liveCounts(request)).running,'session did not stop');
 const after=await liveCounts(request);
 assert.equal(after.queued,0);
 return counts;
}

async function lockWindow({state,seq,model,send,replies,key}){
 const memoryFile=path.join(state,'memory-v2.sqlite');
 const memory=new DatabaseSync(memoryFile);
 let bills;
 try{
  bills=new DatabaseSync(path.join(state,'runtime.db'));
  const marker='sampleRetry'+seq+'X';
  const query=memory.prepare('SELECT count(*) n FROM raw_events WHERE text=? AND is_self=0');
  const bill=bills.prepare('SELECT coalesce(SUM(turns),0) n, sum(input_tokens) inputs, sum(output_tokens) outputs FROM token_daily_rollups');
  const before=bill.get().n;
  const journal=path.join(state,'token-usage.jsonl');
  const landed=async()=>{
   const content=await fs.readFile(journal,'utf8').catch(e=>{if(e.code==='ENOENT')return '';throw e});
   return content.split('\n').filter(line=>line&&JSON.parse(line).k==='turn').length;
  };
  const prior=await landed();
  const follow=model.expect(marker,'answer'+seq+'X');
  const start=performance.now();
  memory.exec('BEGIN IMMEDIATE');
  send(marker,502);
  await until(async()=>{
   const names=await fs.readdir(memoryFile+'.pending').catch(e=>{if(e.code==='ENOENT')return [];throw e});
   return names.some(n=>n.endsWith('.pending'));
  },'event never staged',2500);
  assert.equal(query.get(marker).n,0);
  await pause(125);
  memory.exec('ROLLBACK');
  await until(()=>query.get(marker).n>0,'event never replayed');
  const replayMs=performance.now()-start;
  await until(()=>follow.received,'no followup');
  bills.exec('BEGIN IMMEDIATE');
  const lockedAt=performance.now();
  follow.reply();
  let journalRows=prior;
  try {
   await until(async()=>{
    journalRows=await landed();
    return journalRows>prior;
   },'no journal entry under lock',2500);
  } catch (error) {
   // Counts only. Do not log event content, session keys or machine paths.
   console.error('billing-lock '+JSON.stringify({seq,prior,journalRows,before,
    lockedMs:Math.round(performance.now()-lockedAt),received:follow.received,
    cancelled:!!follow.cancelled,replies:replies.length}));
   throw error;
  }
  const journalMs=performance.now()-lockedAt;
  await pause(250);
  assert.equal(bill.get().n,before);
  bills.exec('ROLLBACK');
  await until(()=>replies.length>0,'missing normal reply');
  await until(()=>bill.get().n>before,'no bill recovery');
  await pause(250);
  assert.equal(query.get(marker).n,1);
  const {n,inputs,outputs}=bill.get();
  assert.equal(n,before+1);
  assert.equal(n,Math.ceil(seq/5));
  assert.equal(inputs,n*64);assert.equal(outputs,n*12);
  assert.equal(memory.prepare('SELECT scope FROM raw_events WHERE text=?').get(marker).scope,key);
  assert.equal(await landed(),prior+1);
  assert.equal(replies.length,1);
  assert.ok(replies[0].includes(follow.answer));
  return {replayMs,journalMs,roundTripMs:performance.now()-start,billTurns:n,inputs,outputs};
 }finally{
  memory.close();bills?.close();
 }
}

export async function checkRecovery({dir,seq,request,model,send,replies,key}){
 const start=performance.now();
 const generateHour=8+seq%2;
 const {config}=await request('/api/agy-schedule/config',{generateHour});
 assert.equal(config.generateHour,generateHour);
 const state=path.join(dir,'state');
 const settings=JSON.parse(await fs.readFile(path.join(state,'agy-schedule','config.json'),'utf8'));
 assert.equal(settings.generateHour,generateHour);
 const scheduleMs=performance.now()-start;
 // One cancellation and one billable reply per five-minute interval stay within the standard wake limits.
 if(seq%5!==1){
  const sample=await liveCounts(request);
  assert.equal(model.counts().unexpected,0);
  assert.equal(sample.running,0);
  assert.equal(sample.queued,0);
  assert.equal(replies.length,0);
  return {scheduleMs,...sample};
 }
 const counts=await queueAndCancel({request,model,send,seq,key});
 assert.equal(replies.length,0);
 const metrics=await lockWindow({state,seq,model,send,replies,key});
 const final=await liveCounts(request);
 assert.equal(final.running,0);
 assert.equal(final.queued,0);
 const calls=model.counts();
 assert.equal(calls.streams,Math.ceil(seq/5)*2);
 assert.equal(calls.unexpected,0);
 return {scheduleMs,...metrics,...counts,remaining:final.queued,cancelled:1,confirmed:replies.length,duplicates:Math.max(0,replies.length-1)};
}

export function summarizeRecovery(rows){
 assert.ok(rows.length);
 const totals={cycles:0,sessionPeak:0,queuedPeak:0,cancelled:0,confirmed:0,duplicates:0,scheduleWrites:0,
  schedulePeakMs:0,replayPeakMs:0,roundTripPeakMs:0};
 for(const {seq,recovery:r} of rows){
  assert.ok(r&&Number.isSafeInteger(r.sessions)&&r.sessions>=1,'missing live session');
  assert.ok(Number.isFinite(r.scheduleMs)&&r.scheduleMs>=0);
  totals.sessionPeak=Math.max(totals.sessionPeak,r.sessions);
  totals.schedulePeakMs=Math.max(totals.schedulePeakMs,r.scheduleMs);
  totals.scheduleWrites++;
  if(seq%5!==1){
   assert.equal(r.running,0);assert.equal(r.queued,0);continue;
  }
  assert.equal(r.billTurns,Math.ceil(seq/5));
  assert.equal(r.inputs,r.billTurns*64);assert.equal(r.outputs,r.billTurns*12);
  assert.equal(r.running,1);assert.equal(r.queued,1);assert.equal(r.remaining,0);
  assert.equal(r.cancelled,1);assert.equal(r.confirmed,1);assert.equal(r.duplicates,0);
  assert.ok(Number.isFinite(r.replayMs)&&r.replayMs>=0);
  assert.ok(Number.isFinite(r.roundTripMs)&&r.roundTripMs>=r.replayMs);
  totals.cycles++;totals.confirmed+=r.confirmed;totals.cancelled+=r.cancelled;totals.duplicates+=r.duplicates;
  totals.queuedPeak=Math.max(totals.queuedPeak,r.queued);
  totals.replayPeakMs=Math.max(totals.replayPeakMs,r.replayMs);
  totals.roundTripPeakMs=Math.max(totals.roundTripPeakMs,r.roundTripMs);
 }
 return totals;
}
