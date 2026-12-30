import {test} from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import {mkdtemp,rm} from 'node:fs/promises';
import {createOwnerRuntime,ownerSettings} from '../.runtime-ts/src/v5/owner-control.js';
import {createOwnerGroupBridge} from '../.runtime-ts/src/v5/owner-group-bridge.js';

async function fixture(t,opts={}) {
  const dir=await mkdtemp(path.join(os.tmpdir(),'owner-query87-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const a={id:'100',name:'项目群',mode:'both',recent:true,history:true,replies:true,
    memory:true,send:true,share:true,...opts};
  const b={...a,id:'200',name:'测试群'};
  let seq=0;
  const h={rows:[],reads:[],out:[],role:'r',groups:[a,b]};
  const receive=createOwnerRuntime(dir,{
    owner:()=> '66',bot:()=> '77',role:()=>h.role,allowed:()=>true,current:()=>true,
    groups:async()=>h.groups,member:async()=>true,
    rows:id=>{h.reads.push(id);return id==='100'?h.rows:[];},
    deliver:async(key,text,reply,active)=>{
      assert.ok(active());
      const id=String(++seq);
      h.out.push({key,text,id,reply});
      return id;
    }
  });
  const {policy}=await ownerSettings(dir);
  await ownerSettings(dir,{policy:{...policy,enabled:true,groups:h.groups}});
  h.add=(id,plain,sender='乙',fields={})=>h.rows.push({messageId:String(id),time:Date.now(),plain,
    sender,controlRole:'r',controlBot:'77',...fields});
  h.ask=async(text,replyTo)=>{
    const start=h.out.length;
    const handled=await receive({text,kind:'private',sessionKey:'qq:private:66',platform:'qq',
      senderId:'66',botId:'77',messageId:String(++seq),replyTo});
    assert.ok(handled,text);
    assert.ok(h.out.length>start,text);
    return h.out.at(-1);
  };
  h.chat=(text,replyTo)=>receive({text,kind:'private',sessionKey:'qq:private:66',platform:'qq',
    senderId:'66',botId:'77',messageId:String(++seq),replyTo});
  return h;
}

test('D1 search strips the request scaffolding while preserving keyword numbers, punctuation and subject',async t=>{
  const h=await fixture(t);
  h.add(1,'测试版本 100 alpha');
  h.add(2,'测试版本 beta');
  h.add(3,'其他');
  for(const text of ['搜索项目群关于测试版本的消息','查一下项目群里关于“测试版本”的记录？','检索项目群历史：测试版本']){
    const res=await h.ask(text);
    assert.match(res.text,/alpha/,text);
    assert.match(res.text,/beta/,text);
    assert.doesNotMatch(res.text,/其他/);
  }
  const exact=await h.ask('搜索群号100关于测试版本 100的消息');
  assert.match(exact.text,/alpha/);
  assert.doesNotMatch(exact.text,/beta/);
  assert.deepEqual(h.reads,['100','100','100','100']);
});

test('D2 natural questions, activity counts and replies require an explicit source',async t=>{
  const h=await fixture(t);
  h.add(1,'A','甲');
  h.add(2,'B','乙');
  h.add(3,'C','甲');
  h.add(4,'nonmatching','丙',{controlRole:'other'});
  for(const text of ['看看项目群最近在聊什么','查项目群最近十条','今天项目群发生了什么','请帮我看看项目群今天发生了什么？']){
    assert.match((await h.ask(text)).text,/C/,text);
  }
  const list=await h.ask('项目群最近谁比较活跃');
  assert.match(list.text,/甲.*2\s*条[\s\S]*乙.*1\s*条/);
  assert.doesNotMatch(list.text,/丙|nonmatching/);
  const draft=await h.ask('给项目群发：八点到');
  const receipt=await h.ask(draft.text.match(/确认发送 [\da-f]{16}/)[0]);
  h.add(5,'不相关的发言');
  h.add(6,'八点半吧','乙',{controlReply:h.out.at(-2).id});
  const request='帮我看看刚才他们怎么回复的';
  const prior=h.reads.length;
  assert.match((await h.ask(request)).text,/回执/);
  assert.equal(h.reads.length,prior);
  const replies=await h.ask(request,receipt.id);
  assert.match(replies.text,/八点半吧/);
  assert.doesNotMatch(replies.text,/不相关/);
  const share=await h.ask('记住，项目群周五八点开会，只在这个群生效');
  await h.ask(share.text.match(/确认记忆 [\da-f]{16}/)[0]);
  assert.match((await h.ask('查一下项目群的授权记忆')).text,/周五八点开会/);
});

test('D2 mentions, opinions, quoted instructions, ambiguous targets and unrelated followups never read',async t=>{
  const h=await fixture(t);
  h.add(101,'secret');
  const receipt=await h.ask('查项目群');
  for(const text of ['今天项目群好热闹呀','我在项目群看到一条消息','看起来项目群很活跃','项目群最近谁比较活跃我也不知道',
    '看看项目群这个名字怎么样','项目群刚才说要看项目群','不要查项目群','“今天项目群发生了什么”','看电影吗','看看明天天气',
    '查一下物流','再聊一聊','查找刚才的私聊','翻译这句话','看看测试群最近十条','查群号999','再往前看看 #0000000000000000']){
    await h.chat(text,receipt.id);
  }
  for(const text of ['项目群最近谁比较活跃我也不知道','今天项目群很活跃','看看项目群这个名字怎么样','查一下物流',
    '再往前看看','只看刚才之后的新消息','看看项目群和未授权群','群里回复我说看看项目群'])await h.chat(text);
  assert.deepEqual(h.reads,['100']);
});

test('D2 explicit date and memory scope remain inside the grant; search never falls back to recent',async()=>{
  const now=Date.parse('2026-08-03T12:00:00+08:00');
  const grant={id:'10',name:'项目群',mode:'both',hours:36,recent:true,history:true,replies:true,memory:true,send:true,share:true};
  const reads=[];
  const service=createOwnerGroupBridge({policy:()=>({ownerId:'4',botId:'5',version:'v1',enabled:true,groups:[grant]}),
    role:()=> 'r',allowed:()=>true,now:()=>now,read:async q=>{reads.push(q);return [];}});
  let n=0;
  const ask=text=>service.handle({platform:'qq',kind:'private',botId:'5',senderId:'4',sessionKey:'qq:private:4',messageId:String(++n),text});
  await ask('今天项目群发生了什么');
  assert.equal(reads.at(-1).since,now-12*3600000);
  await ask('昨天项目群聊了什么？');
  assert.equal(reads.at(-1).until,now-12*3600000-1);
  for(const [term,scope] of [['长期记忆','longTerm'],['授权记忆','shared'],['记忆','all']]){
    await ask('查一下项目群的'+term);
    assert.equal(reads.at(-1).memoryScope,scope);
  }
  grant.history=false;
  const before=reads.length;
  await ask('查项目群关于上线的消息');
  await ask('搜索项目群关于新消息的记录');
  await ask('查项目群昨天的聊天记录');
  assert.equal(reads.length,before);
});

test('D4 incremental query 101 → 102..111, stable on empty poll, repeated updates and earlier pages',async t=>{
  const h=await fixture(t);
  h.add(101,'M101');
  const first=await h.ask('查项目群最近十条');
  for(let i=102;i<=111;i++)h.add(i,'M'+i);
  for(const cmd of ['继续看新消息','只看刚才之后的新消息']){
    const next=await h.ask(cmd,first.id);
    for(let i=102;i<=111;i++)assert.match(next.text,new RegExp('M'+i));
    assert.doesNotMatch(next.text,/M101/);
    const earlier=await h.ask('再往前看看',next.id);
    assert.match(earlier.text,/M101/);
    assert.doesNotMatch(earlier.text,/M102|M111/);
  }
  const latest=await h.ask('继续看新消息',first.id);
  const empty=await h.ask('继续看新消息',latest.id);
  h.add(112,'M112');
  const more=await h.ask('只看刚才之后的新消息',empty.id);
  assert.match(more.text,/M112/);
  assert.doesNotMatch(more.text,/M111/);
  h.role='another';
  const prior=h.reads.length;
  await h.ask('继续看新消息',first.id);
  assert.equal(h.reads.length,prior);
});

test('D4 explicit incremental reads respect the per-page cap and never widen the original search',async t=>{
  const h=await fixture(t,{limit:2});
  h.add(101,'match101');
  const first=await h.ask('搜索项目群历史：match');
  h.add(102,'match102');
  h.add(103,'other');
  h.add(104,'match104');
  h.add(105,'match105');
  const next=await h.ask('继续看新消息',first.id);
  assert.match(next.text,/match102/);
  assert.match(next.text,/match104/);
  assert.doesNotMatch(next.text,/match101|other|match105/);
  const end=await h.ask('继续看新消息',next.id);
  assert.match(end.text,/match105/);
  assert.doesNotMatch(end.text,/match104|other/);
});

test('conflicting quoted and explicit receipts never retarget queries or drafts',async t=>{
  const h=await fixture(t);
  h.add(1,'groupA');
  const a=await h.ask('查项目群');
  const b=await h.ask('查测试群');
  const token=b.text.match(/#[a-f0-9]{16}/)[0];
  const count=h.reads.length;
  for(const cmd of ['继续看新消息 '+token,'看看测试群 '+token,'群里只说内容 '+token]){
    const reply=await h.ask(cmd,a.id);
    assert.doesNotMatch(reply.text,/groupA|确认发送/);
  }
  assert.equal(h.reads.length,count);
});

test('D4 truncation never advances past undisplayed rows or broadens a recalled anchor',async t=>{
  const h=await fixture(t);
  h.add(1,'start');
  const first=await h.ask('查看项目群最近一条');
  h.add(2,'second'+'甲'.repeat(3000));
  h.add(3,'third');
  const clipped=await h.ask('继续看新消息',first.id);
  assert.match(clipped.text,/second.+\n超出预算/);
  assert.doesNotMatch(clipped.text,/third/);
  assert.ok(Buffer.byteLength(clipped.text.split('\n超出预算')[0].replace('【私聊总控】\n',''))<=1200);
  const rest=await h.ask('只看刚才之后的新消息',clipped.id);
  assert.match(rest.text,/third/);
  assert.doesNotMatch(rest.text,/second|start/);
  h.rows[2].recalled=true;
  h.add(4,'not for a stale cursor');
  const expired=await h.ask('继续看新消息',rest.id);
  assert.doesNotMatch(expired.text,/not for a stale cursor|second|start/);
});
