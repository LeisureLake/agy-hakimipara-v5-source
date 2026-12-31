import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {developerPack,developerUnpack} from '../.runtime-ts/src/v5/developer-zip.js';
import {developerCheck} from '../.runtime-ts/src/v5/developer-check.js';
import {auditExtensionFileEntries} from '../.runtime-ts/src/extension-publisher.js';

export async function packOfficial(id, version){
  assert.ok(['idiom-analyzer','video-extractor','repeat-chain','search-ranking','music-policy','fact-check-policy','sticker-learning'].includes(id));
  const files=new Map();
  for(const name of ['extension.json','index.mjs','README.md','LICENSE']){
    const bytes=await readFile(new URL('../plugins/'+id+'/'+name,import.meta.url));
    files.set(name,Buffer.from(bytes.toString('utf8').replaceAll('\r\n','\n')));
  }
  const manifest=JSON.parse(files.get('extension.json'));
  assert.equal(manifest.id,id);
  assert.match(manifest.version,/^\d+\.\d+\.\d+$/);
  if(version){
    const next=JSON.stringify(version);
    files.set('extension.json',Buffer.from(JSON.stringify({...manifest,version})));
    files.set('index.mjs',Buffer.from(files.get('index.mjs').toString().replace(/version:\s*['"]1\.0\.0['"]/,'version: '+next)));
  }
  const bytes=Buffer.from(developerPack(files));
  const unpacked=await developerUnpack(bytes);
  for(const [name,data] of files)assert.deepEqual(Buffer.from(unpacked.get(name)),data);
  assert.deepEqual(developerCheck(unpacked,true).findings,[]);
  assert.deepEqual(auditExtensionFileEntries(id,files).errors,[]);
  return {id,version:version??manifest.version,bytes,sha256:createHash('sha256').update(bytes).digest('hex')};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const folder=resolve('.data/official118');
  await mkdir(folder,{recursive:true});
  const checks=[];
  for(const id of ['idiom-analyzer','video-extractor','repeat-chain','search-ranking','music-policy','fact-check-policy','sticker-learning']){
    const {bytes,version,sha256}=await packOfficial(id);
    const file=id+'-'+version+'.zip';
    await writeFile(join(folder,file),bytes);
    checks.push(sha256+'  '+file);
  }
  await writeFile(join(folder,'SHA256SUMS'),checks.join('\n')+'\n');
  console.log(checks.join('\n'));
}
