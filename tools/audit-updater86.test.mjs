import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createGzip,gzipSync} from 'node:zlib';
import {execFileSync,spawnSync} from 'node:child_process';
import {once} from 'node:events';
import {tmpdir} from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import {randomBytes} from 'node:crypto';
import {extractTarGzBuffer} from '../.runtime-ts/src/v5/update-tar.js';
import {
  extractTarGzBufferSync, performOnlineUpdate, MINIMAL_CORE_VERIFY_FILES, SELF_UPDATE_LOCK_FILE,
  acquireSelfUpdateLock, releaseSelfUpdateLock,
} from '../.runtime-ts/src/self-updater.js';
import {buildAgyCliEnv} from '../.runtime-ts/src/v5/agy-home-runtime.js';

function sandbox(t){
  const root=fs.mkdtempSync(path.join(tmpdir(),'updater86-'));
  t.after(()=>fs.promises.rm(root,{recursive:true,force:true,maxRetries:4}));
  return root;
}
function entry(file,body='',type='0'){
  const value=Buffer.from(body);
  const header=Buffer.alloc(512);
  header.write(file,0,100);
  header.write(value.byteLength.toString(8).padStart(11,'0'),124,11);
  header.write(type,156,1);
  header.write('ustar',257);
  return Buffer.concat([header,value,Buffer.alloc((512-value.length%512)%512)]);
}
function pax(path){
  const line=' path='+path+'\n';
  let size=1;
  while(size!==Buffer.byteLength(size+line))size=Buffer.byteLength(size+line);
  return size+line;
}
const pack=(...entries)=>gzipSync(Buffer.concat([...entries,Buffer.alloc(1024)]),{level:1});

test('在线更新：共享解析器 PAX 全局/局部、GNU、填充、重复、目录、中文和 stripComponents',async t=>{
  const root=sandbox(t),long='长路径'.repeat(22)+'.txt';
  const bytes=pack(entry('src/branch/目录','','5'),entry('src/branch/目录/ext',Buffer.alloc(513,7)),
    entry('src/branch/重复','first'),entry('src/branch/重复','last'),
    entry('pax',pax('src/branch/全局'),'g'),entry('placeholder','global'),
    entry('pax',pax('src/branch/'+long),'x'),entry('placeholder','local'),
    entry('gnu','src/branch/gnu-'+long+'\0','L'),entry('placeholder','gnu'));
  const opts={stripComponents:2};
  const sync=extractTarGzBufferSync(bytes,path.join(root,'a'),opts);
  const asyncResult=await extractTarGzBuffer(bytes,path.join(root,'b'),opts);
  assert.deepEqual(sync,{extractedFiles:6});
  assert.deepEqual(asyncResult,sync);
  const list=dir=>fs.readdirSync(path.join(root,dir),{recursive:true}).sort();
  assert.deepEqual(list('a'),list('b'));
  for(const [file,text] of [['目录/ext',Buffer.alloc(513,7)],['重复','last'],['全局','global'],[long,'local'],['gnu-'+long,'gnu']]){
    for(const dir of ['a','b'])assert.deepEqual(fs.readFileSync(path.join(root,dir,file)),Buffer.from(text));
  }
});

test('在线更新：同步及 Worker 都应拒绝截断头/正文/填充、越界和磁盘路径冲突',async t=>{
  const root=sandbox(t),one=entry('pkg/file','payload');
  const samples=[one.subarray(0,509),one.subarray(0,513),one.subarray(0,523),
    Buffer.concat([one,Buffer.alloc(22)]),entry('pkg/../outside','blocked'),Buffer.concat([one,entry('pkg/file/child','x')])];
  for(const [i,raw] of samples.entries()){
    const gz=gzipSync(raw);
    let problem;
    assert.throws(()=>extractTarGzBufferSync(gz,path.join(root,'sync'+i)),error=>{problem=error;return true;});
    await assert.rejects(extractTarGzBuffer(gz,path.join(root,'worker'+i)),error=>problem.code?problem.code===error.code:problem.message===error.message);
  }
  assert.equal(fs.existsSync(path.join(root,'outside')),false);
});

test('在线更新：超过 256 MiB 解压上限不产生输出',async t=>{
  const root=sandbox(t),gzip=createGzip({level:1}),chunks=[],block=Buffer.alloc(1024*1024);
  gzip.on('data',data=>chunks.push(data));
  for(let i=0;i<257;i++)if(!gzip.write(block))await once(gzip,'drain');
  gzip.end();
  await once(gzip,'end');
  const bytes=Buffer.concat(chunks);
  await assert.rejects(extractTarGzBuffer(bytes,root),{code:'ERR_BUFFER_TOO_LARGE'});
  assert.throws(()=>extractTarGzBufferSync(bytes,root),{code:'ERR_BUFFER_TOO_LARGE'});
  assert.deepEqual(fs.readdirSync(root),[]);
});

test('在线更新：主动中止等待 Worker 退出后可立即回收，不得出现迟到写入',async t=>{
  const root=sandbox(t),target=path.join(root,'stage'),signal=new AbortController();
  const bytes=pack(...Array.from({length:1500},(_,i)=>entry('pkg/'+i,'item')));
  const pending=extractTarGzBuffer(bytes,target,{signal:signal.signal});
  const timer=setTimeout(()=>signal.abort(),10);
  try{await assert.rejects(pending,{name:'AbortError'});}finally{clearTimeout(timer);}
  await fs.promises.rm(target,{recursive:true,force:true});
  await assert.rejects(extractTarGzBuffer(bytes,target,{signal:signal.signal}),{name:'AbortError'});
  await new Promise(resolve=>setTimeout(resolve,30));
  assert.equal(fs.existsSync(target),false);
});

test('在线更新：大文件及大量小文件持续响应，记录传包、心跳与 RSS',async t=>{
  const root=sandbox(t);
  for(const [kind,bytes,count] of [
    ['large',pack(entry('pkg/blob',randomBytes(16*1024*1024))),1],
    ['many',pack(...Array.from({length:1200},(_,i)=>entry('pkg/'+i,'x'.repeat(512)))),1200],
  ]){
    const gaps=[],start=performance.now(),rss=process.memoryUsage.rss();
    let last=start,peak=rss;
    const tick=()=>{const now=performance.now();gaps.push(now-last);last=now;peak=Math.max(peak,process.memoryUsage.rss());};
    const timer=setInterval(tick,2);
    const task=extractTarGzBuffer(bytes,path.join(root,kind));
    const dispatchMs=performance.now()-start;
    try{assert.equal((await task).extractedFiles,count);}finally{clearInterval(timer);tick();}
    gaps.sort((a,b)=>a-b);
    const sample={kind,count,gzipBytes:bytes.length,dispatchMs,elapsedMs:last-start,ticks:gaps.length-1,
      p99Ms:gaps[Math.ceil(gaps.length*.99)-1],maxMs:gaps.at(-1),peakRSS:peak,deltaRSS:peak-rss};
    t.diagnostic(JSON.stringify(sample));
    assert.ok(sample.ticks>=2 && sample.maxMs<500 && sample.p99Ms<180 && sample.deltaRSS<512*1024*1024);
  }
});

test('热更新锁：不可读、未完成和仍存活的持有者禁止被抢占',t=>{
  const root=sandbox(t),file=path.join(root,SELF_UPDATE_LOCK_FILE);
  fs.writeFileSync(file,'{');
  assert.throws(()=>acquireSelfUpdateLock(root));
  releaseSelfUpdateLock(root);
  assert.equal(fs.readFileSync(file,'utf8'),'{');
  fs.writeFileSync(file,JSON.stringify({pid:process.pid,startedAt:Date.now()-600000}));
  assert.throws(()=>acquireSelfUpdateLock(root));
  const read=fs.readFileSync;
  t.mock.method(fs,'readFileSync',(src,...rest)=>{
    if(src===file)throw Object.assign(Error('busy'),{code:'EBUSY'});
    return read(src,...rest);
  });
  assert.throws(()=>acquireSelfUpdateLock(root));
  releaseSelfUpdateLock(root);
  assert.equal(JSON.parse(read(file,'utf8')).pid,process.pid);
});

test('故障注入：模拟真实 tar 下载、更新中断和最终校验前失败，原文件、用户配置、锁及暂存目录均可复原',async t=>{
  const root=sandbox(t),live=path.join(root,'app');
  const sdk=path.join(live,'node_modules','@modelcontextprotocol','sdk');
  fs.mkdirSync(sdk,{recursive:true});
  const manifest=version=>JSON.stringify({version,dependencies:{}});
  const entries=[];
  for(const parts of MINIMAL_CORE_VERIFY_FILES){
    const file=path.join(live,...parts);
    fs.mkdirSync(path.dirname(file),{recursive:true});
    fs.writeFileSync(file,'old');
    entries.push(entry('src/'+parts.join('/'),'new'));
  }
  fs.writeFileSync(path.join(live,'config.json'),'{"app":"private"}');
  fs.writeFileSync(path.join(live,'package.json'),manifest('2.0.0'));
  const gz=pack(...entries,entry('src/package.json',manifest('3.0.0')),entry('src/config.json','{}'),entry('src/src/new-module.js','new'));
  const fetchImpl=async url=>{
    if(url.includes('/commits/'))return Response.json({sha:'e'.repeat(40)});
    if(url.includes('/package.json'))return new Response(manifest('3.0.0'));
    if(url.includes('codeload.github.com'))return new Response(gz);
    throw Error('unexpected fixture request');
  };
  const run=opts=>performOnlineUpdate({repo:'local/fixture',codeRoot:live,targetPluginDir:live,fetchImpl,...opts});
  const controller=new AbortController();
  const intact=()=>{
    assert.deepEqual(fs.readdirSync(root),['app']);
    assert.equal(fs.existsSync(path.join(live,SELF_UPDATE_LOCK_FILE)),false);
    assert.equal(fs.readFileSync(path.join(live,'src/bridge.js'),'utf8'),'old');
    assert.equal(fs.readFileSync(path.join(live,'config.json'),'utf8'),'{"app":"private"}');
    assert.equal(fs.existsSync(path.join(live,'src/new-module.js')),false);
  };
  await assert.rejects(run({signal:controller.signal,onProgress:progress=>{
    if(progress.percent===62) controller.abort();
  }}),{name:'AbortError'});
  intact();
  await assert.rejects(run({_beforeFinalizeTestHook:()=>{throw Error('injected-before-finalize');}}),/injected-before-finalize/);
  intact();
});

test('#349 新装和升级独立子进程访问各自的 MCP、Skills、Hooks 配置，桌面设置不变化',t=>{
  const root=sandbox(t),desktop=path.join(root,'desktop'),bot=path.join(root,'bot');
  const baseEnv={HOME:desktop,USERPROFILE:desktop,APPDATA:path.join(desktop,'AppData/Roaming'),
    LOCALAPPDATA:path.join(desktop,'AppData/Local'),SystemRoot:process.env.SystemRoot??''};
  const original={...baseEnv};
  fs.mkdirSync(desktop);
  for(const name of ['mcp.json','skills.json','hooks.json'])fs.writeFileSync(path.join(desktop,name),'desktop');
  for(const scenario of ['fresh','upgrade']){
    const env=buildAgyCliEnv({botAgyHome:bot,baseEnv,platform:'win32',injectSystemProxy:false});
    const script=[
      "const fs=require('node:fs'),path=require('node:path');",
      "for(const key of ['HOME','USERPROFILE','APPDATA','LOCALAPPDATA','XDG_CONFIG_HOME','AGY_HOME']){",
      "const dir=process.env[key];if(path.relative(process.argv[1],dir).startsWith('..'))process.exit(2);",
      "fs.mkdirSync(dir,{recursive:true});",
      "for(const name of ['mcp.json','skills.json','hooks.json'])fs.writeFileSync(path.join(dir,name),process.argv[2]);}",
    ].join('\n');
    execFileSync(process.execPath,['-e',script,bot,scenario],{env,windowsHide:true});
    assert.deepEqual(baseEnv,original);
    for(const name of ['mcp.json','skills.json','hooks.json']){
      assert.equal(fs.readFileSync(path.join(desktop,name),'utf8'),'desktop');
      assert.equal(fs.readFileSync(path.join(bot,name),'utf8'),scenario);
    }
  }
});

test('Windows 迁移锁：EBUSY 不重试，已发布后的 EPERM 逆序恢复且不重放切换',async t=>{
  const {runMigrationRequest,commitMigration}=await import('../.runtime-ts/src/v5/migration-files.js');
  const root=sandbox(t),config=path.join(root,'config.json'),slang=path.join(root,'slang.json');
  fs.writeFileSync(config,'old');
  fs.writeFileSync(slang,'initial');
  const rename=fs.renameSync;
  for(const code of ['EBUSY','EPERM']){
    let calls=0;
    t.mock.method(fs,'renameSync',(from,to)=>{
      const hit=code==='EBUSY'?path.basename(to)==='.hakimi-import-pending':to===slang;
      if(hit){calls++;throw Object.assign(Error('busy'),{code});}
      return rename(from,to);
    });
    try{
      await assert.rejects(runMigrationRequest(request=>commitMigration(root,config,[
        {target:'config',text:'new'},{target:'slang',text:'after'},
      ],request)),{code});
    }finally{t.mock.restoreAll();}
    assert.equal(calls,1);
    assert.equal(fs.readFileSync(config,'utf8'),'old');
    assert.equal(fs.readFileSync(slang,'utf8'),'initial');
    assert.ok(!fs.readdirSync(root).some(file=>file.startsWith('.hakimi-import-')));
  }
});

test('Windows 迁移恢复：替换后硬退出、回滚再次中断和重启后恢复同一批次原数据',async t=>{
  const root=sandbox(t),config=path.join(root,'config.json'),slang=path.join(root,'slang.json');
  const journal=path.join(root,'.hakimi-import-pending');
  const moduleName=new URL('../.runtime-ts/src/v5/migration-files.js',import.meta.url).href;
  const script=[
    "import fs from 'node:fs';import path from 'node:path';",
    "const [mod,root,mode]=process.argv.slice(1),api=await import(mod);",
    "const config=path.join(root,'config.json'),slang=path.join(root,'slang.json');",
    "const rename=fs.renameSync;",
    "fs.renameSync=(from,to)=>{rename(from,to);if(to===slang)process.exit(mode==='commit'?61:62);};",
    "if(mode==='commit')api.commitMigration(root,config,[{target:'config',text:'new'},{target:'slang',text:'after'},{target:'card.md',text:'card'}]);",
    "else api.recoverMigration(root,config);"
  ].join('\n');
  const stop=(step,code)=>{
    const job=spawnSync(process.execPath,['--input-type=module','-e',script,moduleName,root,step],{timeout:15000});
    assert.equal(job.status,code,job.stderr?.toString());
    assert.equal(fs.readFileSync(path.join(journal,'0.old'),'utf8'),'old');
  };
  fs.writeFileSync(config,'old');
  fs.writeFileSync(slang,'initial');
  const unrelated=path.join(root,'other-task');
  fs.writeFileSync(unrelated,'independent');
  stop('commit',61);
  assert.equal(fs.readFileSync(config,'utf8'),'new');
  assert.equal(fs.readFileSync(slang,'utf8'),'after');
  stop('rollback',62);
  assert.equal(fs.readFileSync(slang,'utf8'),'initial');
  const {recoverMigration}=await import(moduleName);
  recoverMigration(root,config);
  recoverMigration(root,config);
  assert.equal(fs.readFileSync(config,'utf8'),'old');
  assert.equal(fs.readFileSync(slang,'utf8'),'initial');
  assert.equal(fs.readFileSync(unrelated,'utf8'),'independent');
  assert.equal(fs.existsSync(journal),false);
  assert.equal(fs.existsSync(path.join(root,'roles','card.md')),false);
});
