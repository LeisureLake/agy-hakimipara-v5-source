import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {inflateRawSync} from 'node:zlib';

test('console single-file rendering restores all packed sections and styles',async t=>{
 const root=await mkdtemp(join(tmpdir(),'io88-console-'));
 t.after(()=>rm(root,{recursive:true,force:true,maxRetries:3}));
 process.env.QQ_CAT_DATA_DIR=root;
 const {buildMcpConsoleHtml,getConsoleUiHash}=await import('../.runtime-ts/src/mcp-console-app.js');
 assert.ok(getConsoleUiHash({force:true}));
 const html=buildMcpConsoleHtml();
 assert.ok(/<details[^>]+id="ovClientLsSpeedupDrawer"[^>]+data-mcp-html=/.test(html),'diagnostics drawer packed');
 for(const id of ['silentToggle','v2TtsOpenaiPreserveMarkup','v2TtsDashscopePanel'])assert.ok(html.includes('id="'+id+'"'));
 assert.ok(Buffer.byteLength(html)<3445*1024);
 for(const pattern of [/data-mcp-html="([^"]+)" data-mcp-size="(\d+)"/g,/data-mcp-css="([^"]+)" data-size="(\d+)"/g]){
   const sections=Array.from(html.matchAll(pattern));
   assert.ok(sections.length);
   for(const [,payload,size] of sections)assert.equal(inflateRawSync(Buffer.from(payload,'base64')).length,Number(size));
 }
});
