// Diagnostic only. Synthetic fixtures, isolated storage, no network or real account.
// Run serially and save all JSON lines, including deliberately blocking controls.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import cp from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import { promisify } from 'node:util';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { Worker, threadId } from 'node:worker_threads';
import { DatabaseSync } from 'node:sqlite';
import { setImmediate as yieldTurn } from 'node:timers/promises';
import { gunzipSync, brotliDecompressSync } from 'node:zlib';

const root=path.resolve(process.argv[2]||'.runtime-ts');
const endpoint=process.argv[3]||'all';
assert(['all','sql','git','zip'].includes(endpoint));
const home=await fs.mkdtemp(path.join(os.tmpdir(),'expanded94-'));
Object.assign(process.env,{HOME:home,USERPROFILE:home,APPDATA:home,LOCALAPPDATA:home,
  GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:path.join(home,'empty-config'),QQ_CAT_DATA_DIR:home});
const emit=row=>console.log(JSON.stringify(row));
const ms=n=>Number(n.toFixed(3));
const codeFile=name=>path.join(root,'src',name+'.js');
async function load(name){
  const file=codeFile(name);
  emit({module:name,sha256:createHash('sha256').update(await fs.readFile(file)).digest('hex')});
  return import(pathToFileURL(file).href);
}
const slow=[];
async function sample(name,run){
  await yieldTurn();
  const start=performance.now(),cpu=process.cpuUsage(),initial=process.memoryUsage.rss();
  const gaps=[];
  let last=start,peak=initial;
  const tick=()=>{
    const now=performance.now();
    gaps.push(now-last);
    peak=Math.max(peak,process.memoryUsage.rss());
    last=now;
  };
  const timer=setInterval(tick,5);
  try{
    const details=await run();
    tick();
    const cost=process.cpuUsage(cpu);
    const sorted=[...gaps].sort((a,b)=>a-b);
    const p=q=>sorted[Math.ceil(sorted.length*q)-1];
    const exceeds=p(.95)>20||p(.99)>50||p(1)>100;
    if(exceeds)slow.push(name);
    emit({name,threadId,elapsed:ms(last-start),samples:gaps.length,p95:ms(p(.95)),p99:ms(p(.99)),
      max:ms(p(1)),exceeds,over20:gaps.filter(n=>n>20).map(ms),
      cpuMs:ms((cost.system+cost.user)/1000),rssDeltaMiB:ms((peak-initial)/1048576),...details});
  } finally { clearInterval(timer); }
}

async function measureSql(){
  const {createSqliteMemoryEngine}=await load('memory-sqlite');
  const {readGroupMemory,groupOrigin}=await load('v5/group-memory');
  const {archiveJob}=await load('v5/backup-archive');
  const {recordWakeMessage}=await load('bridge/v5-wake-inbox');
  const account={getSelfAccount:()=>'33',getRoleName:()=>'fixture'};
  const scope='qq:group:88',origin=groupOrigin(account,scope);
  assert.ok(origin);
  for(const rows of [100,50000]){
    const dir=path.join(home,'db'+rows),stateDir=path.join(dir,'state');
    await fs.mkdir(stateDir,{recursive:true});
    await fs.writeFile(path.join(dir,'config.json'),'{}');
    const settings={stateDir,...account,log(){}};
    let memory=createSqliteMemoryEngine(settings);
    const db=new DatabaseSync(memory.dbPath);
    const sqlTrace=[];
    try {
      assert.equal(db.prepare('PRAGMA journal_mode').get().journal_mode,'wal');
      const since=Date.now()-rows-10000;
      db.exec('BEGIN IMMEDIATE');
      const insert=db.prepare('INSERT INTO memory_facts(scope,content,created_at,updated_at) VALUES(?,?,?,?)');
      const ref=db.prepare("INSERT INTO group_memory_origins(kind,source_id,origin,recorded_at) VALUES('fact',?,?,?)");
      for(let i=0;i<rows;i++){
        const at=since+i;
        const id=insert.run(scope,'山中摄影课程 '+i,at,at).lastInsertRowid;
        ref.run(id,origin,at);
      }
      db.exec('COMMIT');
      memory.close();
      await sample('open/'+rows,()=>{
        memory=createSqliteMemoryEngine(settings);
        return {dbMiB:ms(db.prepare('PRAGMA page_count').get().page_count*db.prepare('PRAGMA page_size').get().page_size/1048576)};
      });
      const query=(keyword,role='fixture')=>readGroupMemory(memory,{groupId:'88',botId:'33',role,keyword,since,limit:10});
      const before=DatabaseSync.prototype.prepare;
      DatabaseSync.prototype.prepare=function(sql,...args){
        if(sql.includes('group_memory_origins'))sqlTrace.push(sql);
        return before.call(this,sql,...args);
      };
      try {
        await sample('recall-cold/'+rows,()=>{
          const found=query('摄影');
          assert.equal(found.length,10);
          assert.equal(found.at(-1).text,'山中摄影课程 '+(rows-1));
          assert.equal(query('摄影','other').length,0);
          return {found:found.length};
        });
      } finally { DatabaseSync.prototype.prepare=before; }
      assert.equal(sqlTrace.length,2);
      const plans=sqlTrace.map(sql=>db.prepare('EXPLAIN QUERY PLAN '+sql)
        .all(...Array(sql.match(/\?/g).length).fill(null)).map(r=>r.detail));
      emit({rows,plans});
      for(const [term,expected,n] of [['摄影',10,100],['未命中关键词',0,10]]){
        await sample('recall-'+(expected?'hit':'miss')+'/'+rows,async()=>{
          for(let i=0;i<n;i++){
            assert.equal(query(term).length,expected);
            await yieldTurn();
          }
          return {iterations:n,retrievalStatements:n*2};
        });
      }
      const messages=()=>db.prepare('SELECT count(*) AS n FROM raw_events WHERE scope=?').get(scope).n;
      const st={unread:[],recentMessages:[]};
      const write=(asyncCommit=false)=>{
        let pending;
        const seq=st.unread.length+1;
        const text='周五下午摄影课程打卡 '+seq;
        const msg={seq,time:Date.now(),messageId:String(seq),text,plain:text};
        const actual=recordWakeMessage({checkOwnerChat:()=>false,getCurrentMode:()=>'reserved2',
          cfg:{},saveSocialV2State:()=>{},sqliteMemory:memory},()=>({}),()=>{},text,
          {key:scope,st,msg,plainContent:text,textContent:text,recentLimit:20,unreadLimit:20,
            safeMedia:[],sender:'synthetic',userId:'44',quoteTargetIsSelf:false,habitEvidence:true,
            ...(asyncCommit?{waitForMemory:job=>{
              assert.equal(pending,undefined);
              pending=job;
            }}:{})});
        assert.equal(actual,msg);
        assert.equal(st.unread.at(-1),msg);
        if(asyncCommit)assert.ok(pending instanceof Promise,'waitForMemory branch did not run');
        return pending;
      };
      await sample('record/'+rows,()=>{
        write();
        assert.equal(messages(),1);
        return {written:1};
      });
      if(rows>100){
        await lockCase(memory.dbPath,write,messages,query,false);
        await lockCase(memory.dbPath,write,messages,query,true);
        await sample('hot-backup/control',()=>{
          const result=memory.createHotBackup();
          assert.ok(result.ok);
          return {created:true};
        });
        let receipt;
        await sample('archive-job/child',async()=>{
          receipt=await archiveJob(dir,'create','',['memory','raw']);
          assert.match(receipt,/^hakimi-backup-/);
          return {created:true};
        });
        const copy=new DatabaseSync(path.join(home,receipt.split(':')[0],'state','memory-v2.sqlite'),{readOnly:true});
        try {
          assert.equal(copy.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
          assert.equal(copy.prepare('SELECT count(*) AS n FROM memory_facts').get().n,rows);
          assert.equal(copy.prepare('SELECT count(*) AS n FROM raw_events WHERE scope=?').get(scope).n,3);
        } finally {copy.close();}
      }
      await sample('wal-checkpoint/'+rows,()=>{
        const result=db.prepare('PRAGMA wal_checkpoint(PASSIVE)').get();
        assert.equal(result.busy,0);
        return result;
      });
    } finally {db.close();memory.close();}
  }
}
async function measureSessions(){
  const {createRuntimeDb}=await load('runtime-db');
  const stateDir=path.join(home,'session-state');
  await fs.mkdir(stateDir,{recursive:true});
  const sessions=createRuntimeDb({stateDir});
  try {
    const raw=sessions.getRawDb();
    const fixture=Object.fromEntries(Array.from({length:2000},(_,i)=>['qq:group:'+(10000+i),
      {unread:[{seq:i+1,text:'fixture'.repeat(160)}],lastIncomingAt:Date.now()}]));
    await sample('sessions/batch',()=>{
      assert.equal(sessions.upsertSessionStatesBatch(fixture),2000);
      return {rows:2000};
    });
    await sample('sessions/reload',()=>{
      const result=sessions.loadAllSessionStates();
      assert.equal(result.count,2000);
      assert.deepEqual(result.conversations['qq:group:10101'],fixture['qq:group:10101']);
      return {rows:result.count};
    });
    await sample('sessions/indexed',async()=>{
      for(let i=0;i<500;i++){
        const key='qq:group:'+(10000+i);
        assert.equal(sessions.getSessionState(key).unread[0].seq,i+1);
        if(i%10===0)await yieldTurn();
      }
      return {queries:500,plan:raw.prepare(
        'EXPLAIN QUERY PLAN SELECT state_json FROM kv_session_states WHERE session_key=?').all('qq:group:10000').map(row=>row.detail)};
    });
  }finally{sessions.close();}
}

async function lockCase(file,write,messages,query,asyncCommit){
  const mode=asyncCommit?'async':'sync';
  const before=messages();
  const locker=new Worker(`
    const {DatabaseSync}=require('node:sqlite');
    const {parentPort,workerData,threadId}=require('node:worker_threads');
    const db=new DatabaseSync(workerData);
    db.exec('BEGIN IMMEDIATE');
    const start=performance.now();
    parentPort.postMessage({threadId});
    setTimeout(()=>{db.exec('ROLLBACK');db.close();parentPort.postMessage(performance.now()-start);},230);
  `,{eval:true,workerData:file,execArgv:[]});
  try{
    const [ready]=await once(locker,'message');
    assert.ok(ready.threadId);
    const done=once(locker,'message');
    await sample('read-under-lock/'+mode,()=>{
      assert.equal(query('摄影').length,10);
      return {locker:ready.threadId};
    });
    await sample('write-under-lock/'+mode,async()=>{
      await write(asyncCommit);
      const count=messages();
      assert.equal(count,before+1);
      return {locker:ready.threadId,written:1,committed:count};
    });
    const [hold]=await done;
    emit({mode,lockHeldMs:ms(hold)});
  }finally{await locker.terminate();}
}

async function measureGit(){
  const dir=path.join(home,'repo');
  await fs.mkdir(dir);
  const git=args=>cp.execFileSync('git',args,{cwd:dir,windowsHide:true,stdio:'pipe'});
  git(['init','-q','-b','beta']);
  git(['-c','user.name=Synthetic','-c','user.email=fixture@localhost','-c','commit.gpgsign=false','commit','-qm','fixture','--allow-empty']);
  const real=cp.execFile;
  const exec=promisify(real);
  const probes={missing:null,exit:'process.exit(13)',large:'process.stdout.write("x".repeat(2097152))',
    hang:'setTimeout(()=>{},60000)'};
  let scenario='',observed=[];
  // Replace only the child executable and arguments. Product timeout, buffer cap and
  // exit handling still use a real execFile child, without shell or network access.
  const adapted=(...args)=>real(...args);
  adapted[promisify.custom]=async(cmd,args,opts)=>{
    if(!scenario||cmd!=='git')return exec(cmd,args,opts);
    const job=probes[scenario]===null ? exec(path.join(home,'absent-command'),[],opts)
      : exec(process.execPath,['-e',probes[scenario]],opts);
    const child=job.child;
    const closed=once(child,'close').catch(()=>[]);
    try{return await job;}
    catch(e){
      await closed;
      observed.push({code:e.code??null,signal:e.signal??null,killed:!!child.killed,
        stopped:child.exitCode!=null||child.signalCode!=null||!child.pid,timeout:opts.timeout});
      throw e;
    }
  };
  cp.execFile=adapted;
  syncBuiltinESMExports();
  let module;
  try{module=await load('v5/update-base');}
  finally{cp.execFile=real;syncBuiltinESMExports();}
  let reference;
  await sample('git-sync/control',()=>{
    reference=module.readGitHeadMeta(dir);
    assert.ok(reference.commitSha);
    return {verified:true};
  });
  await sample('git-async',async()=>{
    assert.deepEqual(await module.readGitHeadMetaAsync(dir),reference);
    return {verified:true};
  });
  for(scenario of Object.keys(probes)){
    observed=[];
    await sample('git-'+scenario,async()=>{
      assert.equal(await module.readGitHeadMetaAsync(dir),null);
      assert.equal(observed.length,1);
      const row=observed[0];
      assert.ok(row.stopped);
      if(scenario==='hang')assert.ok(row.killed);
      else assert.equal(row.code,{missing:'ENOENT',exit:13,large:'ERR_CHILD_PROCESS_STDIO_MAXBUFFER'}[scenario]);
      return row;
    });
  }
}
async function measureCompression(){
  const {getCachedConsoleIndexPayload,negotiateGzipPayload,negotiateGzipPayloadAsync,serveStatic}=await load('bridge/v5-console-response');
  const req={method:'GET',headers:{'accept-encoding':'gzip'}};
  const {readConsoleHtmlCached}=await load('console-template-assembler');
  for(const phase of ['cold','warm']){
    await sample('console-template/'+phase,()=>{
      const html=readConsoleHtmlCached(root);
      const payload=getCachedConsoleIndexPayload(html);
      assert.ok(payload.gz&&payload.br);
      return {bytes:payload.raw.length,gzip:payload.gz.length,brotli:payload.br.length,
        source:'runtime'};
    });
  }
  const source=Array.from({length:100000},(_,i)=>JSON.stringify({i,tag:'synthetic',key:(i*2654435761>>>0).toString(16)})).join('\n');
  const raw=Buffer.from(source);
  let cold,control,online;
  await sample('console-index/cold',()=>{
    cold=getCachedConsoleIndexPayload(source);
    return {bytes:cold.raw.length,gzip:cold.gz.length,brotli:cold.br.length};
  });
  assert.deepEqual(gunzipSync(cold.gz),raw);
  assert.deepEqual(brotliDecompressSync(cold.br),raw);
  await sample('console-index/warm',async()=>{
    for(let i=0;i<15;i++){assert.equal(getCachedConsoleIndexPayload(source),cold);await yieldTurn();}
    return {iterations:15};
  });
  await sample('json-sync/control',()=>{
    control=negotiateGzipPayload(req,raw);
    return {bytes:control.body.length};
  });
  await sample('json-async',async()=>{
    online=await negotiateGzipPayloadAsync(req,raw);
    return {bytes:online.body.length};
  });
  assert.ok(online.gzipped&&control.gzipped);
  assert.deepEqual(online.body,control.body);
  assert.deepEqual(gunzipSync(online.body),raw);
  const dir=path.join(home,'public','views');
  await fs.mkdir(dir,{recursive:true});
  const body=raw.subarray(0,8192),files=96;
  for(let i=0;i<files;i++)await fs.writeFile(path.join(dir,i+'.js'),body);
  const read=async i=>{
    let response;
    const res={writeHead(code,headers){assert.equal(code,200);assert.equal(headers['content-encoding'],'gzip');},end(b){response=b;}};
    const served=await serveStatic({req,url:new URL('http://localhost/views/'+i+'.js'),res,SECURITY_HEADERS:{},CODE_ROOT:home});
    assert.equal(served,true);
    return response;
  };
  let resident;
  for(const phase of ['cold','resident','turnover']){
    const replies=[];
    await sample('small-assets/'+phase,async()=>{
      for(let i=0;i<files;i+=8){
        const start=phase==='resident'?files-8:i;
        replies.push(...await Promise.all(Array.from({length:8},(_,j)=>read(start+j))));
      }
      return {requests:replies.length,files:phase==='resident'?8:files,parallel:8};
    });
    if(phase==='cold')resident=replies.slice(-8);
    if(phase==='resident')replies.forEach((b,i)=>assert.equal(b,resident[i%8]));
    for(const b of replies)assert.deepEqual(gunzipSync(b),body);
  }
}
async function measurePackages(){
  const {createZipBuffer,readZipBuffer}=await load('extension-zip');
  const {appendPackFile,compressPack}=await load('v5/pack-archive');
  const {extractTarGzBuffer}=await load('v5/update-tar');
  const files=240, content=Buffer.from('synthetic-content-'.repeat(512));
  const entries=Array.from({length:files},(_,i)=>['entry-'+i+'.txt',content]);
  let zip,tar;
  await sample('plugin/create',()=>{
    zip=createZipBuffer(entries);
    assert.ok(zip.length<files*content.length);
    return {files,bytes:zip.length};
  });
  await sample('plugin/unpack',()=>{
    const unpacked=readZipBuffer(zip);
    assert.equal(unpacked.size,files);
    for(const [name,b] of entries)assert.deepEqual(unpacked.get(name),b);
    return {files};
  });
  await sample('pack/create',()=>{
    const blocks=[];
    entries.forEach(([name,b],i)=>appendPackFile(blocks,'fixture',i,name,b));
    tar=compressPack(blocks);
    return {files,bytes:tar.length};
  });
  const out=path.join(home,'staging');
  await fs.mkdir(out);
  await sample('update/worker',async()=>{
    const result=await extractTarGzBuffer(tar,out);
    assert.equal(result.extractedFiles,files);
    return {files};
  });
  for(const [name,b] of entries)assert.deepEqual(await fs.readFile(path.join(out,name)),b);
  const cancelled=new AbortController();
  const job=extractTarGzBuffer(tar,out,{signal:cancelled.signal});
  cancelled.abort();
  await assert.rejects(job,{name:'AbortError'});
  emit({cancelledWorkerExit:true});
}

try {
  emit({node:process.version,platform:process.platform,time:new Date().toISOString()});
  if(endpoint==='git'||endpoint==='all')await measureGit();
  if(endpoint==='sql'||endpoint==='all'){await measureSql();await measureSessions();}
  if(endpoint==='zip'||endpoint==='all'){await measureCompression();await measurePackages();}
  emit({finished:true,slow});
}finally{await fs.rm(home,{recursive:true,force:true,maxRetries:4});}
