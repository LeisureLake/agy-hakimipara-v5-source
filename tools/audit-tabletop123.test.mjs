import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runInNewContext} from 'node:vm';
import {createTabletopGameManager} from '../.runtime-ts/src/tabletop-games.js';
import {createTabletopRoutes} from '../.runtime-ts/src/routes/tabletop.js';

const gameConfig={enabled:true,aiHost:false};
const soupFile='hakimi-night-shift.json',pairFile='hakimi-arcade.json';
const packText=name=>readFile(new URL('../plugins/tabletop/'+name,import.meta.url),'utf8');

test('console upload receipt reports the new pair count, supports old fields and clears the picker',async()=>{
  const source=await readFile(new URL('../.runtime-ts/public/views/v5-tabletop-options.js',import.meta.url),'utf8');
  for(const pack of [{pairCount:16},{undercoverCount:16},{pairCount:0,undercoverCount:16}]){
    let change;
    const msg={};
    const input={addEventListener(name,callback){if(name==='change')change=callback}};
    const elements={v2TabletopPackFileInput:input,v2TabletopPackMsg:msg};
    const api=async url=>url.endsWith('/upload')?{ok:true,pack}:{ok:false};
    runInNewContext(source,{document:{getElementById:id=>elements[id]},api});
    const target={value:'selected',files:[{name:pairFile,text:async()=>'{}'}]};
    await change({target});
    assert.equal(target.value,'');
    assert.equal(msg.className,'meta ok');
    assert.ok(msg.textContent.includes('卧底词 '+(pack.pairCount??pack.undercoverCount)));
  }
});

async function sessions(t){
  const dir=await mkdtemp(join(tmpdir(),'tabletop123-'));
  const store={tabletop:createTabletopGameManager(dir)};
  t.after(async()=>{store.tabletop.close();await rm(dir,{recursive:true,force:true,maxRetries:4})});
  const route=createTabletopRoutes({trpgStore:store,cfg:{socialV2:{tabletop:gameConfig}}});
  async function request(path,body,headers={}){
    let data;
    const req={method:body?'POST':'GET',headers};
    const url=new URL('http://localhost/api/tabletop/'+path);
    assert.equal(await route(req,{},url,{readBody:async()=>body,sendJson:(r,status=200)=>{data={...r,status}}}),true);
    return data;
  }
  return {
    request,
    restart(){store.tabletop.close();store.tabletop=createTabletopGameManager(dir)},
    upload:(fileName,content)=>request('packs/upload',{fileName,content}),
    remove:id=>request('packs/delete',{id}),
    turn:(sessionKey,text,userId='100',kind='group')=>store.tabletop.handleIncomingMessage({
      sessionKey,userId,kind,text,config:gameConfig,senderName:'player-'+userId,
    }),
  };
}

test('every Night Shift mystery is selectable, playable offline, and solvable without free reveals',async t=>{
  const {turn,upload,request}=await sessions(t);
  const content=await packText(soupFile);
  const {soups}=JSON.parse(content);
  assert.equal(soups.length,6);
  assert.equal(new Set(soups.map(s=>s.id)).size,6);
  assert.equal((await upload(soupFile,content)).pack.soupCount,soups.length);
  for(const s of soups){
    const ask=text=>turn('group:200',text).publicReply;
    const open=ask('.海龟汤 '+s.title);
    assert.ok(open.includes(s.surface),s.title);
    assert.ok(!open.includes(s.bottom));
    assert.equal(s.hints.length,3);
    assert.match(ask('.问 '+s.yesKeywords[0]+'吗'),/是！/);
    assert.match(ask('.问 '+s.noKeywords[0]+'吗'),/不是。/);
    for(const hint of s.hints)assert.ok(ask('.提示').includes(hint));
    assert.match(ask('.猜 '+s.answerKeywords[0][0]+'有关'),/未拼齐/);
    assert.ok(ask('.猜 '+s.bottom).includes(s.bottom),s.title);
  }
  assert.deepEqual((await request('status')).activeTables,[]);
});

test('admin import, overwrite, deletion and restart preserve snapshots held by separate groups',async t=>{
  const {turn,request,upload,restart,remove}=await sessions(t);
  const content=await packText(soupFile);
  const original=JSON.parse(content).soups[0];
  const replacement={...original,surface:'新版谜面',bottom:'新版谜底'};
  const before=(await request('status')).bank;
  assert.equal((await request('packs/upload',{fileName:soupFile,content},{'x-agent-call':'1'})).status,403);
  assert.ok((await upload(soupFile,content)).ok);
  assert.ok(turn('group:300','.海龟汤 '+original.title).publicReply.includes(original.surface));
  assert.equal((await upload(soupFile,'{}')).status,400);
  restart();
  assert.equal((await request('status')).bank.soupCount,before.soupCount+6);
  const changed=await upload(soupFile,{soups:[replacement]});
  assert.equal(changed.bank.soupCount,before.soupCount+1);
  assert.match(turn('group:301','.海龟汤 '+original.title).publicReply,/新版谜面/);
  assert.equal((await request('packs/delete',{id:soupFile},{'x-agent-token':'test'})).status,403);
  assert.equal((await remove(soupFile)).deleted,true);
  assert.equal((await remove(soupFile)).deleted,false);
  restart();
  assert.deepEqual((await request('status')).bank,before);
  assert.ok(turn('group:300','.公布汤底').publicReply.includes(original.bottom));
  assert.match(turn('group:301','.公布汤底').publicReply,/新版谜底/);
});

test('undercover cards remain private and stable across content removal and restart',async t=>{
  const {turn,request,upload,restart,remove}=await sessions(t);
  const content=await packText(pairFile);
  const {undercover}=JSON.parse(content);
  const loaded=await upload(pairFile,content);
  assert.equal(loaded.pack.pairCount,16);
  assert.equal(new Set(undercover.flatMap(([a,b])=>[a,b])).size,32);
  restart();
  const group='group:400';
  const category=undercover[0][2];
  turn(group,'.谁是卧底 '+category);
  for(const user of ['101','102'])turn(group,'.上桌',user);
  const deal=turn(group,'.发牌');
  assert.equal(deal.privateReplies.length,3);
  const drawn=undercover.find(([a,b])=>deal.privateReplies.some(p=>p.text.includes('【'+a+'】'))&&
    deal.privateReplies.some(p=>p.text.includes('【'+b+'】')));
  assert.equal(drawn[2],category);
  assert.equal((await remove(pairFile)).deleted,true);
  restart();
  const publicView=deal.publicReply+JSON.stringify(await request('status'));
  for(const p of deal.privateReplies){
    const word=drawn.slice(0,2).find(w=>p.text.includes('【'+w+'】'));
    assert.ok(word&&!publicView.includes(word));
    const own=turn('private:'+p.userId,'.查词',p.userId,'private');
    assert.ok(own.publicReply.includes('【'+word+'】'));
  }
  const outsider=turn('private:999','.查词','999','private');
  for(const w of drawn.slice(0,2))assert.ok(!JSON.stringify(outsider).includes(w));
});
