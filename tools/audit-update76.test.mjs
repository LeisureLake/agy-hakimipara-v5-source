import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { MINIMAL_CORE_VERIFY_FILES } from '../.runtime-ts/src/install-manifest.js';
import { tryIncrementalPatchToStaging } from '../.runtime-ts/src/v5/update-incremental.js';
import { loadFromDir } from '../.runtime-ts/src/v5/plugin-registry.js';

function sandbox(t) {
  const root = fs.mkdtempSync(join(tmpdir(),'updates76-'));
  t.after(() => fs.rmSync(root,{recursive:true,force:true,maxRetries:3}));
  return root;
}

test('failed incremental update waits for a slow writer before removing staging', async t => {
  const tmpBase=sandbox(t);
  const baseDir=join(tmpBase,'base');
  for(const parts of MINIMAL_CORE_VERIFY_FILES) {
    const f=join(baseDir,...parts);
    fs.mkdirSync(dirname(f),{recursive:true});
    fs.writeFileSync(f,'old');
  }
  fs.writeFileSync(join(baseDir,'package.json'),'{"version":"2.0.0"}');
  const stage=join(tmpBase,'staging-incremental');
  let slowDone=false, downloads=0;
  const write = fs.promises.writeFile;
  t.mock.method(fs.promises,'writeFile',async (file,...args)=>{
    if(file===join(stage,'src','test.js')) throw Object.assign(new Error('full'),{code:'ENOSPC'});
    return write(file,...args);
  });
  const fetchImpl=async url=>{
    if(url.includes('/compare/')) return Response.json({status:'ahead',files:[{filename:'src/test.js',status:'added'}]});
    downloads++;
    if(url.endsWith('test.js')) return new Response('export default 1;');
    await new Promise(resolve=>setTimeout(resolve,80));
    slowDone=true;
    return new Response('{"version":"2.0.1"}');
  };
  const result=await tryIncrementalPatchToStaging({
    slug:'fixture/fixture',baseDir,baseSha:'1'.repeat(40),headSha:'2'.repeat(40),tmpBase,fetchImpl
  },['package.json','src','public','sidecars']);
  const finishedAtReturn=slowDone;
  await new Promise(resolve=>setTimeout(resolve,150));
  assert.equal(result,null);
  assert.equal(downloads,2);
  assert.equal(fs.existsSync(stage),false);
  assert.equal(finishedAtReturn,true);
  assert.equal(fs.readFileSync(join(baseDir,'package.json'),'utf8'),'{"version":"2.0.0"}');
});

test('plugin scan respects allowed names, disabled plugins and missing directories',async t=>{
  const root=sandbox(t);
  const entries=new Map();
  for(const name of ['alpha','beta','gamma']) {
    fs.writeFileSync(join(root,name+'.mjs'),"export default {id:'"+name+"', name:'"+name+"'};");
  }
  const result=await loadFromDir(entries,root,['alpha'],['beta.mjs','alpha.mjs']);
  assert.deepEqual(result.map(r=>r.id),['alpha','beta']);
  assert.deepEqual([...entries.keys()],['beta']);
  assert.deepEqual(await loadFromDir(entries,join(root,'absent')),[]);
  assert.equal(entries.size,0);
});
