import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm,link,rename} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {EventEmitter,once} from 'node:events';
import {PassThrough} from 'node:stream';
import {initSqliteMemorySchema} from '../.runtime-ts/src/memory/schema-and-migrations.js';
import {queryGroupRecapStats} from '../.runtime-ts/src/v5/group-recap-stats.js';
import {createPluginRuntime} from '../.runtime-ts/src/v5/plugin-transport.js';
import {createWorkerChannel} from '../.runtime-ts/src/v5/plugin-worker-channel.js';

const a='qq:group:10001', b='qq:group:20002';
async function setup(t){
  const dir=await mkdtemp(join(tmpdir(),'stats128-'));
  t.after(()=>rm(dir,{recursive:true,force:true,maxRetries:4}));
  const db=new DatabaseSync(join(dir,'memory-v2.sqlite'));
  try{
    initSqliteMemorySchema(db);
    const insert=db.prepare('INSERT INTO memory_facts(scope,kind,visibility,owner_uid,content,created_at,updated_at) VALUES(?,?,?,?,?,?,?)');
    const now=Date.now();
    for(const [scope,kind,visibility,owner,content] of [
      [a,'fact','public','','ready'],[a,'fact','private','','secret'],[a,'fact','future','','secret'],
      [a,'fact','public','99199','secret'],[a,'profile','public','','secret'],[a,'knowledge','public','','secret'],
      [b,'fact','public','','other'],
    ])insert.run(scope,kind,visibility,owner,content,now,now);
    db.exec("INSERT INTO member_profiles(group_id,user_id,nickname,msg_count,summary) VALUES('10001','99199','nick',42,'secret')");
    db.prepare('INSERT INTO raw_events(scope,group_id,nickname,text,created_at) VALUES(?,?,?,?,?)').run(b,'20002','bob','secret',now);
  }finally{db.close()}
  await writeFile(join(dir,'slang.json'),JSON.stringify([{status:'confirmed',scope:a,content:'ok'},{status:'confirmed',scope:b,content:'secret'}]));
  return dir;
}

test('real migrated schema excludes profile text, owner cards and unknown visibility',async t=>{
  const dir=await setup(t);
  const stats=await queryGroupRecapStats(dir,a);
  assert.deepEqual(stats.topMembers,[{name:'nick',count:42}]);
  assert.deepEqual(stats.highlights,['ready']);
  assert.deepEqual(stats.slangs,['ok']);
  assert.equal(await queryGroupRecapStats(dir,'wechat:group:10001'),null);
  const file=join(dir,'memory-v2.sqlite');
  await rename(file,file+'.other');
  await link(file+'.other',file);
  assert.equal(await queryGroupRecapStats(dir,a),null);
});

test('sandbox helper keeps its lease private and ignores caller-supplied scope and lease',async()=>{
  const channel=createWorkerChannel();
  const recapLease={id:1,key:'original'};
  const ctx=channel.attachWorkerGroupHelpers({sessionKey:a,recapLease});
  assert.ok(!('recapLease' in ctx));
  const write=process.stdout.write;
  let sent;
  try {
    process.stdout.write=line=>{sent=JSON.parse(line);return true};
    const query=ctx.getGroupRecapStats({sessionKey:b,recapLease:{id:2,key:'fake'}});
    channel.hostPending.get(sent.hostCallId).resolve(null);
    await query;
  }finally{process.stdout.write=write}
  assert.deepEqual(sent.params,{sessionKey:a,recapLease});
});

test('concurrent RPCs cannot borrow a group lease or receive late results after replacement',async t=>{
  const dir=await setup(t);
  const proc=Object.assign(new EventEmitter(),{stdin:new PassThrough(),stdout:new PassThrough(),stderr:new PassThrough(),exitCode:null});
  const rt=createPluginRuntime({sandboxHomeDir:join(dir,'plugin-sandbox-home'),spawnWorker:()=>proc,log:()=>{},callTimeoutMs:10000});
  const read=()=>once(proc.stdin,'data',{signal:AbortSignal.timeout(5000)}).then(([buf])=>JSON.parse(buf.toString()));
  const send=obj=>proc.stdout.write(JSON.stringify(obj)+'\n');
  async function start(sessionKey){
    const input=read();
    const result=rt.dispatch('runCommand',{ctx:{sessionKey}});
    const {id,params:{ctx}}=await input;
    return {ctx,finish:()=>{send({id,ok:true});return result}};
  }
  const first=await start(a),second=await start(b),replacement=await start(a);
  const ask=params=>{
    const output=read();
    send({hostCallId:5,hostMethod:'getGroupRecapStats',params});
    return output.then(reply=>reply.result);
  };
  assert.equal(await ask({...first.ctx,sessionKey:b}),null);
  assert.equal(await ask({sessionKey:b}),null);
  assert.deepEqual((await ask(second.ctx)).topMembers,[{name:'bob',count:1}]);
  const late=ask(first.ctx);
  await first.finish();
  assert.equal(await late,null);
  assert.equal(await ask(first.ctx),null);
  assert.deepEqual((await ask(replacement.ctx)).highlights,['ready']);
  await Promise.all([second.finish(),replacement.finish()]);
});
