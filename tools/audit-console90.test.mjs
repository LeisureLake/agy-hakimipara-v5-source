import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {Script} from 'node:vm';
import {stripSensitiveEnv} from '../.runtime-ts/src/plugin-host.js';
import {buildMcpConsoleHtml} from '../.runtime-ts/src/mcp-console-app.js';

test('#344 Windows Python discovery uses sandbox profile only',t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'profile90-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const clean=stripSensitiveEnv({APPDATA:'private-roaming',LocalAppData:'private-local',HOME:'private-home',PATH:'python'},
    {sandboxHomeDir:root});
  assert.equal(clean.PATH,'python');
  assert.equal(clean.USERPROFILE,root);
  assert.ok(!Object.values(clean).some(v=>v.startsWith('private-')));
  if(process.platform==='win32'){
    assert.equal(clean.APPDATA,path.join(root,'AppData','Roaming'));
    assert.equal(clean.LOCALAPPDATA,path.join(root,'AppData','Local'));
  }else{
    assert.equal(clean.APPDATA,undefined);
    assert.equal(clean.LOCALAPPDATA,undefined);
  }
});

test('single-file console preserves public developer guide, script order and size',()=>{
  const html=buildMcpConsoleHtml();
  assert.ok(Buffer.byteLength(html)<3445*1024);
  const scripts=Array.from(html.matchAll(/<script>([\s\S]*?)<\/script>/gi),m=>m[1]);
  assert.equal(scripts.length,4);
  assert.equal(html.match(/<script\b/gi)?.length,4);
  assert.equal(html.match(/<\/script\s*>/gi)?.length,4);
  for(const source of scripts)new Script(source);
  assert.ok(html.includes('https://raw.githubusercontent.com/LeisureLake/agy-hakimipara/refs/heads/beta/public/views/hakimipara-ai.md'));
  assert.ok(html.includes('window.showDeveloper='));
  const guide=fs.readFileSync('.runtime-ts/public/views/hakimipara-ai.md','utf8');
  assert.match(guide,/### FILE docs\/AUTHORING.md/);
  assert.equal(guide.match(/^### FILE /gm).length,20);
  assert.match(guide,/请按使用者在对话中提出的需求开发/);
});

import {buildAgyCliEnv} from '../.runtime-ts/src/v5/agy-home-runtime.js';
import {installLocalPlugin} from '../.runtime-ts/scripts/install-local.mjs';
import {desktopEntryAllowed} from '../.runtime-ts/src/install-manifest.js';

test('#349 isolated CLI state and optional clean desktop profile',t=>{
  const base=fs.mkdtempSync(path.join(os.tmpdir(),'desktop90-'));
  t.after(()=>fs.rmSync(base,{recursive:true,force:true,maxRetries:4}));
  for(const platform of ['linux','darwin','win32']){
    const home=path.join(base,platform);
    const baseEnv={HOME:base,XDG_STATE_HOME:base,XDG_CACHE_HOME:base};
    const env=buildAgyCliEnv({baseEnv,platform,botAgyHome:home,injectSystemProxy:false});
    for(const key of ['XDG_CACHE_HOME','XDG_CONFIG_HOME','XDG_DATA_HOME','XDG_STATE_HOME'])
      assert.ok(env[key].startsWith(home+path.sep));
    assert.equal(baseEnv.XDG_CACHE_HOME,base);
  }
  for(const rel of ['mcp_config.json','skills','hooks','hooks.json'])assert.equal(desktopEntryAllowed(rel),false);
  for(const rel of ['cat-workspace','sidecars','src','plugin.json'])assert.ok(desktopEntryAllowed(rel));
  const existing=path.join(base,'agy-hakimipara');
  fs.mkdirSync(existing);
  fs.writeFileSync(path.join(existing,'hooks.json'),'custom');
  assert.throws(()=>installLocalPlugin({destRoot:base,sidecarOnly:true}),/备份/);
  assert.equal(fs.readFileSync(path.join(existing,'hooks.json'),'utf8'),'custom');
});
