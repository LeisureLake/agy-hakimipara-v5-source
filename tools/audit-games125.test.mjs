import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {deckPacks} from './pack-deck120.mjs';
import {createTrpgDeckManager} from '../.runtime-ts/src/trpg-deck.js';
import {handleTrpgCommand} from '../.runtime-ts/src/trpg-dice.js';
import {createTrpgRoutes} from '../.runtime-ts/src/routes/trpg.js';
import {createTabletopGameManager} from '../.runtime-ts/src/tabletop-games.js';
import {createTabletopRoutes} from '../.runtime-ts/src/routes/tabletop.js';

async function sandbox(t){
  const dir=await mkdtemp(join(tmpdir(),'games125-'));
  const decks=createTrpgDeckManager(dir);
  const tabletop=createTabletopGameManager(dir);
  t.after(async()=>{tabletop.close();await rm(dir,{recursive:true,force:true,maxRetries:4})});
  const ctx={trpgStore:{decks,tabletop},cfg:{}};
  const paths={
    'tabletop/packs':createTabletopRoutes(ctx),
    'trpg/decks':createTrpgRoutes(ctx),
  };
  async function post(path,action,body){
    let result;
    const url=new URL('http://localhost/api/'+path+'/'+action);
    const ok=await paths[path]({method:'POST',headers:{}},{},url,{
      readBody:async()=>body,sendJson:r=>{result=r},
    });
    assert.equal(ok,true);
    assert.equal(result.ok,true,result.error);
    return result;
  }
  return {dir,post,decks,tabletop};
}

test('Cloud Rail one-shot imports from the release deck set, supports the real TRPG command and removes cleanly',async t=>{
  const {dir,post,decks}=await sandbox(t);
  const fileName='hakimi-cloud-rail.json';
  const base=await deckPacks(),all=await deckPacks({includeAdventures:true});
  assert.equal(all.size,base.size+1);
  for(const [key,value] of base)assert.equal(all.get(key),value);
  const content=all.get(fileName);
  assert.ok(content);
  const before=decks.listDecks();
  const result=await post('trpg/decks','upload',{fileName,content});
  const keys=['云轨委托','云轨险情','云轨抉择','云轨尾声'];
  assert.deepEqual(new Set(result.deck.publicKeys),new Set(keys));
  const action=text=>handleTrpgCommand({
    text,userId:'8001',sessionKey:'qq:group:1125',config:{enabled:true,allowGroups:['1125']},
    store:{decks,isSessionBotMuted:()=>false,isBotListed:()=>false},
  });
  for(const key of keys){
    const draw=action('.draw '+key);
    assert.ok(draw.handled&&draw.publicReply.includes(key));
    assert.doesNotMatch(draw.publicReply,/\{[^}]+\}|\[\d+d\d+\]/);
  }
  assert.equal(createTrpgDeckManager(dir).draw(keys[1],{count:2}).results.length,2);
  assert.equal((await post('trpg/decks','delete',{id:fileName})).deleted,true);
  assert.match(action('.draw 云轨委托').publicReply,/未找到牌组/);
  assert.deepEqual(decks.listDecks(),before);
});

test('Museum pack serves both games from a single install, keeps active mysteries and restores the bank on removal',async t=>{
  const {tabletop,post}=await sandbox(t);
  const fileName='hakimi-museum.json';
  const content=await readFile(new URL('../plugins/tabletop/'+fileName,import.meta.url),'utf8');
  const {soups,undercover}=JSON.parse(content);
  const before=tabletop.getStatusSnapshot().bank;
  const {pack}=await post('tabletop/packs','upload',{fileName,content});
  assert.equal(pack.soupCount,4);
  assert.equal(pack.pairCount,8);
  const play=(sessionKey,text,userId='7001')=>tabletop.handleIncomingMessage({
    sessionKey,userId,text,config:{enabled:true,aiHost:false},senderName:'player-'+userId,
  });
  for(const [i,s] of soups.entries()){
    const key='group:'+String(9020+i);
    const opening=play(key,'.海龟汤 '+s.title).publicReply;
    assert.ok(opening.includes(s.surface)&&!opening.includes(s.bottom));
    assert.equal(s.hints.length,3);
    assert.ok(play(key,'.提示').publicReply.includes(s.hints[0]));
    assert.match(play(key,'.猜 '+s.answerKeywords[0][0]+'有关').publicReply,/未拼齐/);
  }
  const room='group:9040';
  play(room,'.谁是卧底 博物馆奇物');
  for(const uid of ['7002','7003'])play(room,'.上桌',uid);
  const deal=play(room,'.发牌');
  assert.equal(deal.privateReplies.length,3);
  const words=new Set(deal.privateReplies.map(r=>r.text.match(/底词是：【(.+?)】/)[1]));
  assert.equal(words.size,2);
  assert.ok(undercover.some(([a,b])=>words.has(a)&&words.has(b)));
  for(const word of words)assert.ok(!deal.publicReply.includes(word));
  assert.equal((await post('tabletop/packs','delete',{id:fileName})).deleted,true);
  assert.deepEqual(tabletop.getStatusSnapshot().bank,before);
  for(const [i,s] of soups.entries()){
    const guess=play('group:'+String(9020+i),'.猜 '+s.bottom);
    assert.ok(guess.publicReply.includes(s.bottom),s.title);
  }
});
