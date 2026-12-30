import test from 'node:test';
import assert from 'node:assert/strict';
import {getStickersManage,postStickersUpdate} from '../.runtime-ts/src/v5/sticker-operations.js';
import {stickerForScope} from '../.runtime-ts/src/sticker-lib.js';
test('#359 per-session usability and explicit image publication preserve private notes',async()=>{
 let list=[{id:'one',source:'ai',pack:'collected',collectedScope:'group:123',noteScope:'group:123',localNote:'PRIVATE',desc:'PRIVATE'}];
 let result;
 const runtime={getStickerEntries:()=>list,persistStickerEntriesStrict:next=>{list=next},cfg:{},log(){},sendJson:body=>{result=body}};
 async function count(session){
   await getStickersManage({...runtime,url:new URL('https://test.invalid/api/stickers/manage?session='+session)});
   assert.equal(result.stats.enabled,1);
   return result.stats.available;
 }
 assert.equal(await count('group:123'),1);
 assert.equal(await count('group:222'),0);
 await postStickersUpdate({...runtime,readBody:async()=>({id:'one',makePublic:true})});
 assert.equal(result.ok,true);
 assert.equal(await count('group:222'),1);
 assert.equal(stickerForScope(list[0],'group:123').localNote,'PRIVATE');
 assert.ok(!JSON.stringify(stickerForScope(list[0],'group:222')).includes('PRIVATE'));
});
