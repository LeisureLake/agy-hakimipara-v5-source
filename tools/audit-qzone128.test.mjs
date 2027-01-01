import test from 'node:test';
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {join} from 'node:path';
import {readFile,stat,writeFile,link} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import {withLocalImages} from '../.runtime-ts/src/v5/studio-fallback.js';
import {qzoneCliTurn} from '../.runtime-ts/src/v5/qzone-cli.js';

function evaluate(dir, payload) {
  return new Promise((resolve,reject)=>{
    const child=execFile(process.execPath,['guard-hook.mjs'],{cwd:dir,timeout:10000},(err,out)=>{
      if(err) return reject(err);
      try {resolve(JSON.parse(out).decision)} catch(error) {reject(error)}
    });
    child.stdin.end(payload);
  });
}
test('#392 CLI media uses a fresh bounded workspace, fails closed and removes it after cancellation',async()=>{
  let temp;
  await assert.rejects(withLocalImages([],async workspaceDir=>{
    temp=workspaceDir;
    const file=join(temp,'input-0.png');
    await writeFile(file,'fixture');
    const turn=qzoneCliTurn({model:'synthetic'},temp,false,async options=>{
      assert.equal(options.autoMode,true);
      assert.equal(options.workspaceDir,temp);
      const dir=join(temp,'.agents','plugins','qzone');
      const call=(name,args)=>evaluate(dir,JSON.stringify({toolCall:{name,args}}));
      assert.equal(await call('read_file',{Path:file}),'allow');
      assert.equal(await call('read_file',{Path:process.execPath}),'deny');
      assert.equal(await call('invoke_subagent',{TypeName:'image-generator'}),'deny');
      assert.equal(await call('generate_image',{}),'deny');
      assert.equal(await evaluate(dir,'invalid'),'deny');
      await link(file,join(temp,'other'));
      assert.equal(await call('read_file',{Path:file}),'deny');
      return {aborted:true};
    });
    return turn({workspaceDir,mediaFiles:[file],promptText:'synthetic',timeoutMs:1});
  }),{name:'AbortError'});
  await assert.rejects(stat(temp),{code:'ENOENT'});
});

test('#392 only a capable server enables CLI composer, review and native image options',async()=>{
 const script=await readFile(new URL('../.runtime-ts/public/views/social-v2-addons.js',import.meta.url),'utf8');
 const ids=['qzPostAgent','qzBrowseMain','qzPostNativeImage'];
 const fields=Object.fromEntries([...ids,'qzCliOnlyNotice'].map(id=>[id,{addEventListener(){},setAttribute(){},removeAttribute(){}}]));
 const render=runInNewContext(script+'\n;renderQzoneSnapshot',{document:{getElementById:id=>fields[id]??null},window:{},api:async()=>({ok:false})});
 for(const cliMedia of [false,true,false]){
   render({cliOnly:true,cliMedia,config:{}},{fillForm:true});
   assert.ok(ids.every(id=>fields[id].disabled===!cliMedia));
 }
});
