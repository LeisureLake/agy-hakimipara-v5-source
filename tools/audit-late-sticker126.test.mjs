import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,rm,readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createCollectionStore} from '../.runtime-ts/src/bridge/v5-sticker-collection-store.js';
import {postSocialV2CollectSticker} from '../.runtime-ts/src/v5/sticker-delivery.js';
import {createPluginServices,stickerLearningRules} from '../.runtime-ts/src/v5/plugin-services.js';

const id='sticker-learning',key='qq:private:42';
async function fixture(t){
  const root=await mkdtemp(join(tmpdir(),'late-sticker-'));
  const service=createPluginServices(root,()=>true);
  t.after(async()=>{service.close();await rm(root,{recursive:true,force:true,maxRetries:4});});
  const manager={},settings=new Map();
  service.bindPolicies(manager,async()=>({ok:false}),settings);
  return {service,manager,settings,root};
}

test('absent sticker package and corrupt grant never restore default collection or overwrite the file',async t=>{
  const {service,manager,root}=await fixture(t);
  const dir=join(root,'plugin-services',createHash('sha256').update(id).digest('hex'));
  await mkdir(dir,{recursive:true});
  const file=join(dir,'access.json');
  await writeFile(file,'{"adopted":tru');
  await service.refresh(new Map());
  await service.refresh(new Map());
  assert.equal(stickerLearningRules(manager),null);
  assert.equal(await readFile(file,'utf8'),'{"adopted":tru');
  assert.equal(service.repeatRules(new Map()),undefined);
});

for(const stage of ['local','remote','sync'])for(const change of ['revoke','groupsOnly','off','control']){
  test('committed sticker '+stage+' / '+change+' retains scope and exactly one charge',async t=>{
    const {service,manager,settings,root}=await fixture(t);
    const filePath=join(root,'entry.mjs');
    await writeFile(filePath,'export default {}');
    await service.refresh(new Map([[id,{id,filePath,hostAccess:['policy'],fileName:'entry.mjs',version:'1'}]]));
    assert.ok((await service.setHostAccess(id,['policy'])).ok);
    const collect={enabled:true};
    const changeAccess=async()=>{
      if(change==='off')collect.enabled=false;
      if(change==='revoke')assert.ok((await service.setHostAccess(id,[])).ok);
      if(change==='groupsOnly')settings.set(id,{groupsOnly:true});
    };
    const st={stickerCollectTimes:[]},calls=[],logs=[];
    let entries=[],receipt;
    const store=createCollectionStore({
      normalizeNoteScope:x=>x,getStickerEntries:()=>entries,findSticker:(es,id)=>es.find(e=>e.id===id),
      setStickerEntries:es=>{entries=es;},saveStickerStoreSafe(){},normalizeStickerEntry:e=>e,
      syncStickerLibrary:async()=>{calls.push('sync');if(stage==='sync')await changeAccess();},
      stickerForScope:e=>e,log(){},mergeLocalStickersIntoLibrary:()=>[{id:'local'}],
      importStickerBatchAsync:async()=>{calls.push('local');await changeAccess();return {imported:[{id:'local'}]};},
    });
    const ctx={extensionManager:manager,cfg:{socialV2:{sticker:{collect}}},
      stickerEnabled:()=>true,agentTokenOk:()=>true,v2SessionAllowed:()=>true,v2ToolEnabled:()=>true,
      getSocialV2State:()=>st,saveSocialV2State(){},log:s=>logs.push(s),appendActivity:s=>logs.push(s),
      collectStickerV2:(key,opts)=>store({key,opts,collectionScope:key,cfg:{},comp:{buffer:Buffer.from('x')},
        cleanRemark:opts.remark,recordCollectionNotes:()=>calls.push('note'),assertSendAllowed(){},
        bot:{isConnected:stage!=='local',request:async()=>{
          calls.push('remote');
          if(stage==='remote')await changeAccess();
          return {status:'ok',retcode:0,data:{emoji_id:'remote'}};
        }}})};
    await postSocialV2CollectSticker({ctx,req:{headers:{'x-agent-token':'test'}},
      readBody:async()=>({key,messageId:'101',remark:'private-note'}),sendJson:data=>{receipt=data;}});
    const expected=stage==='local'?'local':'remote';
    assert.equal(receipt.ok,true);
    assert.equal(receipt.emojiId,expected);
    assert.equal(entries[0]?.collectedScope,key);
    assert.equal(st.stickerCollectTimes.length,1);
    const allowed=change==='control';
    assert.deepEqual(calls,[expected,...(stage==='sync'||(stage==='remote'&&allowed)?['sync']:[]),...(allowed?['note']:[])]);
    assert.equal(Boolean(receipt.learningSkipped),!allowed);
    assert.equal(receipt.remark,allowed?'private-note':'');
    if(!allowed){
      assert.match(receipt.note,/已收藏/);
      assert.doesNotMatch(JSON.stringify([logs,receipt]),/private-note/);
    }
  });
}
