import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { runSystemDoctor } from '../.runtime-ts/src/doctor.js';
import { createSoulMarketRoutes } from '../.runtime-ts/src/routes/soul-market-routes.js';

async function fixture(t) {
  const root = await fs.mkdtemp(join(tmpdir(),'isolated77-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true,maxRetries:3}));
  return root;
}

test('parallel offline reports use separate probes and retain BOM config and active lock',async t=>{
  const rootDir = await fixture(t);
  const state = join(rootDir,'state');
  await fs.mkdir(state);
  await fs.writeFile(join(state,'bridge.lock'),String(process.pid));
  const cfg = {consolePort:3333,agy:{backendMode:'openai-compat'},onebot:{mode:'fixture-mode'}};
  await fs.writeFile(join(rootDir,'config.json'),'\uFEFF'+JSON.stringify(cfg));
  const options={rootDir,homeDir:rootDir,boundBridgePort:3334,skipNetworkProbes:true,
    engineReadyOverride:true,ffmpegBin:process.execPath,fetchImpl:()=>assert.fail('offline')};
  const reports=await Promise.all([true,false,true,false].map(onebotConnected=>
    runSystemDoctor({...options,onebotConnected})));
  for(const [i,report] of reports.entries()) {
    const check=id=>report.checks.find(c=>c.id===id);
    assert.equal(check('node_sqlite').status,'ok');
    assert.ok(check('node_sqlite').detail.includes('PID='+process.pid));
    assert.equal(check('console_port').status,'warn');
    assert.equal(check('onebot_napcat').status,i%2?'fail':'ok');
    assert.match(check('onebot_napcat').detail,/fixture-mode/);
    assert.equal(check('antigravity_engine').status,'ok');
  }
  assert.deepEqual(await fs.readdir(state),['bridge.lock']);
});

async function market(t) {
  const ROOT = await fixture(t);
  const roleFilePath=name=>join(ROOT,name+'.md');
  await fs.writeFile(roleFilePath('sample'),'original');
  const ctx={ROOT,roleFilePath,validateRoleName:n=>n,validateRoleContent:s=>s,
    readRoleContent:()=> 'original', roleCoCreateLlmFn: t.mock.fn(()=> 'not JSON')};
  const handle=createSoulMarketRoutes(ctx);
  async function post(body,route='co-create',headers={}) {
    const url=new URL('/api/roles/'+route,'http://localhost');
    let result;
    assert.equal(await handle({method:'POST',headers},{},url,{
      readBody:async()=>body, sendJson:(data,status=200)=>{result={data,status};}
    }),true);
    return result;
  }
  return {ctx,post};
}

test('preflight rejects stale role revisions and missing cards without model work',async t=>{
  const {ctx,post}=await market(t);
  const conflict=await post({prompt:'edit',roleName:'sample',mode:'revise',saveNow:true,expectedSha256:'deadbeef'});
  assert.equal(conflict.status,409);
  assert.equal(conflict.data.code,'ERR_ROLE_SHA256_MISMATCH');
  assert.match(conflict.data.currentSha256,/^[0-9a-f]{64}$/);
  for(const route of ['share-inspect','export-submission-pack','sync-self-ref']) {
    assert.equal((await post({name:'missing',role:'missing'},route)).status,404);
  }
  assert.equal((await post({},'co-create',{'x-agent-call':'1'})).status,403);
  assert.equal(ctx.roleCoCreateLlmFn.mock.callCount(),0);
});

test('offline draft and invalid model output preserve fallback and never persist preview',async t=>{
  const {ctx,post}=await market(t);
  for (const offlineTemplateOnly of [true,false]) {
    const {data,status}=await post({prompt:'brief',roleName:'sample',mode:'revise',offlineTemplateOnly});
    assert.equal(status,200,JSON.stringify(data));
    assert.equal(data.engine,'local-template');
    assert.equal(data.mode,'revise');
    assert.equal(data.saved,false);
    assert.equal(await fs.readFile(ctx.roleFilePath('sample'),'utf8'),'original');
  }
  assert.equal(ctx.roleCoCreateLlmFn.mock.callCount(),1);
});
