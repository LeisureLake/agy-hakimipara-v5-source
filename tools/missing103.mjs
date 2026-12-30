// Differential diagnosis only. Launches the unmodified, offline mixed benchmark in new temp roots.
import assert from 'node:assert/strict';
import cp from 'node:child_process';
import fs from 'node:fs';
import {syncBuiltinESMExports} from 'node:module';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {isMainThread} from 'node:worker_threads';

const files={'role-inject.json':{},'wechat-id-map.json':{entries:{}},'hakimi-heart.json':{sessions:{}}};
const sites={
  'bridge/bootstrap-fs-and-lock.js':78,
  'bridge/v5-contacts-cache.js':146,
  'whale/id-store-and-config.js':927,
  'bridge/social-v2-wake-and-role-helpers.js':135,
  'memory/hakimi-heart-core.js':324
};
const bench=fileURLToPath(new URL('./bench-lite86.mjs',import.meta.url));
const bridge=fileURLToPath(new URL('../.runtime-ts/src/bridge.js',import.meta.url));

function instrument(){
  assert.equal(process.argv[1],bridge);
  const cwd=process.cwd();
  assert.equal(cwd,process.env.QQ_CAT_DATA_DIR);
  assert.equal(path.basename(cwd),'r0');
  assert.match(path.basename(path.dirname(cwd)),/^cat-lite86-/);
  if(process.env.SEED103==='present'){
    fs.mkdirSync(path.join(cwd,'state'),{recursive:true});
    for(const [file,data] of Object.entries(files)){
      fs.writeFileSync(path.join(cwd,'state',file),JSON.stringify(data),{flag:'wx'});
    }
  }
  const counts={};
  let seq=0;
  process.on('message',key=>{if(key==='reset')seq++});
  for(const op of ['statSync','readFileSync']){
    const original=fs[op];
    fs[op]=function(target,...args){
      try{return original.call(this,target,...args)}
      catch(e){
        if(seq&&e.code==='ENOENT'&&typeof target==='string'){
          const stack=(e.stack||'').split('\n').filter(line=>line.includes('/src/'));
          const src=stack[0]?.split('/src/')[1]?.split(':')[0];
          if(Object.hasOwn(sites,src)){
            const file=path.basename(target);
            const tag=Object.hasOwn(files,file)||file==='heart-v1.json'?file:'other';
            const caller=stack[1]?.split('/src/')[1]?.split(':')[0];
            const identity=sites[src]!==78?'':caller==='bridge/v5-bridge-bootstrap.js'?' identity':' unknown';
            const key=[seq,sites[src],op,tag].join(' ')+identity;
            counts[key]=(counts[key]||0)+1;
          }
        }
        throw e;
      }
    };
  }
  process.on('exit',()=>fs.writeFileSync(process.env.REPORT103,JSON.stringify(counts),{flag:'wx'}));
}

function attach(){
  const fork=cp.fork;
  cp.fork=function(module,args,opts){
    assert.equal(module,bridge);
    opts.execArgv.push('--import',import.meta.url);
    opts.env.SEED103=process.env.SEED103;
    opts.env.REPORT103=process.env.REPORT103;
    return fork(module,args,opts);
  };
  syncBuiltinESMExports();
}

function probe(mode){
  const scratch=fs.mkdtempSync(path.join(os.tmpdir(),'missing103-'));
  const report=path.join(scratch,'counts.json');
  try{
    const output=cp.execFileSync(process.execPath,['--import',import.meta.url,bench],{encoding:'utf8',
      env:{...process.env,SEED103:mode,REPORT103:report,HAKIMI_IO_PROFILE:'',HAKIMI_SOAK89_STOP:'',
        HAKIMI_SOAK89_SECONDS:'10',HAKIMI_SOAK89_INTERVAL:'5',HAKIMI_MIXED93:'1',HAKIMI_RECOVERY101:'1',
        HAKIMI_IDLE91:'0',LITE86_SAMPLES:'4',LITE86_ROUNDS:'1'}});
    const rows=output.trim().split(/\r?\n/).map(line=>JSON.parse(line));
    assert.equal(rows.at(-1).event,'complete');
    const counts=JSON.parse(fs.readFileSync(report,'utf8'));
    console.log(JSON.stringify({mode,windows:rows.at(-1).samples,counts}));
    return counts;
  }finally{fs.rmSync(scratch,{recursive:true,force:true,maxRetries:3})}
}

if(isMainThread){
  if(process.argv[1]===bench)attach();
  else if(process.argv[1]===bridge)instrument();
  else if(process.argv[1]===fileURLToPath(import.meta.url)){
    const absent=probe('absent');
    const present=probe('present');
    for(const id of Object.values(sites)){
      assert.ok(Object.keys(absent).some(key=>key.split(' ')[1]===String(id)),'missing observation '+id);
    }
    assert.deepEqual(present,{});
  }
}
