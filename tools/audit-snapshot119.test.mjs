import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createImageCache} from '../.runtime-ts/src/bridge/v5-snapshot-images.js';

const group='qq:group:1191', other='qq:group:1192';
const images=names=>[...names].map(name=>({kind:'image',url:'https://example.invalid/'+name}));
async function fixture(t, media) {
  const dir=await mkdtemp(join(tmpdir(),'snapshot119-'));
  t.after(()=>rm(dir,{recursive:true,force:true,maxRetries:4}));
  const reads=[], fetches=[], pendingFactCheckByKey=new Map();
  const cache=createImageCache({
    STATE_DIR:dir, pendingFactCheckByKey,
    findMessageMedia(key,ref) {
      reads.push([key,ref]);
      return images(media[ref]);
    },
    async fetchMediaData(items,{sessionKey,onImage}) {
      const result=[];
      for(const item of items) {
        const label=sessionKey+'/'+item.url.split('/').at(-1);
        fetches.push(label);
        const row={mimeType:'image/png',data:Buffer.from(label).toString('base64')};
        result.push(row);
        await onImage(row);
      }
      return result;
    },
  });
  return {
    reads,fetches,pendingFactCheckByKey,
    warm:(ref,key=group)=>cache.warmIncomingMediaForWake(key,ref,images(media[ref])),
    snapshot:(ids,maxImages=2,key=group)=>cache.preCacheWakeSnapshotImages(key,{
      messages:ids.map(messageId=>({messageId,seq:messageId+100})),
    },{maxImages}),
  };
}
const describe=rows=>Promise.all(rows.map(async row=>[row.messageId,await readFile(row.filePath,'utf8')]));

test('#358 duplicate direct and quoted A leaves room for older B and reuses the warm result',async t=>{
  const f=await fixture(t,{1:'B',2:'AA'});
  const warm=f.warm(2);
  await warm.done;
  const rows=await f.snapshot([1,2]);
  assert.deepEqual(await describe(rows),[[2,group+'/A'],[1,group+'/B']]);
  assert.deepEqual(f.fetches,[group+'/A',group+'/B']);
});

test('#358 concurrent warms preserve both message identities and reuse one fetch for either ref',async t=>{
  const f=await fixture(t,{10:'A',11:'A',12:'A'});
  const first=f.warm(10), second=f.warm(11);
  await Promise.all([first.done,second.done]);
  assert.deepEqual(await describe(first.ready),[[10,group+'/A']]);
  assert.deepEqual(await describe(second.ready),[[11,group+'/A']]);
  for(const ref of [10,11])assert.deepEqual(await describe(await f.snapshot([ref])),[[ref,group+'/A']]);
  assert.deepEqual(f.fetches,[group+'/A']);
  await f.snapshot([12]);
  assert.equal(f.fetches.length,2,'an unrelated later message cannot use URL alone as proof of reuse');
});

test('#358 overlapping image lists spend the budget only on distinct sources in newest-first order',async t=>{
  const f=await fixture(t,{1:'BC',2:'AB'});
  const rows=await f.snapshot([1,2],3);
  assert.deepEqual(await describe(rows),[[2,group+'/A'],[2,group+'/B'],[1,group+'/C']]);
  assert.deepEqual([...f.fetches].sort(),['A','B','C'].map(name=>group+'/'+name));
});

test('#358 fact-check lock filters before deduplication and same refs in another group stay isolated',async t=>{
  const f=await fixture(t,{1:'A',2:'AB'});
  f.pendingFactCheckByKey.set(group,{at:Date.now(),targetMessageRefs:[101]});
  const first=f.warm(1),second=f.warm(1,other);
  await Promise.all([first.done,second.done]);
  assert.deepEqual(await describe(await f.snapshot([1,2])),[[1,group+'/A']]);
  assert.deepEqual(f.reads,[[group,'1']]);
  assert.deepEqual(await describe(await f.snapshot([1],2,other)),[[1,other+'/A']]);
  assert.deepEqual([...f.fetches].sort(),[group+'/A',other+'/A']);
});
