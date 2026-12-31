import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createSandboxedPluginHost} from '../.runtime-ts/src/plugin-host.js';

async function sandbox(t, directory=false) {
  const home=await mkdtemp(join(tmpdir(),'recovery118-'));
  const extensionsDir=join(home,'extensions');
  await mkdir(extensionsDir);
  const host=createSandboxedPluginHost({extensionsDir,sandboxHomeDir:join(home,'state')});
  t.after(async()=>{
    await host.close();
    await rm(home,{recursive:true,force:true,maxRetries:4});
  });
  const entry=directory ? join(extensionsDir,'sample','index.mjs') : join(extensionsDir,'sample.mjs');
  if(directory) {
    await mkdir(join(extensionsDir,'sample'));
    await writeFile(join(extensionsDir,'sample','extension.json'),JSON.stringify({
      id:'sample',name:'sample',entry:'index.mjs',version:'1.0.0',hostAccess:['storage']
    }));
  }
  const install=text=>writeFile(entry,`
    export default {
      id:'sample',name:'sample',version:'1.0.0',hostAccess:['storage'],
      hooks:{onBeforeWake:({fail})=>{
        if(!fail) return {extraPrompt:'${text}'};
        setImmediate(()=>{throw new TypeError('private118')});
        return new Promise(()=>{});
      }}
    };
  `);
  await install('first');
  assert.equal((await host.init())[0].id,'sample');
  const run=(fail=false)=>host.runHook('onBeforeWake',{ctx:{fail}});
  await assert.rejects(run(true),err=>{
    assert.match(err.message,/plugin sandbox exited \(1\).*runHook/);
    assert.doesNotMatch(err.message,/private118/);
    return true;
  });
  assert.equal(host.diagnostics().pending,0);
  return {host,install,run,entry};
}
test('crashed worker restores the unchanged plugin once for two concurrent calls',async t=>{
  const {host,run}=await sandbox(t);
  for(const result of await Promise.all([run(),run()])) assert.equal(result.results[0].output.extraPrompt,'first');
  assert.equal(host.diagnostics().recoveries,1);
});
test('crash recovery rejects a changed plugin entry even with matching ID and version',async t=>{
  const {host,run,install}=await sandbox(t);
  await install('other');
  await assert.rejects(run(),/插件恢复清单不一致/);
  assert.equal(host.diagnostics().recoveries,0);
  await host.reload();
  assert.equal((await run()).results[0].output.extraPrompt,'other');
});

test('directory replacement and removal both stop automatic recovery before dispatch', async t=>{
  for(const remove of [false,true]) {
    const {host,install,run,entry}=await sandbox(t,true);
    if(remove) await rm(entry);
    else await install('other');
    await assert.rejects(run(),/插件恢复清单不一致/);
    assert.equal(host.isChildAlive(),false);
    assert.equal(host.diagnostics().pending,0);
  }
});
