// Isolated bridge stress fixture. One simulated session, bounded card set and fresh values each window.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';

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
