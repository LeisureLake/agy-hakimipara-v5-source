import assert from 'node:assert/strict';
import {test} from 'node:test';
import {scan,compare} from './check-quality78.mjs';
import {normalizeSlangScope} from '../.runtime-ts/src/v5/slang-scope.js';
import {normalizeNoteScope} from '../.runtime-ts/src/v5/sticker-records.js';
import {normalizeTrpgConfig} from '../.runtime-ts/src/v5/trpg-dice-services.js';
import {normalizeFactCheckConfig} from '../.runtime-ts/src/fact-check.js';
import {normalizeTabletopConfig} from '../.runtime-ts/src/tabletop-games.js';
import {probeAudio,processAudioVolume} from '../.runtime-ts/src/voice-core.js';

test('all allowlist consumers retain prefix aliases, deduplication and deny invalid nonempty input',()=>{
  for(const parse of [normalizeFactCheckConfig,normalizeTrpgConfig,normalizeTabletopConfig]){
    for(const [allowGroups,expected] of [
      [[],[]],['qq:group:1234, 1234；wechat:group:7890',['1234','7890']],
      [['nonsense'],['__invalid_none__']],[['1234','bad'],['1234']],
    ])assert.deepEqual(parse({allowGroups}).allowGroups,expected);
    const ids=Array.from({length:103},(_,i)=>String(10000+i));
    assert.deepEqual(parse({allowGroups:ids}).allowGroups,ids.slice(0,100));
  }
});

test('legacy private scopes cannot become global or cross channels',()=>{
  for(const parse of [normalizeSlangScope,normalizeNoteScope]){
    for(const kind of ['group','private']){
      for(const prefix of ['','invalid:']){
        assert.equal(parse(prefix+'qq:'+kind+':00123'),kind+':123');
        assert.equal(parse(prefix+'wechat:'+kind+':00123'),'wechat:'+kind+':123');
      }
      for(const id of ['0','-1','user','9007199254740992'])
        assert.match(parse('qq:'+kind+':'+id),/^invalid:/);
    }
  }
});

test('new medium functions and alias-based blocking calls cannot hide behind existing file peaks',()=>{
  const unit='function run(x:number){'+'if(x) x--;'.repeat(30)+'return x;}';
  const base=scan([['a.ts',unit]]);
  const next=scan([['a.ts',unit+'function more(){'+'if(true) return;'.repeat(15)+'}'],
    ['b.ts',"import {readFileSync as load} from 'node:fs'; async function read(p:any){return load(p)}"]]);
  const errors=compare(next,{files:base.files,duplicates:{}});
  assert.deepEqual(new Set(errors.map(e=>e.metric)),new Set(['medium','excess','any','io','asyncIO']));
});

test('duplicate implementations fail even across formatting and comments',()=>{
  const body='const result=[];'+'result.push(12345);'.repeat(24)+'return result;';
  const next=scan([['a.ts','function a(){'+body+'}'],['b.ts','function b(){ /* test */ '+body.replaceAll(';',';\n')+'}']]);
  const errors=compare(next,{files:next.files,duplicates:{}});
  assert.equal(errors.length,2);
  assert.ok(errors.every(e=>e.metric==='duplicate body'));
});

test('voice cancellation and unavailable probe do not need external services',async()=>{
  const signal=AbortSignal.abort();
  const result=await probeAudio('missing.wav',{signal});
  assert.equal(result.aborted,true);
  await assert.rejects(processAudioVolume('missing.wav',{signal,volume:0.5}),{name:'AbortError'});
  const missing=await probeAudio('missing.wav',{ffprobePath:'missing-ffprobe-78-fixture',timeoutMs:1500});
  assert.equal(missing.ok,false);
  assert.match(missing.reason,/ffprobe/);
});
