import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {deepseekSearch,resolveSearchApiKey} from '../.runtime-ts/src/web-search.js';

test('online discovery uses async I/O while the legacy key resolver stays synchronous',async t=>{
  const root=await fs.promises.mkdtemp(join(tmpdir(),'search125-'));
  const old=process.env.DSH_HOME;
  process.env.DSH_HOME=root;
  t.after(async()=>{
    if(old===undefined)delete process.env.DSH_HOME;else process.env.DSH_HOME=old;
    await fs.promises.rm(root,{recursive:true,force:true,maxRetries:4});
  });
  const file=join(root,'.credentials.yaml');
  const config={baseURL:'invalid',apiKeyEnv:'MOCK_PROVIDER_125_UNSET'};
  await fs.promises.writeFile(file,'refs:\n  MOCK_PROVIDER_125_UNSET: synthetic\n');
  assert.equal(resolveSearchApiKey(config).source,'dsh-credentials');
  const original=fs.readFileSync;
  let hits=0;
  t.mock.method(fs,'readFileSync',function(path,...rest){
    if(path===file)hits++;
    return original(path,...rest);
  });
  await assert.rejects(deepseekSearch('offline',config),/baseURL/);
  await fs.promises.writeFile(file,'refs: {}');
  await assert.rejects(deepseekSearch('offline',config),{code:'NO_KEY'});
  assert.equal(hits,0);
});
