import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createMusicClient} from '../.runtime-ts/src/music-client.js';

test('optional music settings preserve separate legacy preferences and exports',async t=>{
  const dataDir=await mkdtemp(join(tmpdir(),'settings124-'));
  t.after(()=>rm(dataDir,{recursive:true,force:true,maxRetries:4}));
  await mkdir(join(dataDir,'state'));
  await writeFile(join(dataDir,'state','ncm-together.json'),'{}');
  const client=createMusicClient({dataDir,fetchImpl:async()=>{throw Error('offline')}});
  assert.equal(client.loadCredentials().updatedAt,0);
  client.saveCredentials({qqMusicCookie:'demo=sample'});
  client.saveCredentials({neteaseCookie:''});
  const old=createMusicClient({dataDir}).loadCredentials();
  assert.ok(old.updatedAt>0);
  assert.equal(old.qqMusicCookie,'demo=sample');
});
