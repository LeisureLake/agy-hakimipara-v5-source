import {readFile,writeFile,mkdir,copyFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {resolve,join} from 'node:path';
import assert from 'node:assert/strict';
import {parseSealDeckContent} from '../.runtime-ts/src/trpg-deck.js';

const topics=[
  ['fortune','今日运势','_幸运物'],
  ['menu','今天吃什么','_主食','_配菜小食'],
  ['tarot','塔罗牌'],
  ['clues','调查线索'],
  ['encounters','随机遭遇'],
];

// Export literals as data only. Refuse an unfamiliar build instead of evaluating
// a source fragment or silently leaving new groups out of a distribution.
export async function deckPacks({includeAdventures=false}={}){
  const source=await readFile(new URL('../.runtime-ts/src/trpg-deck.js',import.meta.url),'utf8');
  const literal=source.match(/const BUILTIN_STARTER_DECK_RAW = Object\.freeze\((\{[\s\S]*?\n\})\);/)?.[1];
  assert.ok(literal,'未找到内置牌堆，请复核当前构建的静态内容格式');
  const {meta,groups}=parseSealDeckContent(literal,'starter.yml');
  assert.deepEqual(new Set(topics.flatMap(([, ...keys])=>keys)),new Set(groups.keys()));
  const packs=new Map();
  for(const [name,key,...hidden] of topics){
    const content={_title:'基础牌堆 · '+key,_author:meta.author,_version:meta.version,
      ...Object.fromEntries([key,...hidden].map(k=>[k,groups.get(k)]))};
    packs.set('hakimi-'+name+'.json',JSON.stringify(content,null,2)+'\n');
  }
  const originals=['hakimi-fogport.json','hakimi-narrative-die.json'];
  if(includeAdventures)originals.push('hakimi-cloud-rail.json');
  for(const file of originals){
    packs.set(file,(await readFile(new URL('../plugins/decks/'+file,import.meta.url),'utf8')).replaceAll('\r\n','\n'));
  }
  for(const [id,text] of packs){
    assert.ok(parseSealDeckContent(text,id).publicKeys.length);
    JSON.parse(text);
  }
  return packs;
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const dir=resolve('.data/decks120');
  await mkdir(dir,{recursive:true});
  await copyFile(new URL('../plugins/decks/README.md',import.meta.url),join(dir,'README.md'));
  const checks=[];
  for(const [id,text] of await deckPacks({includeAdventures:true})){
    await writeFile(join(dir,id),text);
    checks.push(createHash('sha256').update(text).digest('hex')+'  '+id);
  }
  await writeFile(join(dir,'SHA256SUMS'),checks.join('\n')+'\n');
  console.log(checks.join('\n'));
}
