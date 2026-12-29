// Run manually in an isolated Node process against a built candidate. Prints no payloads or paths.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {isMainThread} from 'node:worker_threads';

const root=path.resolve(process.argv[2]??'.runtime-ts');
const home=fs.mkdtempSync(path.join(os.tmpdir(),'indirect93-'));
Object.assign(process.env,{HOME:home,USERPROFILE:home,APPDATA:home,LOCALAPPDATA:home});
const load=async name=>{
  const file=path.join(root,'src',name+'.js');
  console.log(JSON.stringify({module:name,sha256:createHash('sha256').update(fs.readFileSync(file)).digest('hex')}));
  return import(pathToFileURL(file).href);
};
async function sample(name,run) {
  const start=performance.now();
  const timer=new Promise(resolve=>setTimeout(()=>resolve(performance.now()-start),5));
  let last=start,heartbeats=0,maxGapMs=0;
  const tick=setInterval(()=>{const now=performance.now();maxGapMs=Math.max(maxGapMs,now-last);last=now;heartbeats++;},5);
  try {
    const detail=await run();
    const stop=performance.now();
    clearInterval(tick);
    maxGapMs=Math.max(maxGapMs,stop-last);
    console.log(JSON.stringify({name,isMainThread,ms:stop-start,heartbeats,maxGapMs,firstTimerMs:await timer,...detail}));
  } finally {clearInterval(tick);}
}
try {
  const {atomicWriteJson}=await load('bridge/bootstrap-fs-and-lock');
  const file=path.join(home,'synthetic.json');
  const oldRename=fs.renameSync,oldWrite=fs.writeFileSync;
  let rename=0,write=0;
  function busy(){throw Object.assign(new Error('synthetic busy'),{code:'EBUSY'});}
  for(const mode of ['normal','busy-safe','busy-fallback']){
    atomicWriteJson(file,{old:true}); rename=0;write=0;
    fs.renameSync=(a,b)=>{if(b===file){rename++;if(mode!=='normal')busy();}return oldRename(a,b);};
    fs.writeFileSync=(f,...args)=>{if(f===file){write++;busy();}return oldWrite(f,...args);};
    try {
      await sample('atomicWriteJson/'+mode,()=>{
        const save=()=>atomicWriteJson(file,{new:true},{allowInPlace:mode==='busy-fallback'});
        if(mode==='normal')save();else assert.throws(save,{code:'EBUSY'});
        return {rename,write};
      });
    } finally {fs.renameSync=oldRename;fs.writeFileSync=oldWrite;}
    assert.deepEqual(JSON.parse(fs.readFileSync(file,'utf8')),mode==='normal'?{new:true}:{old:true});
    assert.deepEqual(fs.readdirSync(home).filter(n=>n.endsWith('.tmp')),[]);
  }
  const {readConsoleHtmlCached}=await load('console-template-assembler');
  const {getCachedConsoleIndexPayload}=await load('bridge/v5-console-response');
  let html='';
  for(const phase of ['cold','warm']){
    await sample('consoleRead/'+phase,()=>{html=readConsoleHtmlCached(root);return {bytes:Buffer.byteLength(html)};});
    await sample('consoleCompress/'+phase,()=>{
      const {gz,br}=getCachedConsoleIndexPayload(html);
      return {gzip:gz?.length,brotli:br?.length};
    });
  }
  const {readGitHeadMeta,readGitHeadMetaAsync,getLocalVersionInfo,getLocalVersionInfoAsync,clearLocalVersionInfoCache}=await load('v5/update-base');
  const git=args=>execFileSync('git',args,{cwd:home,windowsHide:true,stdio:'pipe'});
  git(['init','-q','-b','beta']);
  git(['-c','user.name=Synthetic','-c','user.email=qa@localhost','-c','commit.gpgsign=false','commit','-qm','fixture','--allow-empty']);
  let meta;
  await sample('readGitHeadMeta',()=>{meta=readGitHeadMeta(home);assert.ok(meta?.commitSha);return {};});
  if(readGitHeadMetaAsync)await sample('readGitHeadMetaAsync',async()=>{
    assert.deepEqual(await readGitHeadMetaAsync(home),meta);
    return {equivalent:true};
  });
  fs.writeFileSync(path.join(home,'package.json'),JSON.stringify({version:'5.0.0-beta.1'}));
  let expected;
  await sample('syncVersion/cold',()=>{
    expected=getLocalVersionInfo(home);
    assert.ok(expected.commitSha);
    return {};
  });
  clearLocalVersionInfoCache(home);
  if(typeof getLocalVersionInfoAsync==='function'){
    for(const phase of ['cold','warm'])await sample('asyncVersion/'+phase,async()=>{
      const rows=await Promise.all(Array.from({length:12},()=>getLocalVersionInfoAsync(home)));
      for(const row of rows)assert.deepEqual(row,expected);
      return {equivalent:rows.length};
    });
  }
} finally {
  fs.rmSync(home,{recursive:true,force:true,maxRetries:3});
}
