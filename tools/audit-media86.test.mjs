import test from 'node:test';
import assert from 'node:assert/strict';
import {feedImages} from '../.runtime-ts/src/v5/qzone-content.js';
import {classifyWakeVision} from '../.runtime-ts/src/async-vision-backfill.js';
test('qzone UI assets are not feed images',()=>{
 const pic='https://qpic.cn/shared/photo.jpg';
 assert.deepEqual(feedImages({pics:['https://qzonestyle.gtimg.cn/qzone_v6/img/placeholder.png',pic]}).imageUrls,[pic]);
});
test('explicit image questions need an image',()=>{
 for(const text of ['你看得见吗','识别一下','这张图']){
 const check=hasMedia=>classifyWakeVision({isGroup:true,wakeReason:'atMention',unreadMessages:[{text,hasMedia}]}).explicit;
 assert.equal(check(true),true); assert.equal(check(false),false);
 }
});

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {executeExternalChatTurn,extractPreCachedImagesFromPrompt} from '../.runtime-ts/src/external-chat-backend.js';
import {recordWechatCatchReply,evaluateWechatGroupFollowup,collectWechatSelfAliases} from '../.runtime-ts/src/whale/parity-helpers.js';
test('WeChat reply window and configured aliases stay independent of group style',()=>{
 const st={};
 recordWechatCatchReply(st,'u',1);
 const check=nowMs=>evaluateWechatGroupFollowup(st,'u',{text:'然后呢',nowMs}).isFollowup;
 assert.equal(check(1000),true);
 assert.equal(check(200001),false);
 assert.ok([...collectWechatSelfAliases({selfName:'小猫,阿米',wakeKeywords:['团团']})].includes('团团'));
});
for(const provider of ['openai-compat','gemini-api']){
 test(provider+' rechecks staged media after inline lookup',async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'v86-'));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const folder=path.join(root,'media-cache');
 fs.mkdirSync(folder);
 const files=['a.png','b.png'].map(f=>path.join(folder,f));
 const key='qq:group:808',calls=[];
 const snap={key,preCachedImages:files.map((filePath,i)=>({filePath,messageId:String(i+1)}))};
 await executeExternalChatTurn({provider,sessionKey:key,stateDir:root,promptText:'【本次消息快照】\n'+JSON.stringify(snap),
 extCfg:{openaiApiKey:'test',geminiApiKey:'test',visionEnabled:true},enableBuiltinTools:false,
 fetchImpl:async(url,init)=>{
  calls.push(init.body);
  const text=calls.length===1?'<lookup type="memory" query="test"/>':'<cat-reply>好的</cat-reply>';
  return Response.json({choices:[{message:{role:'assistant',content:text},finish_reason:'stop'}],candidates:[{content:{role:'model',parts:[{text}]},finishReason:'STOP'}]});
 },
 onInlineHostLookup:async()=>{
  for(const f of files)fs.writeFileSync(f,Buffer.from('89504e470d0a1a0a0000000d4948445200000001','hex'));
  return {handled:true,continuationPrompt:'<lookup-result type="memory">test</lookup-result>'};
 }});
 assert.deepEqual(extractPreCachedImagesFromPrompt('【本次消息快照】\n'+JSON.stringify(snap),{stateDir:root,sessionKey:'qq:group:809'}),[]);
 assert.equal(calls.length,2);
 assert.doesNotMatch(calls[0],/iVBOR/);
 assert.equal((calls[1].match(/iVBOR/g)||[]).length,2);
 });
}

import {loadTurnImages} from '../.runtime-ts/src/v5/external-history.js';
test('staged vision does not read through a different session or continue a cancelled job',async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'media86-'));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const folder=path.join(root,'media-cache');fs.mkdirSync(folder);
 const filePath=path.join(folder,'p.png');
 fs.writeFileSync(filePath,Buffer.from('89504e470d0a1a0a0000000d4948445200000001','hex'));
 const sessionKey='wechat:group:11',base={sessionKey,stateDir:root};
 const prompt='【本次消息快照】\n'+JSON.stringify({sessionKey,preCachedImages:[{filePath}]});
 assert.deepEqual(await loadTurnImages(prompt,{...base,sessionKey:'qq:group:11'}),[]);
 await assert.rejects(loadTurnImages(prompt,{...base,signal:AbortSignal.abort()}),{name:'AbortError'});
 assert.equal((await loadTurnImages(prompt,base)).length,1);
});
