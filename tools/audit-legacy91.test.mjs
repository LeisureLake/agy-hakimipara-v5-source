import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import {join} from 'node:path';
import {listCandidateExtensionFiles,scanHostExtensions} from '../.runtime-ts/src/plugin-host.js';

test('legacy directory fallback agrees with live discovery, no plugin execution',async t=>{
 const root=await fs.mkdtemp(join(os.tmpdir(),'legacy91-'));
 t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const folder=join(root,'legacy');
 await fs.mkdir(folder);
 await fs.writeFile(join(folder,'extension.json'),JSON.stringify({id:'legacy',entry:'missing.mjs'}));
 const check=async names=>{
  assert.deepEqual(listCandidateExtensionFiles(root).map(d=>d.name),names);
  assert.deepEqual((await scanHostExtensions(root)).map(d=>d.name),names);
 };
 await check([]);
 await fs.writeFile(join(folder,'index.js'),'throw Error("must not run")');
 await check(['legacy']);
 await fs.rename(join(folder,'index.js'),join(folder,'index.mjs'));
 await check(['legacy']);
});
