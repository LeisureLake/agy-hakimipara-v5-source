import assert from 'node:assert/strict';
import fs from 'node:fs';
import {mkdtemp,rm,utimes,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {createOneBotDiscoveryTools} from '../.runtime-ts/src/onebot/presets-and-local-discovery.js';

const {inspectLocalOneBotConfigFile,discoverLocalOneBotConfig}=createOneBotDiscoveryTools({});

async function fixture(t) {
  const root=await mkdtemp(join(tmpdir(),'onebot102-'));
  t.after(()=>rm(root,{recursive:true,force:true,maxRetries:3}));
  return root;
}

test('OneBot empty path contents retain the diagnostic with one enumeration',async t=>{
  const dir=await fixture(t);
  const expected=inspectLocalOneBotConfigFile(dir);
  assert.equal(expected.ok,false);
  const spy=t.mock.method(fs,'readdirSync');
  assert.deepEqual(await discoverLocalOneBotConfig(dir),expected);
  assert.equal(spy.mock.calls.filter(c=>c.arguments[0]===dir).length,1);
});

test('OneBot invalid and unconfigured files are read once and newest disabled config wins',async t=>{
  const dir=await fixture(t);
  const files=['onebot_old.json','onebot_recent.json','onebot_broken.json'].map(file=>join(dir,file));
  const disabled=JSON.stringify({network:{websocketServers:[],httpServers:[]}});
  for(const [index,file] of files.entries()) {
    await writeFile(file,index===2?'{':disabled);
    const ts=1700000000+index*60;
    await utimes(file,ts,ts);
  }
  const expected=inspectLocalOneBotConfigFile(dir);
  assert.equal(expected.ok,false);
  assert.equal(expected.fileName,'onebot_recent.json');
  assert.match(expected.error,/尚未启用/);
  const spy=t.mock.method(fs,'readFileSync');
  assert.deepEqual(await discoverLocalOneBotConfig(dir),expected);
  for (const file of files) assert.equal(spy.mock.calls.filter(c=>c.arguments[0]===file).length,1);
});
