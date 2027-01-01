import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {prepareUpgrade,verifyUpgrade,recoverUpgrade,upgradePreflight} from '../.runtime-ts/src/v5/upgrade-assistant.js';

async function fixture(t){
  const base=await fs.mkdtemp(join(tmpdir(),'upgrade127-'));
  t.after(()=>fs.rm(base,{recursive:true,force:true,maxRetries:4}));
  const root=join(base,'source'),code=join(base,'package');
  await fs.mkdir(root);
  await fs.mkdir(code);
  await fs.writeFile(join(root,'config.json'),'{"unknown":1}');
  await fs.writeFile(join(code,'package.json'),'{"name":"agy-hakimipara","version":"4.9.10"}');
  return {base,root,code};
}

test('legacy root and workspace data stay byte-for-byte recoverable and never enter a portable candidate',async t=>{
  const {base,root,code}=await fixture(t);
  const names=['memory.sqlite','memory.sqlite-wal','cat-workspace/.agents/plugins/example.mjs','audio/voice.ogg'];
  for(const name of names){
    await fs.mkdir(join(root,name,'..'),{recursive:true});
    await fs.writeFile(join(root,name),'sensitive-'+name);
  }
  const result=await prepareUpgrade(root,code);
  assert.equal(result.rollbackOnly,names.length);
  assert.equal((await verifyUpgrade(root,result.receipt)).verified,1);
  assert.doesNotMatch(JSON.stringify(result),/sensitive|example.mjs/);
  const recovered=await recoverUpgrade(root,result.receipt);
  for(const name of names){
    assert.equal(await fs.readFile(join(base,recovered.recovered,name),'utf8'),'sensitive-'+name);
    await assert.rejects(fs.stat(join(base,result.candidate,name)),{code:'ENOENT'});
  }
  await fs.writeFile(join(base,result.candidate,'memory.sqlite'),'unexpected');
  await assert.rejects(verifyUpgrade(root,result.receipt));
  await fs.writeFile(join(base,result.receipt.split(':')[0],'original',names[2]),'tampered');
  await assert.rejects(recoverUpgrade(root,result.receipt));
});

test('linked workspace and hardlinked legacy DB are rejected before copying',async t=>{
  const {base,root,code}=await fixture(t);
  const target=join(base,'other');
  await fs.mkdir(target);
  await fs.symlink(target,join(root,'cat-workspace'),'junction');
  assert.equal((await upgradePreflight(root,code)).reason,'link');
  await fs.unlink(join(root,'cat-workspace'));
  await fs.link(join(root,'config.json'),join(root,'memory.sqlite'));
  assert.equal((await upgradePreflight(root,code)).reason,'link');
});

test('orphan WAL and active rollback journals cannot be treated as complete legacy backups',async t=>{
  const {root,code}=await fixture(t);
  await fs.writeFile(join(root,'memory.sqlite-wal'),'orphan');
  await assert.rejects(prepareUpgrade(root,code),{reason:'invalid'});
  await fs.writeFile(join(root,'memory.sqlite'),'database');
  await fs.writeFile(join(root,'memory.sqlite-journal'),'busy');
  await assert.rejects(prepareUpgrade(root,code),{reason:'locked'});
});

test('offline recovery preserves explicit access records without activating extensions in the candidate',async t=>{
  const {base,root,code}=await fixture(t);
  const policy='state/plugin-services/'+ 'a'.repeat(64)+'/access.json';
  const original={
    [policy]:{adopted:true,granted:['policy'],fingerprint:'legacy-fingerprint'},
    'state/extensions-config.json':{example:{token:'local-only',groupOverrides:[1]}},
    'state/owner-control.json':{policy:{enabled:true,version:'old'},memories:[]},
    'config.json':{unknown:{data:[1,'old']},apiKey:'local-only',socialV2:{context:{privateReadGroupMemory:true}}},
  };
  for(const [name,body] of Object.entries(original)){
    await fs.mkdir(join(root,name,'..'),{recursive:true});
    await fs.writeFile(join(root,name),JSON.stringify(body));
  }
  const read=async(dir,name)=>JSON.parse(await fs.readFile(join(base,dir,name),'utf8'));
  const {candidate,receipt}=await prepareUpgrade(root,code);
  await assert.rejects(fs.stat(join(base,candidate,policy)),{code:'ENOENT'});
  assert.equal((await read(candidate,'state/owner-control.json')).policy.enabled,false);
  assert.equal((await read(candidate,'state/extensions-config.json')).example.token,'');
  const config=await read(candidate,'config.json');
  assert.deepEqual(config.unknown,original['config.json'].unknown);
  assert.equal(config.apiKey,'');
  assert.equal(config.socialV2.context.privateReadGroupMemory,false);
  const {recovered}=await recoverUpgrade(root,receipt);
  for(const [name,body] of Object.entries(original))assert.deepEqual(await read(recovered,name),body);
});
