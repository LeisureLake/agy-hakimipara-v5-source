// Build an offline pair of stamps for a verified overlay. Never touch the installed plugin.
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {writeInstallMetadata} from '../.runtime-ts/scripts/install-local.mjs';
import {verifyPluginRuntimeFiles} from '../.runtime-ts/src/install-manifest.js';

const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
export async function prepareBeta({modules,commit,totals},csv,build,folder) {
  assert.equal(totals.pass,196);
  assert.equal(totals.groups,196);
  for (const k of ['skipped','failed','cancelled','todo','timedOut','missing']) assert.equal(totals[k],0);
  assert.match(commit,/^[a-f0-9]{40}$/);
  const rows=csv.trim().split(/\r?\n/).slice(1).map(line=>line.split(','));
  assert.equal(rows.length,modules.files);
  assert.equal(new Set(rows.map(row=>row[0])).size,975);
  const h=createHash('sha256');
  const dir=await fs.realpath(build);
  verifyPluginRuntimeFiles(dir,{requireFull:true,includeDeps:true});
  for(const row of rows.sort(([a],[b])=>a<b?-1:a>b?1:0)){
    const destination=path.resolve(dir,row[0]);
    assert.ok(destination.startsWith(dir+path.sep));
    assert.equal(await fs.realpath(destination),destination);
    const hash=createHash('sha256').update(await fs.readFile(destination)).digest();
    assert.equal(hash.toString('hex'),row[6],row[0]);
    h.update(row[0]).update(Buffer.from([0])).update(hash);
  }
  const local={source:commit,release:'local/architecture-87',moduleSetSha256:h.digest('hex'),
    build:'standalone',suite:'v4.9.10',passed:196};
  await fs.mkdir(folder);
  writeInstallMetadata(folder);
  const file=path.join(folder,'.install-meta.json');
  const meta=JSON.parse(await fs.readFile(file,'utf8'));
  assert.equal(meta.channel,'beta');
  await fs.writeFile(file,JSON.stringify({...meta,commitSha:commit,method:'local-overlay'},null,2)+'\n');
  await fs.writeFile(path.join(folder,'.local-build.json'),JSON.stringify(local,null,2)+'\n',{flag:'wx'});
  return local;
}
if(process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url){
  const read=name=>fs.readFile(path.join(root,'docs',name),'utf8');
  const out=path.join(root,'.data','overlay87-'+Date.now());
  const result=await prepareBeta(JSON.parse(await read('architecture87-tests.json')),await read('architecture87-modules.csv'),
    path.join(root,'.runtime-ts'),out);
  console.log(path.basename(out),result.moduleSetSha256);
}
