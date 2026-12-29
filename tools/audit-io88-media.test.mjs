import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createVoiceAndMusicRuntime} from '../.runtime-ts/src/bridge/voice-and-music-runtime.js';
import {handleSocialVoice} from '../.runtime-ts/src/v5/social-voice.js';
import {createDigestSender} from '../.runtime-ts/src/bridge/v5-media-digest.js';
import {createVideoDelivery} from '../.runtime-ts/src/bridge/v5-media-video.js';
import {createSelfImages} from '../.runtime-ts/src/bridge/v5-media-stickers.js';
import {createBiliClient} from '../.runtime-ts/src/bili-client.js';

async function sandbox(t) {
  const ROOT=await fs.mkdtemp(path.join(os.tmpdir(),'media-io88-'));
  t.after(()=>fs.rm(ROOT,{recursive:true,force:true}));
  const STATE_DIR=path.join(ROOT,'state');
  await fs.mkdir(STATE_DIR);
  return {ROOT,STATE_DIR,CODE_ROOT:ROOT};
}

function silentWave(){
  const bytes=Buffer.alloc(8044);
  bytes.write('RIFF');bytes.writeUInt32LE(bytes.length-8,4);bytes.write('WAVEfmt ',8);
  bytes.writeUInt32LE(16,16);bytes.writeUInt16LE(1,20);bytes.writeUInt16LE(1,22);
  bytes.writeUInt32LE(8000,24);bytes.writeUInt32LE(16000,28);
  bytes.writeUInt16LE(2,32);bytes.writeUInt16LE(16,34);bytes.write('data',36);bytes.writeUInt32LE(8000,40);
  return bytes;
}

test('voice controller lists isolated library without ffprobe and resolves operator and session selections',async t=>{
  const {ROOT}=await sandbox(t);
  const dir=path.join(ROOT,'audio','samples');
  await fs.mkdir(dir,{recursive:true});
  const wav=path.join(dir,'brief.wav');
  await fs.writeFile(wav,silentWave());
  const prior=process.env.FFPROBE_PATH;
  t.after(()=>{if(prior===undefined)delete process.env.FFPROBE_PATH;else process.env.FFPROBE_PATH=prior;});
  process.env.FFPROBE_PATH=path.join(ROOT,'no-ffprobe');
  const voice=createVoiceAndMusicRuntime({ROOT,getCfg:()=>({})});
  let result;
  await handleSocialVoice(voice,{method:'GET',headers:{}},new URL('http://localhost/api/voice/list'),
    {sendJson:body=>{result=body;}});
  assert.equal(result.ok,true);
  assert.equal(result.count,1);
  assert.equal(result.voices[0].seconds,0.5);
  assert.throws(()=>voice.resolveVoicePathForOperator('brief'),/brief.wav/);
  assert.equal(voice.resolveVoicePathForOperator('samples/brief.wav').path,wav);
  for(const file of [wav,'samples/brief.wav','samples/brief'])assert.equal(voice.resolveVoicePathForV2(file).path,wav);
  assert.throws(()=>voice.resolveVoicePathForV2('missing-folder/brief'),/找不到/);
  assert.equal(voice.voiceLibrary()[0].bytes,8044);
});

test('video and digest delivery reject damaged cache and queue only validated MP4',async t=>{
  const scope=await sandbox(t);
  const folder=path.join(scope.STATE_DIR,'media-cache','extracted-videos');
  await fs.mkdir(folder,{recursive:true});
  const file=path.join(folder,'synthetic.mp4');
  await fs.writeFile(file,Buffer.alloc(64));
  const calls=[];
  const ports={...scope,captureSendGuard:()=>()=>{},redactKnownTokensOnly:text=>text,
    rememberSelfSentMessageId(){},getBotForKey:()=>({call:async (name,args)=>{
      calls.push({name,args});return {message_id:'17'};
    }})};
  const key='qq:private:10001';
  const {sendExtractedVideoV2}=createVideoDelivery(ports);
  const digest=createDigestSender(ports,{});
  await assert.rejects(digest(key,{videoOnly:true,videoFilePath:file}),/视频容器/);
  await assert.rejects(sendExtractedVideoV2(key,file),/视频容器/);
  assert.equal(calls.length,0);
  const video=Buffer.alloc(128);video.write('ftypisom',4);
  await fs.writeFile(file,video);
  assert.equal((await sendExtractedVideoV2(key,file,{inlineOnCurrentChain:true})).bytes,128);
  assert.equal(calls.length,1);
  assert.equal(calls[0].args.message[0].data.file,'base64://'+video.toString('base64'));
});

test('session avatar overrides survive warm cache and removal falls back to self or builtin',async t=>{
  const scope=await sandbox(t);
  const key='qq:group:10001';
  const avatar=path.join(scope.STATE_DIR,'role-avatars','sample.png');
  await fs.mkdir(path.dirname(avatar));
  await fs.writeFile(avatar,'test');
  await fs.mkdir(path.join(scope.ROOT,'roles'));
  await fs.writeFile(path.join(scope.ROOT,'roles','test.md'),'---\nname: test\navatar: sample.png\n---\nrole');
  await fs.writeFile(path.join(scope.STATE_DIR,'role.json'),JSON.stringify({overrides:{[key]:'test'}}));
  let self=null;
  const images=createSelfImages({...scope,resolveSessionRole:()=>'',refImageStore:{getSelfEntry:()=>self}},{});
  assert.equal(images.resolveSelfAvatarPath(key),avatar);
  assert.equal(images.resolveSelfAvatarPath(key),avatar);
  await fs.unlink(avatar);
  const builtin=path.join(scope.ROOT,'assets','cat-avatar.png');
  assert.equal(images.resolveSelfAvatarPath(key),builtin);
  await fs.writeFile(avatar,'self');
  self={filePath:avatar};
  assert.equal(images.resolveSelfAvatarPath('qq:group:10002'),avatar);
});

test('offline Bili account switch and DM receipts use isolated cache, device identifier and quota',async t=>{
  const {ROOT}=await sandbox(t);
  let mid=10001;
  const calls=[];
  const opts={dataDir:ROOT,throttleGapMs:0,fetchImpl:async input=>{
    const url=new URL(input);
    calls.push(url.pathname);
    if(url.pathname.endsWith('/nav'))return Response.json({code:0,data:{mid,isLogin:true,uname:'test'}});
    if(url.pathname.endsWith('/send_msg'))return Response.json({code:0,data:{msg_key:'123'}});
    throw new Error('unhandled synthetic request '+url.pathname);
  }};
  const client=createBiliClient(opts);
  const account=()=>client.loginWithCookie({sessdata:'synthetic-offline-'+mid,bili_jct:'a'.repeat(32),buvid3:'synthetic-device'});
  assert.equal((await account()).mid,String(mid));
  const payload={toMid:'20000',text:'test',allowedMids:['20000']};
  await client.sendDm(payload);
  mid++;
  await account();
  await createBiliClient(opts).sendDm(payload);
  assert.equal(calls.filter(x=>x.endsWith('/send_msg')).length,2);
  client.logout();
  await assert.rejects(fs.stat(path.join(ROOT,'state','bili-credentials.json')),e=>e.code==='ENOENT');
});

test('console status follows configured FFmpeg, package layout, bundled discovery and disk edits',async t=>{
  const {serveStatus}=await import('../.runtime-ts/src/bridge/v5-console-pages.js');
  const {probeFfmpegExecutable}=await import('../.runtime-ts/src/voice-core.js');
  const root=await sandbox(t);
  const {ROOT}=root;
  const local=path.join(ROOT,'AppData','Local');
  const config=path.join(ROOT,'config.json');
  const cfg={socialV2:{voice:{}}};
  const opts={platform:'win32',homeDir:ROOT,includeDriveScan:false,bypassCache:true,
    env:{PATH:path.join(ROOT,'not-on-path'),LOCALAPPDATA:local,ProgramFiles:ROOT,'ProgramFiles(x86)':ROOT}};
  const makeFile=async file=>{
    await fs.mkdir(path.dirname(file),{recursive:true});
    await fs.writeFile(file,'metadata-only');
    return file;
  };
  const explicit=await makeFile(path.join(ROOT,'direct','ffmpeg.exe'));
  const packageBin=await makeFile(path.join(local,'Microsoft','WinGet','Packages','Gyan.FFmpeg.Test','2.0','bin','ffmpeg.exe'));
  const bundle=await makeFile(path.join(local,'Programs','whale-girl','imageio_ffmpeg','binaries','ffmpeg-win.exe'));
  let response;
  const ports={...root,req:{headers:{}},readRoleState:()=>({}),getDshReady:()=>false,getIsAgyBackend:()=>false,
    getApi:()=>({}),getConsoleAssetVer:()=> '1',getClosedAgentPreset:()=>null,socialV2:{paused:false},
    onebotHealthSnapshot:()=>({}),wechatHealthSnapshot:()=>({}),getState:()=>({sessions:{}}),
    probeFfmpegExecutable:input=>probeFfmpegExecutable({...input,...opts}),
    runtimeMetrics:{getSnapshot:()=>({})},silenceJudge:{getStats:()=>({})},
    biliClient:createBiliClient({dataDir:ROOT,fetchImpl:async()=>{throw Error('offline');}}),
    biliRuntime:{running:false},getLocalVersionInfo:()=>({}),readActivityTail:()=>[],
    sendJson:body=>{response=body;}};
  const refresh=async ffmpegPath=>{
    await fs.writeFile(config,JSON.stringify({socialV2:{voice:{ffmpegPath}}}));
    await serveStatus(ports,cfg,'reserved2');
    assert.equal(response.ffmpeg.available,true);
    return response.ffmpeg;
  };
  assert.equal((await refresh(explicit)).path,explicit);
  const winget=await refresh('');
  if(winget.path.startsWith(ROOT))assert.equal(winget.path,packageBin);
  await fs.unlink(packageBin);
  const whale=await refresh('missing.exe');
  if(whale.path.startsWith(ROOT))assert.equal(whale.path,bundle);
  cfg.wechat={whaleWebhook:{managedLauncher:{installDir:path.join(local,'Programs','whale-girl')}}};
  assert.equal((await refresh('')).path,bundle);
});
