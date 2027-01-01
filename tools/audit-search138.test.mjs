import assert from 'node:assert/strict';
import {test} from 'node:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createReverseImageSearch} from '../.runtime-ts/src/bridge/reverse-image-search.js';
import {searchSerpApiLens} from '../.runtime-ts/src/serpapi-lens.js';

const buffer=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
test('#394 each cache hit sends exactly one new reply; cooldown starts after slow download',async t=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'mock138-'));
  const file=path.join(dir,'reverse-image-search.json');
  await fs.writeFile(file,JSON.stringify({enabled:true,engine:'lens',prewarmEnabled:false,allowPublicUpload:true}));
  const sent=[],bot={};
  let clock=0,id=1,count=0,extra=0;
  const search=createReverseImageSearch({stateDir:dir,getCfg:()=>({}),getBot:()=>bot,getSelfUserId:()=>'88',getSocialV2:()=>({}),
    ignoredSender:()=>false,isOwnerUser:()=>true,isSessionAllowedInCurrentMode:()=>true,isGroupMutedNow:()=>false,
    now:()=>clock,extractMediaFromSegments:()=>[{kind:'image'}],fetchOneBotImage:async()=>{
      if(!clock)clock+=11000;
      return {buffer:Buffer.concat([buffer,Buffer.from([extra])])};
    },sendToQQ:async(key,text)=>sent.push(text),lens:async()=>'https://example.org/art/'+(++count)});
  t.after(async()=>{await search.close();await fs.unlink(file);await fs.rmdir(dir);});
  await search.ready;
  async function send(){
    const before=sent.length;
    await search.start({kind:'private',id:'4',ticket:{liveOneBot:true},prep:{key:'qq:private:4',isOwner:true,incomingChannel:'qq'},
      event:{post_type:'message',message_type:'private',message_id:id++,self_id:'88',user_id:'4',
        message:[{type:'text',data:{text:'/搜图'}},{type:'image',data:{file:'mock.png'}}]}});
    assert.equal(sent.length,before+1);
    return sent[before];
  }
  assert.equal(await send(),'https://example.org/art/1');
  clock+=200;
  assert.equal(await send(),'https://example.org/art/1');
  extra++;
  assert.match(await send(),/频繁/);
  assert.equal(count,1);
  clock+=10000;
  assert.equal(await send(),'https://example.org/art/2');
});
test('#394 declared and streamed size limits independently reject otherwise successful JSON',async()=>{
  for(const stage of ['POST','GET'])for(const size of ['normal','declared','stream']){
    const calls=[];
    const job=searchSerpApiLens({buffer,apiKey:'synthetic-key',reserve:async()=>true,fetchImpl:async(url,{method})=>{
      calls.push(method);
      const data=method==='POST'?{image_id:'image-id'}:{visual_matches:[{link:'https://example.org/art'}]};
      const limit=method==='POST'?65536:2097152;
      if(stage===method&&size==='stream')data.padding='a'.repeat(limit);
      const headers=stage===method&&size==='declared'?{'content-length':String(limit+1)}:{};
      return new Response(JSON.stringify(data),{headers});
    }});
    if(size==='normal')assert.match(await job,/example.org\/art/);
    else await assert.rejects(job,/SerpApi .*失败/);
    assert.deepEqual(calls,size!=='normal'&&stage==='POST'?['POST']:['POST','GET']);
  }
});
