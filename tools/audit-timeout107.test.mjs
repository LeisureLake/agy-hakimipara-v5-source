// Simulate an unavailable disk only in a disposable, offline bench child.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import cp from 'node:child_process';
import {syncBuiltinESMExports} from 'node:module';
import {isMainThread} from 'node:worker_threads';
import path from 'node:path';
import os from 'node:os';
import test from 'node:test';

const mode=process.env.HAKIMI_FAULT107;
const script=path.basename(process.argv[1]??'');
if(mode && script==='bench-lite86.mjs'){
  const fork=cp.fork;
  cp.fork=(file,args,opts)=>{
    assert.equal(file,path.resolve('.runtime-ts/src/bridge.js'));
    assert.equal(opts.cwd,opts.env.QQ_CAT_DATA_DIR);
    opts.execArgv.unshift('--import',import.meta.url);
    opts.env.HAKIMI_FAULT107=mode;
    return fork(file,args,opts);
  };
  syncBuiltinESMExports();
}else if(mode && script==='bridge.js' && isMainThread){
  assert.equal(process.cwd(),process.env.QQ_CAT_DATA_DIR);
  assert.match(path.basename(path.dirname(process.cwd())),/^cat-lite86-/);
  assert.equal(path.basename(process.cwd()),'r0');
  let revision=0;
  const rename=fs.renameSync, remove=fs.promises.rm;
  if(mode==='publish') fs.renameSync=function(from,to){
    if(path.basename(to)==='.hakimi-import-pending' && ++revision===2){
      assert.equal(fs.readdirSync('roles').filter(n=>n.startsWith('soak93-')).length,64);
      assert.equal(fs.readdirSync(from).filter(n=>n.endsWith('.new')).length,16);
      // This child must be terminated by the unchanged six-second watchdog.
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,11000);
    }
    return rename.call(this,from,to);
  };
  if(mode==='cleanup') fs.promises.rm=async function(dir,options){
    if(path.basename(dir).startsWith('.hakimi-import-pending.done-') && ++revision===2){
      await new Promise(resolve=>setTimeout(resolve,3200));
    }
    return remove.call(this,dir,options);
  };
}else if(!mode){
  for(const stage of ['publish','cleanup'])test('preserve the original migration timeout during '+stage,{timeout:35000},t=>{
    const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'audit107-'));
    t.after(()=>fs.rmSync(tmp,{recursive:true,force:true,maxRetries:4}));
    const res=cp.spawnSync(process.execPath,['--import',import.meta.url,'tools/bench-lite86.mjs'],{
      encoding:'utf8',timeout:30000,env:{SystemRoot:process.env.SystemRoot,HOME:tmp,USERPROFILE:tmp,TMP:tmp,TEMP:tmp,
        HAKIMI_FAULT107:stage,HAKIMI_SOAK89_SECONDS:'6',HAKIMI_MIXED93:'1',HAKIMI_SOAK89_INTERVAL:'3',
        LITE86_ROUNDS:'1',LITE86_SAMPLES:'4'}
    });
    assert.ifError(res.error);
    assert.equal(res.status,1);
    const trace=res.stderr.split(/\r?\n/).find(s=>s.startsWith('soak-failure '));
    t.diagnostic(trace??'missing failure trace');
    assert.match(res.stderr,/TimeoutError/);
    assert.ok(trace);
    const row=JSON.parse(trace.slice(13));
    assert.equal(row.stage,stage);
    assert.equal(row.watchdogFired,stage==='publish');
    if(stage==='cleanup'||process.platform==='win32'){
      assert.equal(row.stopReceived,stage==='cleanup');
      assert.equal(row.signal,stage==='publish'?'SIGTERM':null);
    }
    assert.doesNotMatch(trace,/token|Users|\.md|cat-lite|900001/i);
    if(stage==='publish')assert.match(res.stderr,/no forced termination/);
  });
}
