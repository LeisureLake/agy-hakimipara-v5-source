import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {developerPack} from './core/v5/developer-zip.js';

export async function officialPackages(){
  const catalog = 'market-catalog/index.json';
  const index = JSON.parse(await readFile('resources/'+catalog,'utf8')) as {modules: Array<{id:string}>};
  const files = new Map<string,Uint8Array>();
  for(const id of ['idiom-analyzer','video-extractor','repeat-chain','search-ranking','music-policy','fact-check-policy','sticker-learning']){
    const entries=new Map<string,Uint8Array>();
    for(const name of ['extension.json','index.mjs','README.md','LICENSE']){
      const content=await readFile('plugins/'+id+'/'+name,'utf8');
      entries.set(name,Buffer.from(content.replaceAll('\r\n','\n')));
    }
    const manifest=JSON.parse(new TextDecoder().decode(entries.get('extension.json')));
    if(manifest.id!==id || !/^\d+\.\d+\.\d+$/.test(manifest.version) || index.modules.some(item=>item.id===id))
      throw Error('Invalid bundled plugin: '+id);
    const bytes=developerPack(entries);
    const path='packages/'+id+'-v'+manifest.version+'.zip';
    const entry={...manifest,path,capsuleId:id,capsuleLabel:manifest.name,sizeBytes:bytes.byteLength,sha256:createHash('sha256').update(bytes).digest('hex'),
      requires:[],tags:['官方','可选']};
    index.modules.push(entry);
    files.set('market-catalog/'+path,bytes);
  }
  files.set(catalog,Buffer.from(JSON.stringify(index,null,2)+'\n'));
  return files;
}
