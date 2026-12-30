import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { generateKeyPairSync } from 'node:crypto';
import { normalizeTtsConfig, synthesizeGeminiTts } from '../.runtime-ts/src/tts-engine.js';

test('#351 Vertex direct OAuth, concurrency, eviction, error redaction and AI Studio',async t=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'vertex88-'));
  const original=process.env.GOOGLE_APPLICATION_CREDENTIALS,previousProject=process.env.GOOGLE_CLOUD_PROJECT;
  delete process.env.GOOGLE_CLOUD_PROJECT;
  t.after(async()=>{
    if(previousProject!==undefined)process.env.GOOGLE_CLOUD_PROJECT=previousProject;
    if(original===undefined)delete process.env.GOOGLE_APPLICATION_CREDENTIALS;
    else process.env.GOOGLE_APPLICATION_CREDENTIALS=original;
    await fs.rm(dir,{recursive:true,force:true});
  });
  const {privateKey}=generateKeyPairSync('rsa',{modulusLength:2048});
  const file=path.join(dir,'service.json');
  await fs.writeFile(file,JSON.stringify({type:'service_account',client_email:'synthetic@example.invalid',
    project_id:'demo-vertex',private_key:privateKey.export({type:'pkcs8',format:'pem'})}));
  process.env.GOOGLE_APPLICATION_CREDENTIALS=file;
  let auth=0,calls=0,fail=false,retry=false;
  const pcm=Buffer.alloc(1024,5).toString('base64');
  const fake=async(url,init)=>{
    assert.equal(init.redirect,'error');
    if(url==='https://oauth2.googleapis.com/token'){
      auth++;
      return Response.json({access_token:'synthetic-'+auth,expires_in:auth===1?60:3500});
    }
    assert.equal(url,'https://aiplatform.googleapis.com/v1/projects/demo-vertex/locations/global/publishers/google/models/gemini-3.8-flash-tts:generateContent');
    assert.equal(init.headers.Authorization,'Bearer synthetic-'+auth);
    assert.equal(JSON.parse(init.body).generationConfig.responseModalities[0],'AUDIO');
    assert.equal(JSON.parse(init.body).generationConfig.speechConfig.voiceConfig.voice,'Kore');
    calls++;
    if(retry){retry=false;return new Response('',{status:401});}
    if(fail)return new Response('PRIVATE_MARKER',{status:503});
    return Response.json({candidates:[{content:{parts:[{inline_data:{mime_type:'audio/L16;rate=24000',data:pcm}}]}}]});
  };
  const cfg=normalizeTtsConfig({geminiPlatform:'vertex',geminiModel:'gemini-3.8-flash-tts',geminiLocation:'global'});
  const run=()=>synthesizeGeminiTts('hello',cfg,fake);
  const {buffer}=await run();
  assert.equal(buffer.toString('ascii',0,4),'RIFF');
  assert.equal(buffer.readUInt32LE(24),24000);
  await Promise.all([run(),run(),run()]);
  assert.equal(auth,2);assert.equal(calls,4);
  retry=true;await run();
  assert.equal(auth,3);assert.equal(calls,6);
  fail=true;await assert.rejects(run(),e=>/503/.test(e.message)&&!e.message.includes('PRIVATE_MARKER'));
  await assert.rejects(synthesizeGeminiTts('test',{...cfg,geminiLocation:'../bad'},fake));
  for(const location of ['us','eu']) {
    await synthesizeGeminiTts('test',{...cfg,geminiLocation:location},async (url,init)=>{
      if(url.startsWith('https://oauth2.')) return fake(url,init);
      assert.equal(new URL(url).hostname,'aiplatform.'+location+'.rep.googleapis.com');
      return Response.json({candidates:[{content:{parts:[{inlineData:{mimeType:'audio/L16;rate=24000',data:pcm}}]}}]});
    });
  }
  const studio=await synthesizeGeminiTts('test',{geminiApiKey:'synthetic'},async url=>{
    assert.match(url,/generativelanguage\.googleapis\.com\/v1beta\/interactions/);
    return Response.json({output_audio:{data:pcm}});
  });
  assert.equal(studio.buffer.length,1024);
});

test('#352 per-request studio order, bounded fallback, cancellation, revocation',async()=>{
  const {runStudioChain,renderStudio}=await import('../.runtime-ts/src/v5/studio-fallback.js');
  for(const provider of ['agy-native','codex']){
    const sequence=[];
    const primary={provider,fallbackCli:true};
    const generate=async name=>{
      sequence.push(name);
      if(name===provider)throw Error('503 busy');
      return {outputPath:'new.png'};
    };
    assert.equal((await runStudioChain(primary,generate)).outputPath,'new.png');
    assert.deepEqual(sequence,[provider,provider==='codex'?'agy-native':'codex']);
  }
  const config={provider:'codex',fallbackCli:true,fallbackApi:true,apiKey:'synthetic',apiBaseUrl:'https://example.invalid/v1'};
  const seen=[];
  await assert.rejects(runStudioChain(config,async k=>{seen.push(k);throw new DOMException('timeout','TimeoutError');}));
  assert.deepEqual(seen,['codex','agy-native','openai-compat']);
  let attempts=0;
  await assert.rejects(runStudioChain(config,async()=>{attempts++;throw new DOMException('cancel','AbortError');}));
  assert.equal(attempts,1);
  await assert.rejects(runStudioChain({...config,fallbackApi:false},async()=>{attempts++;throw Error('503');}));
  assert.equal(attempts,3);
  let current=true;
  await assert.rejects(runStudioChain(config,async()=>{attempts++;current=false;throw Error('503');},()=>current));
  assert.equal(attempts,4);
  await assert.rejects(renderStudio(config,{prompt:'test',outputDir:'never-written'},()=>true,()=>({...config,fallbackApi:false})),
    e=>e.name==='AbortError');
});
test('#354 thumbnail boundaries and multimodal assistant request',async()=>{
  const {qzonePhotos}=await import('../.runtime-ts/src/v5/qzone-media.js');
  const {createSemanticAuxClient}=await import('../.runtime-ts/src/semantic-backend.js');
  const urls=['http://x.qpic.cn/b','https://example.invalid/b','https://x.qpic.cn/1','https://x.qpic.cn/2','https://x.qpic.cn/3'];
  const calls=[];
  const images=await qzonePhotos(urls,async(url,limit,options)=>{
    calls.push(url);
    assert.equal(limit,1024**2);assert.equal(options.followRedirects,false);
    return {buffer:Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),Buffer.alloc(128)])};
  });
  assert.equal(calls.length,2);assert.equal(images.length,2);
  assert.deepEqual(await qzonePhotos(['https://x.qpic.cn/1'],async()=>({buffer:Buffer.from('bad')})),[]);
  let request;
  const client=createSemanticAuxClient({getConfig:()=>({enabled:true,backend:'openai-compatible',openaiBaseUrl:'https://example.invalid/v1',openaiChatModel:'fake'}),
    fetchImpl:async (_url,init)=>{
      request=JSON.parse(init.body);
      return Response.json({choices:[{message:{content:'{"decision":"skip"}'}}]});
    }});
  await client.chatJson({userPrompt:'纯图',images});
  assert.equal(request.messages.at(-1).content.length,3);
  assert.match(request.messages.at(-1).content[1].image_url.url,/^data:image\/png;base64,/);
});


test('#336 real scheduler runner filters private data, prevents duplicate posts and stale pictures',async t=>{
  const {createQzonePosting}=await import('../.runtime-ts/src/bridge/v5-companion-qzone.js');
  const {getBeijingDateParts}=await import('../.runtime-ts/src/douyin-watch.js');
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'qzone88-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const qzone={enabled:true,allowAutoSchedulePost:true,autoPostHour:getBeijingDateParts().hour,
    postPublic:true,postSchedule:false,postImageMode:'dynamic'};
  const sent=[],seen=[];
  const env={getCfg:()=>({qzone}),getSocialV2:()=>({paused:false}),STATE_DIR:dir,ROOT:dir,
    getSelfDisplayName:()=> '角色',readRoleState:()=>({}),currentRoleHintV2:()=> 'PRIVATE_MARKER',log(){},
    sharedMemory:{query:()=>({items:[
      {visibility:'public',content:'一起野餐',scope:'global'},
      {visibility:'public',scope:'qq:group:1',content:'PRIVATE_MARKER'},
      {visibility:'owner',content:'PRIVATE_MARKER'}]})},
    getSemanticAux:()=>({chatJson:async input=>{seen.push(JSON.stringify(input));return {content:'今天一起去野餐啦！'};}}),
    refImageStore:{getStudioConfig:()=>({provider:'comfyui',comfyuiBaseUrl:'https://example.invalid'}),
      list:()=>[],resolveSelfAvatarPath:()=>path.join(dir,'old.png')},
    resolveSelfAvatarPath:()=>path.join(dir,'old.png')};
  await fs.writeFile(path.join(dir,'old.png'),'old');
  const client={getLedgerSummary:()=>({}),publishEmotion:async payload=>{sent.push(payload);return {ok:true};}};
  const runtime=createQzonePosting(env,client,{}, {getCurrentSlot:()=>({activity:'PRIVATE_MARKER'})});
  await Promise.all([runtime.runAutonomousQzonePost(),runtime.runAutonomousQzonePost()]);
  await runtime.runAutonomousQzonePost();
  assert.equal(sent.length,1);
  assert.deepEqual(sent[0].imagePaths,[]);
  assert.match(seen[0],/一起野餐/);
  assert.doesNotMatch(seen.join(''),/PRIVATE_MARKER/);
});


test('#354 pure images, unsupported images, revocation, isolated agent turn, Lite',async()=>{
  const {judgeQzone,qzoneAgent}=await import('../.runtime-ts/src/v5/qzone-media.js');
  const {createQzoneBrowseRunner}=await import('../.runtime-ts/src/bridge/companion-and-slow-runtime.js');
  const data=Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),Buffer.alloc(192)]).toString('base64');
  const request={userPrompt:'纯图',images:[{mimeType:'image/png',data}]};
  let attempts=0;
  const aux={chatJson:async req=>{
    attempts++; if(req.images) throw Error('OpenAI Chat HTTP 400');return {decision:'comment'};
  }};
  assert.equal((await judgeQzone(aux,request,true,()=>true)).data.decision,'skip');
  assert.equal(attempts,1);
  assert.equal((await judgeQzone(aux,request,false,()=>true)).data.decision,'comment');
  assert.equal(attempts,3);
  await assert.rejects(judgeQzone(aux,request,false,()=>false),e=>e.name==='AbortError');
  assert.equal(attempts,3);
  let temp;
  const model=qzoneAgent('synthetic',async turn=>{
    assert.equal(turn.registerSandbox,true);
    temp=turn.workspaceDir;
    assert.equal(turn.model,'synthetic');
    assert.equal((await fs.readdir(temp)).length,1);
    return {response:'{"decision":"skip"}'};
  });
  assert.equal((await judgeQzone(model,request,true,()=>true)).data.decision,'skip');
  await assert.rejects(fs.stat(temp),e=>e.code==='ENOENT');
  const browse=createQzoneBrowseRunner({getCfg:()=>({qzone:{enabled:true,autoBrowseEnabled:true},liteRuntime:true}),
    qzoneClient:{listFriendFeeds(){throw Error('unexpected feed read');}}});
  assert.equal((await browse({force:true})).skipped,true);
});

test('#352 native output must be fresh, scoped to the new conversation and valid',async t=>{
  const {renderNative}=await import('../.runtime-ts/src/v5/studio-fallback.js');
  const home=await fs.mkdtemp(path.join(os.tmpdir(),'native88-'));
  t.after(()=>fs.rm(home,{recursive:true,force:true}));
  const folder=path.join(home,'.gemini','antigravity','brain','dialog-id');
  await fs.mkdir(folder,{recursive:true});
  const oldPath=path.join(folder,'old.png');
  const buffer=Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),Buffer.alloc(192)]);
  await fs.writeFile(oldPath,buffer);await fs.utimes(oldPath,1,1);
  const request={outputDir:path.join(home,'out'),prompt:'synthetic prompt',referenceImages:[{buffer}]};
  const run=async()=>({conversationId:'dialog-id',response:oldPath});
  await assert.rejects(renderNative(request,run,home),/未返回成图/);
  let temp;
  const result=await renderNative(request,async turn=>{
    temp=turn.workspaceDir;
    assert.equal(turn.registerSandbox,true);
    assert.match(turn.promptText,/generate_image/);
    await fs.writeFile(path.join(folder,'new.png'),buffer);
    return run();
  },home);
  await assert.rejects(fs.stat(temp),e=>e.code==='ENOENT');
  assert.deepEqual(await fs.readFile(result.outputPath),buffer);
});
