import test from 'node:test';
import assert from 'node:assert/strict';
import { postStickersAutoTag } from '../.runtime-ts/src/v5/sticker-official-packs.js';
import { postStickersBatchAction, postStickersUpdate, postStickersDedupScan, getStickersManage } from '../.runtime-ts/src/v5/sticker-operations.js';
import { stickerForScope, normalizeStickerEntry } from '../.runtime-ts/src/sticker-lib.js';

function fixture(entries) {
  let result;
  const input = {
    cfg:{}, ctx:{}, getStickerEntries:()=>entries,
    persistStickerEntriesStrict:next=>{entries=next}, removeUserLocalFile:()=>true,
    log(){}, sendJson:body=>{result=body},
  };
  return {input, async run(handler,body={}) {
    result=undefined;
    await handler({...input,readBody:async()=>body});
    return result;
  }};
}

test('#359 vision uses normalized frames only on explicit public QQ selection and ignores private context',async()=>{
  const id='3495867731_0_0_0_abc';
  const entries=[{id,localNote:id,lastContext:'PRIVATE'}, {id:'secret',noteScope:'private:11'},
    {id:'scoped',collectedScope:'group:1'}, {id:'off',disabled:true}, {id:'unselected'}];
  const {input,run}=fixture(entries.map(e=>({...e,source:'qq'})));
  const seen=[];
  input.readStickerImageBuffer=async e=>{seen.push(e.id);return {buffer:Buffer.from('GIF89a12345678')}};
  input.ctx.toModelMedia=async(buf,mime)=>({ok:mime==='image/gif',buffer:Buffer.from('frames'),mimeType:'image/png'});
  let payload;
  input.ctx.semanticAux={describeImageWithLlm:async args=>{payload=args;return '开心大笑'}};
  assert.equal((await run(postStickersAutoTag,{vision:true})).ok,false);
  assert.equal((await run(postStickersAutoTag,{vision:true,ids:entries.slice(0,4).map(e=>e.id)})).updatedCount,1);
  assert.deepEqual(seen,[id]);
  assert.equal(Buffer.from(payload.base64Data,'base64').toString(),'frames');
  assert.ok(!JSON.stringify(payload).includes('PRIVATE'));
  assert.equal(input.getStickerEntries()[0].localNote,'开心大笑');
  await run(postStickersAutoTag);
  assert.deepEqual(seen,[id]);
});

test('#359 dedup protects other scopes, merges exact local counts, distinguishes hiding, requires single restore',async()=>{
  const {input,run}=fixture([{id:'a'},{id:'b'},{id:'local:c',builtin:false,source:'manual',useCount:9,localNote:'cat'},
    {id:'private',noteScope:'private:3',localNote:'PRIVATE'}].map(e=>({source:'qq',md5:'ABC',...e})));
  const result=await run(postStickersDedupScan,{dryRun:false});
  assert.equal(result.hiddenCount,1);
  assert.equal(result.removedFiles,1);
  const [keep,hidden,privateItem]=input.getStickerEntries();
  assert.equal(keep.useCount,9);
  assert.equal(keep.localNote,'cat');
  assert.equal(privateItem.localNote,'PRIVATE');
  assert.equal(normalizeStickerEntry(hidden).hiddenReason,'dedup');
  assert.equal((await run(postStickersBatchAction,{action:'enable',ids:['b']})).protectedCount,1);
  assert.equal((await run(postStickersUpdate,{id:'b',disabled:false})).ok,false);
  assert.equal((await run(postStickersUpdate,{id:'b',disabled:false,restoreHidden:true})).sticker.hiddenReason,undefined);
  assert.equal((await run(postStickersBatchAction,{action:'delete',ids:['b']})).hiddenCount,1);
  assert.equal(input.getStickerEntries()[1].hiddenReason,'deleted');
});

test('#359 batch publishing and counts preserve private notes and quarantine',async()=>{
  const {input,run}=fixture([{id:'a',collectedScope:'group:1',localNote:'PRIVATE'},{id:'b',collectedScope:'invalid:unknown'}]);
  input.url=new URL('https://example.invalid/?status=unknown');
  const before=await run(getStickersManage);
  assert.equal(before.stats.globalEnabled,0);
  assert.equal(before.total,1);
  assert.equal((await run(postStickersBatchAction,{action:'makePublic',ids:['a','b']})).changedCount,1);
  assert.equal((await run(getStickersManage)).stats.globalEnabled,1);
  assert.equal(stickerForScope(input.getStickerEntries()[0],'group:2').localNote,'');
});
