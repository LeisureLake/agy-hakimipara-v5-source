import assert from 'node:assert/strict';
import {test} from 'node:test';
import {cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createExtensionManager} from '../.runtime-ts/src/extensions-loader.js';
import {developerCheck} from '../.runtime-ts/src/v5/developer-check.js';
import {videoPlugin} from '../.runtime-ts/src/v5/video-plugin.js';
import plugin from '../plugins/video-extractor/index.mjs';

const source=fileURLToPath(new URL('../plugins/video-extractor/', import.meta.url));
const id='video-extractor';

test('video-extractor is a self-contained API 1 package without direct command or network permissions',async()=>{
  const files=new Map();
  for(const f of await readdir(source))files.set(f,await readFile(join(source,f)));
  const report=developerCheck(files,true);
  assert.deepEqual(report.findings,[]);
  const manifest=JSON.parse(files.get('extension.json'));
  for(const key of ['id','version','module','name','hostAccess','capabilities','api']){
    assert.deepEqual(plugin[key],manifest[key]);
  }
  assert.equal(plugin.id,id);
  assert.deepEqual(plugin.hostAccess,['policy']);
  assert.deepEqual(plugin.capabilities,[]);
  assert.equal(plugin.commands,undefined);
  assert.equal(plugin.hooks,undefined);
});

test('video-extractor recognises legacy aliases and never sends back candidate URLs',()=>{
  const plan=(command,urls)=>plugin.actions.plan.run({payload:{command,urls}});
  for(const prefix of ['.','。','/','#','!','！']){
    for(const alias of ['提取视频','解析视频','扒视频','转视频','搬视频']){
      const command=prefix+alias;
      assert.deepEqual(plan(command,[]),{kind:'help',text:videoPlugin.help});
      assert.deepEqual(plan(command,['https://b23.tv/fixture','https://example.invalid']),{kind:'extract',index:0});
    }
  }
  for(const command of ['提取视频','我想提取视频','.提取视频 x',false,null]){
    assert.deepEqual(plan(command,['https://example.invalid']),{kind:'none'});
  }
  for(const urls of [[],[''],[{}],null,'https://example.invalid']){
    assert.equal(plan('/提取视频',urls).kind,'help');
  }
});

for(const sandbox of [true,false])test('video-extractor reload, settings and deactivation, sandbox='+sandbox,async t=>{
  const root=await mkdtemp(join(tmpdir(),'video118-'));
  const extensionsDir=join(root,'extensions'),installed=join(extensionsDir,id);
  await mkdir(extensionsDir);
  const manager=createExtensionManager({extensionsDir,stateDir:join(root,'state'),sandbox});
  t.after(async()=>{await manager.close();await rm(root,{recursive:true,force:true,maxRetries:4})});
  await manager.init();
  await cp(source,installed,{recursive:true});
  await manager.reload();
  const run=async(action,payload)=>{
    const res=await manager.runAction(id,action,payload);
    assert.equal(res.ok,true,res.error);
    return res.result;
  };
  assert.deepEqual(await run('plan',{command:'.提取视频',urls:['https://example.invalid']}),{kind:'extract',index:0});
  for(const title of [null,'','标题','a:/b'+'长'.repeat(70),'a'.repeat(47)+'📚']){
    const payload={platform:'B站',title};
    const result=await run('describe',payload);
    const legacy=videoPlugin.describe(payload);
    assert.equal(result.captionLine,legacy.captionLine);
    if(!title?.includes('📚'))assert.equal(result.fileName,legacy.fileName);
    assert.ok(result.fileName.isWellFormed());
  }
  assert.equal((await manager.updateConfig(id,{compact:true})).ok,true);
  const caption={platform:'B站',title:'示例'};
  assert.deepEqual(await run('describe',caption),{captionLine:'🎬 B站视频',fileName:'示例.mp4'});
  // Replace only the installed fixture, keeping the same manager and the prior configuration.
  for (const file of ['extension.json','index.mjs']) {
    const dst=join(installed,file);
    const upgraded=(await readFile(dst,'utf8')).replace('1.0.0','1.0.1').replace("'🎬 ' + platform","'新版 ' + platform");
    await writeFile(dst,upgraded);
  }
  await manager.reload();
  assert.equal(manager.list().find(item=>item.id===id)?.version,'1.0.1');
  assert.equal((await run('describe',caption)).captionLine,'新版 B站视频');
  assert.equal(manager.setEnabled(id,false).ok,true);
  assert.equal((await manager.runAction(id,'describe',caption)).ok,false);
  assert.equal(manager.setEnabled(id,true).ok,true);
  await rm(installed,{recursive:true,force:true,maxRetries:3});
  await manager.reload();
  assert.equal((await manager.runAction(id,'describe',caption)).status,404);
  await cp(source,installed,{recursive:true});
  await manager.reload();
  assert.equal((await run('describe',caption)).captionLine,'🎬 B站视频');
});
