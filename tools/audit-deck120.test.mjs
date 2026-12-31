import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash} from 'node:crypto';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runInNewContext} from 'node:vm';
import {handleTrpgCommand} from '../.runtime-ts/src/trpg-dice.js';
import {createTrpgRoutes} from '../.runtime-ts/src/routes/trpg.js';
import {createTrpgDeckManager} from '../.runtime-ts/src/trpg-deck.js';

async function setup(t) {
  const dir=await mkdtemp(join(tmpdir(),'deck120-'));
  t.after(()=>rm(dir,{recursive:true,force:true,maxRetries:3}));
  const decks=createTrpgDeckManager(dir);
  const route=createTrpgRoutes({trpgStore:{decks}});
  async function post(action,body,headers={}){
    let result;
    const handled=await route({method:'POST',headers},{},new URL('http://localhost/api/trpg/decks/'+action),{
      readBody:async()=>body,sendJson:(response,status=200)=>{result={status,...response};},
    });
    assert.ok(handled);
    return result;
  }
  return {dir,decks,post};
}

test('deck file import, pasted update and uninstall wait for explicit console confirmation',async()=>{
  const calls=[],prompts=[],buttons=[];
  const element=()=>({addEventListener(name,fn){this[name]=fn},append(){},appendChild(){},replaceChildren(){}});
  const controls={v2TrpgDecksList:element(),v2TrpgDeckFileInput:element(),v2TrpgDeckPasteSaveBtn:element(),
    v2TrpgDeckNameInput:{value:'a.json'},v2TrpgDeckContentInput:{value:'preserve-me'}};
  const document={getElementById:id=>controls[id],createElement(tag){
    const node=element();
    if(tag==='button')buttons.push(node);
    return node;
  }};
  const context={document,api:async(path,method)=>{if(method==='POST')calls.push(path);return {ok:false}},
    uiConfirm:async message=>{prompts.push(message);return false}};
  runInNewContext(await readFile(new URL('../.runtime-ts/public/views/v5-trpg-options.js',import.meta.url),'utf8'),context);
  context.renderTrpgDecksState({decks:[{id:'a.json',fileName:'a.json'}]});
  const target={files:[{name:'a.json',text:async()=>'{}'}],value:'a.json'};
  await controls.v2TrpgDeckFileInput.change({target});
  await controls.v2TrpgDeckPasteSaveBtn.click();
  await buttons.at(-1).click();
  assert.deepEqual(calls,[]);
  assert.equal(prompts.length,3);
  for(const prompt of prompts)assert.match(prompt,/a\.json/);
  assert.equal(target.value,'');
  assert.equal(controls.v2TrpgDeckContentInput.value,'preserve-me');
  context.uiConfirm=async()=>true;
  context.api=async(path,method,body)=>{
    assert.equal(path,'/api/trpg/decks/upload');
    assert.equal(method,'POST');
    assert.equal(body.fileName,'a.json');
    if(body.content==='preserve-me')controls.v2TrpgDeckContentInput.value='new draft';
    calls.push(body.content);
    return {ok:true};
  };
  await controls.v2TrpgDeckFileInput.change({target});
  await controls.v2TrpgDeckPasteSaveBtn.click();
  assert.deepEqual(calls,['{}','preserve-me']);
  assert.equal(controls.v2TrpgDeckContentInput.value,'new draft');
});

test('native packs hot-install independently, update, restart and roll back over unchanged legacy data',async t=>{
  const {dir,decks,post}=await setup(t);
  const legacy={fileName:'my-table.yaml',content:'老牌组: ["旧牌"]\n'};
  assert.equal((await post('upload',legacy)).ok,true);
  const baseline=decks.listDecks();
  const {deckPacks}=await import('./pack-deck120.mjs');
  const packs=await deckPacks();
  assert.equal(packs.size,7);
  // Reassemble the exported arrays in the published starter's order. Its digest
  // must include exactly the same entries, weights, dice and hidden references.
  const base=baseline[0];
  const groups=Object.assign({},...[...packs.values()].map(text=>JSON.parse(text)));
  const keys=['_幸运物','_主食','_配菜小食',...base.publicKeys];
  const starter={_title:base.title,_author:base.author,_version:base.version,_brief:base.brief,
    ...Object.fromEntries(keys.map(key=>[key,groups[key]]))};
  assert.equal(createHash('sha256').update(JSON.stringify(starter)).digest('hex').slice(0,12),base.sha256);
  const input={fileName:'hakimi-fogport.json',content:packs.get('hakimi-fogport.json')};
  assert.equal((await post('upload',input,{'x-agent-token':'untrusted'})).status,403);
  assert.deepEqual(decks.listDecks(),baseline);
  for(const [fileName,content] of packs){
    const installed=await post('upload',{fileName,content});
    assert.equal(installed.ok,true,installed.error);
    for(const key of installed.deck.publicKeys) {
      const draw=await post('test-draw',{key,playerName:'玩家'});
      assert.equal(draw.ok,true,draw.error);
      assert.doesNotMatch(draw.results[0],/\{[^}]+\}/);
    }
  }
  assert.equal(new Set(decks.listPublicKeys().keys).size,baseline[0].publicKeys.length+4);
  assert.match(decks.handleDrawCommand('2#雾港来信').publicReply,/雾港来信/);
  const update=JSON.stringify({_version:'1.0.1',雾港来信:['只出现一次']});
  assert.equal((await post('upload',{...input,content:update})).ok,true);
  assert.equal((await post('upload',{...input,content:'{'})).ok,false);
  assert.equal((await post('delete',{id:input.fileName},{'x-agent-call':'true'})).status,403);
  assert.deepEqual(createTrpgDeckManager(dir).draw('雾港来信').results,['只出现一次']);
  assert.equal((await post('upload',input)).ok,true);
  assert.notDeepEqual(decks.draw('雾港来信').results,['只出现一次']);
  for(const id of packs.keys()){
    assert.equal((await post('delete',{id})).deleted,true);
    assert.deepEqual(decks.draw('老牌组').results,['旧牌']);
  }
  assert.throws(()=>decks.draw('雾港来信'),/未找到/);
  assert.deepEqual(createTrpgDeckManager(dir).listDecks(),baseline);
  assert.equal(await readFile(join(decks.decksDir,legacy.fileName),'utf8'),legacy.content);
});

test('narrative dice respect TRPG gates and sample every face with replacement',async t=>{
  const {dir,post}=await setup(t);
  const {deckPacks}=await import('./pack-deck120.mjs');
  const fileName='hakimi-narrative-die.json';
  const content=(await deckPacks()).get(fileName);
  assert.ok(content);
  assert.equal((await post('upload',{fileName,content})).ok,true);
  const faces=JSON.parse(content)._哈基米叙事骰面;
  const evaluations=[];
  const decks=createTrpgDeckManager(dir,{rollDiceExpression:expr=>{
    evaluations.push(expr);
    return {total:1};
  }});
  const config={enabled:true,allowGroups:['119120']};
  const store={decks,isSessionBotMuted:()=>false,isBotListed:(_,id)=>id==='111'};
  const command=override=>handleTrpgCommand({
    text:'.draw 3#叙事骰',userId:'110',sessionKey:'qq:group:119120',config,store,...override,
  });
  for(const blocked of [
    {config:{enabled:false}}, {sessionKey:'qq:group:119121'}, {sessionKey:'qq:private:119120'},
    {store:{...store,isSessionBotMuted:()=>true}}, {userId:'111'}, {text:'@其他骰子 .draw 叙事骰'},
  ])assert.equal(command(blocked).handled,false);
  const result=command({});
  assert.equal(result.handled,true);
  const lines=result.publicReply.split('\n').slice(1);
  assert.equal(lines.length,3);
  for(const line of lines)assert.ok(faces.includes(line.slice(4)));
  assert.match(command({text:'.draw 11#叙事骰'}).publicReply,/1~10/);
  // Count eligible candidates instead of relying on repeated random outcomes.
  const measured=JSON.parse(content);
  measured._哈基米叙事骰面=faces.map((s,i)=>'::[1d'+(i+1)+']::'+s);
  decks.saveDeckFile({fileName,content:measured});
  command({});
  assert.deepEqual(evaluations,Array(3).fill(faces.map((_,i)=>'1d'+(i+1))).flat());
  assert.equal(decks.deleteDeckFile(fileName),true);
  assert.match(command({}).publicReply,/未找到牌组/);
  assert.equal(command({text:'.r 1d6'}).handled,true);
});
