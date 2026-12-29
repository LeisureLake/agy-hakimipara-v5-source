import test from 'node:test';
import assert from 'node:assert/strict';
import syncFs from 'node:fs';
import {checkPluginUpdate} from '../.runtime-ts/src/v5/update-remote.js';
import fs from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {requireUpdateChannel,requireUpdateChannelAsync,isStandalonePackageAsync,resolveRepoSlugAsync,getLocalVersionInfo,getLocalVersionInfoAsync,clearLocalVersionInfoCache} from '../.runtime-ts/src/v5/update-base.js';

test('cold version discovery stays responsive and coalesces callers without changing sync metadata',async t=>{
 const root=await fs.mkdtemp(join(tmpdir(),'version93-'));
 t.after(()=>fs.rm(root,{recursive:true,force:true,maxRetries:4}));
 const git=(...args)=>execFileSync('git',args,{cwd:root,windowsHide:true,stdio:'pipe'});
 git('init','-q','-b','beta');
 git('-c','user.name=Synthetic','-c','user.email=qa@localhost','-c','commit.gpgsign=false','commit','--allow-empty','-qm','local version fixture');
 await fs.writeFile(join(root,'package.json'),JSON.stringify({version:'5.0.0-beta.1'}));
 const start=performance.now();
 const sync=getLocalVersionInfo(root);
 const synchronousMs=performance.now()-start;
 clearLocalVersionInfoCache(root);
 let ticks=0,reads=0;
 const read=fs.readFile;
 t.mock.method(fs,'readFile',async function(path,...args){
   if(path===join(root,'package.json'))reads++;
   return read.call(this,path,...args);
 });
 const timer=setInterval(()=>ticks++,1);
 const begin=performance.now();
 try{
   const rows=await Promise.all(Array.from({length:12},()=>getLocalVersionInfoAsync(root)));
   for(const row of rows)assert.deepEqual(row,sync);
   assert.equal(sync.commitMessage,'local version fixture');
   assert.equal(reads,1);
   assert.ok(ticks>0);
   t.diagnostic(JSON.stringify({synchronousMs,asyncMs:performance.now()-begin,ticks,reads}));
 }finally{clearInterval(timer);}
 await fs.writeFile(join(root,'.install-meta.json'),JSON.stringify({version:'5.0.0',branch:'main'}));
 assert.deepEqual(await getLocalVersionInfoAsync(root),sync);
 const refreshed=await getLocalVersionInfoAsync(root,{force:true});
 assert.equal(refreshed.branch,'main');
 assert.deepEqual(refreshed,getLocalVersionInfo(root,{force:true}));
 clearLocalVersionInfoCache(root);
});

test('update channel checks reread package identity asynchronously and fail closed on damaged manifests',async t=>{
 const root=await fs.mkdtemp(join(tmpdir(),'update-channel93-'));
 t.after(()=>fs.rm(root,{recursive:true,force:true,maxRetries:4}));
 const destination=join(root,'target');
 const manifest=JSON.stringify({name:'agy-hakimipara',version:'5.0.0-beta.1',repository:'https://github.com/mock/project.git'});
 await fs.writeFile(join(root,'package.json'),manifest);
 assert.equal(await resolveRepoSlugAsync(root,'invalid'),'mock/project');
 assert.equal(await requireUpdateChannelAsync(root,destination,''),requireUpdateChannel(root,destination,''));
 await fs.mkdir(destination);
 await fs.writeFile(join(destination,'old-file'),'old');
 await assert.rejects(requireUpdateChannelAsync(root,destination,''),/目标目录/);
 await fs.writeFile(join(destination,'package.json'),'\uFEFF'+manifest);
 assert.equal(await isStandalonePackageAsync(destination),true);
 assert.equal(await requireUpdateChannelAsync(root,destination,''),true);
 await fs.writeFile(join(destination,'package.json'),'{');
 await assert.rejects(requireUpdateChannelAsync(root,destination,''),SyntaxError);
});

test('cold production update check performs no sync reads, including preflight and slug fallback',async t=>{
 const root=await fs.mkdtemp(join(tmpdir(),'version-route93-'));
 t.after(async()=>{clearLocalVersionInfoCache(root); await fs.rm(root,{recursive:true,force:true,maxRetries:4});});
 const pkg=JSON.stringify({name:'agy-hakimipara',version:'5.0.0-beta.1',repository:'https://github.com/mock/project.git'});
 await fs.writeFile(join(root,'package.json'),pkg);
 const calls=[];
 for(const op of ['readFileSync','existsSync','readdirSync']){
   const original=syncFs[op];
   t.mock.method(syncFs,op,function(file,...args){
     if(String(file).startsWith(root))calls.push(op);
     return original.call(this,file,...args);
   });
 }
 const fetchImpl=async url=>({ok:true,json:async()=>url.includes('/commits/')?
   {sha:'a'.repeat(40),commit:{message:'synthetic'}}:{version:'5.0.0-beta.2'}});
 const result=await checkPluginUpdate({codeRoot:root,channel:'beta',fetchImpl});
 assert.equal(result.local.version,'5.0.0-beta.1');
 assert.equal(result.remote.version,'5.0.0-beta.2');
 assert.equal(await resolveRepoSlugAsync(root,'invalid'),'mock/project');
 assert.deepEqual(calls,[]);
 await fs.writeFile(join(root,'package.json'),'{');
 await assert.rejects(checkPluginUpdate({codeRoot:root,channel:'beta',fetchImpl}),SyntaxError);
});
