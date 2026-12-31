import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { generateKeyPairSync } from 'node:crypto';
import { vertexImage } from '../.runtime-ts/src/v5/vertex-image.js';
import { managedStudio,runStudioChain } from '../.runtime-ts/src/v5/studio-fallback.js';
import {normalizeStudioConfig,defaultAtomicWriteJson} from '../.runtime-ts/src/v5/ref-image-settings.js';
test('#382 isolated Vertex generation, OAuth retry, no provider drift',async t=>{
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
  const cfg=normalizeStudioConfig({provider:'vertex-gemini',fallbackApi:true,apiKey:'unused',vertexModel:'gemini-3.1-flash-image'});
  assert.equal(managedStudio(cfg),true);
  const tried=[];
  await assert.rejects(runStudioChain(cfg,async name=>{tried.push(name);throw Error('503')}),/503/);
  assert.deepEqual(tried,['vertex-gemini']);
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aTpkAAAAASUVORK5CYII=','base64');
  const job={prompt:'synthetic',shape:'3:4 portrait',outputDir:dir,referenceImages:Array(4).fill({buffer:png})};
  let tokens=0, calls=0;
  const transport=async (url,init)=>{
    assert.equal(init.redirect,'error');
    if(url==='https://oauth2.googleapis.com/token')return Response.json({access_token:'fake'+(++tokens),expires_in:3600});
    assert.equal(url,'https://aiplatform.googleapis.com/v1/projects/demo-vertex/locations/global/publishers/google/models/gemini-3.1-flash-image:generateContent');
    const req=JSON.parse(init.body);
    assert.equal(req.contents[0].parts.length,4);
    assert.equal(req.generationConfig.imageConfig.aspectRatio,'3:4');
    if(!calls++)return new Response(null,{status:401});
    return Response.json({candidates:[{content:{parts:[{inlineData:{mimeType:'image/png',data:png.toString('base64')}}]}}]});
  };
  const result=await vertexImage(job,cfg.vertexModel,transport);
  assert.deepEqual(await fs.readFile(result.outputPath),png);
  assert.equal(tokens,2);
  assert.equal(calls,2);
  await assert.rejects(vertexImage(job,'../test',transport),/模型/);
  await assert.rejects(vertexImage(job,cfg.vertexModel,transport,()=>false),{name:'AbortError'});
  assert.equal(calls,2);
});

test('#382 studio config failed rename preserves target and removes temporary file',async t=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'studio115-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const target=path.join(dir,'settings');
  await fs.mkdir(target);
  assert.throws(()=>defaultAtomicWriteJson(target,{provider:'vertex-gemini'}));
  assert.deepEqual(await fs.readdir(dir),['settings']);
  assert.equal((await fs.stat(target)).isDirectory(),true);
});

test('#382 old studio configs retain their shape and explicit Vertex selections survive switching',()=>{
  for(const provider of ['agy-native','comfyui','openai-compat','codex']){
    const legacy=normalizeStudioConfig({provider});
    assert.equal(Object.hasOwn(legacy,'vertexModel'),false);
    const selected=normalizeStudioConfig({provider:'vertex-gemini',vertexModel:'gemini-test-image'},legacy);
    assert.equal(normalizeStudioConfig({provider},selected).vertexModel,'gemini-test-image');
  }
});
