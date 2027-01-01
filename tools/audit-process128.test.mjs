import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {createInterface} from 'node:readline';
import {test} from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

async function isolated(t) {
  const root=await mkdtemp(join(tmpdir(),'mcp128-'));
  t.after(()=>rm(root,{recursive:true,force:true,maxRetries:4}));
  await mkdir(join(root,'state'));
  await writeFile(join(root,'config.json'),'{}');
  return root;
}

test('same version replacement keeps the boot fingerprint until the next bridge starts',async t=>{
  const root=await isolated(t);
  const file=join(root,'.install-meta.json');
  const {createUsageAndSystemRoutes}=await import('../.runtime-ts/src/routes/usage-and-system.js');
  const {computeBridgeCodeFingerprint}=await import('../.runtime-ts/src/bridge-lifecycle.js');
  const version=async route=>{
    let reply;
    const handled=await route({method:'GET',headers:{}},null,new URL('http://localhost/api/system/version'),{
      sendJson:body=>{reply=body},
    });
    assert.equal(handled,true);
    return reply;
  };
  const routes=()=>createUsageAndSystemRoutes({
    CODE_ROOT:root, ROOT:root, getCfg:()=>({}), getInstalledPluginDir:()=>root,
    getLocalVersionInfo:async()=>JSON.parse(await readFile(file,'utf8')),
  });
  const install=commitSha=>writeFile(file,JSON.stringify({commitSha,version:'5.0.0-rc.2'}));
  await install('aaaaaaa');
  const fp=computeBridgeCodeFingerprint(root);
  const running=routes();
  await install('bbbbbbb');
  const info=await version(running);
  assert.equal(info.codeFingerprint,fp);
  assert.equal(info.local.commitSha,'bbbbbbb');
  assert.notEqual(info.codeFingerprint,(await version(routes())).codeFingerprint);
});

test('manual doctor warns on pre-install bridge or registered console, without disclosing process metadata',async()=>{
  const source=await readFile('src/public/views/v5-console-doctor.ts','utf8');
  const ast=ts.createSourceFile('doctor.ts',source,ts.ScriptTarget.Latest,true);
  const fn=ast.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text==='doctorSupplement');
  const js=ts.transpileModule(fn.getText(),{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
  const local={version:'5.0.0-rc.2',installedAt:new Date(2000).toISOString()};
  const client={pid:54321,ppid:78901,attachedAt:3000};
  const version={ok:true,bootAt:1000,local,ownerState:{attachedMcpClients:[client]}};
  const supplement=vm.runInNewContext(js+';doctorSupplement',{api:async path=>path.endsWith('/version')?version:null});
  const result=async()=> (await supplement({},true)).find(row=>row.label==='本地版本');
  assert.equal((await result()).result,'待重启');
  version.bootAt=3000;
  assert.equal((await result()).result,'正常');
  client.attachedAt=1500;
  assert.equal((await result()).result,'待重启');
  assert.doesNotMatch(JSON.stringify(await result()),/54321|78901/);
  local.installedAt='unknown';
  assert.equal((await result()).result,'正常');
});

test('all installed MCP helpers are included in a full runtime',async()=>{
  const {verifyPluginRuntimeFiles}=await import('../.runtime-ts/src/install-manifest.js');
  verifyPluginRuntimeFiles(resolve('.runtime-ts'),{requireFull:true,includeDeps:true});
  // The seven-file OneBot installation cannot resolve additional v5 imports.
  const client = await readFile('.runtime-ts/src/mcp-onebot-safe.js','utf8');
  assert.doesNotMatch(client, /from ['"]\.\/v5\//);
  assert.match(client, /function closeOnStdioEnd\(/);
});

for(const name of ['mcp-host-server','mcp-onebot-safe','mcp-web-search-safe']){
  test(name+' answers while connected and releases only its own process on EOF',async t=>{
    const root=await isolated(t);
    const preload=join(root,'hold.mjs');
    await writeFile(preload,"setInterval(()=>{},30000);globalThis.fetch=()=>{throw Error('offline')};");
    const child=spawn(process.execPath,['--import', './hold.mjs',resolve('.runtime-ts/src/'+name+'.js')],{
      cwd:root,windowsHide:true,stdio:['pipe','pipe','ignore'],
      env:{SystemRoot:process.env.SystemRoot,HOME:root,USERPROFILE:root,APPDATA:root,LOCALAPPDATA:root,
        QQ_CAT_DATA_DIR:root,DSH_HOME:root,TEMP:root,TMP:root,PATH:root},
    });
    const lines=createInterface({input:child.stdout});
    const exited=once(child,'exit');
    t.after(async()=>{lines.close();if(child.exitCode===null && child.signalCode===null)child.kill();await exited});
    const ready=once(lines,'line',{signal:AbortSignal.timeout(20000)});
    child.stdin.write(JSON.stringify({jsonrpc:'2.0',id:1,method:'initialize',params:{
      protocolVersion:'2024-11-05',capabilities:{},clientInfo:{name:'synthetic',version:'1'},
    }})+'\n');
    assert.ok(JSON.parse((await ready)[0]).result.serverInfo);
    assert.equal(child.exitCode,null);
    child.stdin.end();
    const timeout=AbortSignal.timeout(6000);
    assert.deepEqual(await Promise.race([exited,once(timeout,'abort')]),[0,null]);
  });
}
