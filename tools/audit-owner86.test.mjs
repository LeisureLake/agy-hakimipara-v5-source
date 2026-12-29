import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createOwnerGroupBridge} from '../.runtime-ts/src/v5/owner-group-bridge.js';

function fixture() {
  let seq = 0;
  const policy = {enabled:true, botId:'50', ownerId:'60', version:'v1', groups:[
    {id:'100',name:'项目群',mode:'both'}, {id:'200',name:'测试群',mode:'read'}
  ]};
  for (const g of policy.groups) Object.assign(g,{recent:true,history:true,memory:true,replies:true,send:true,share:true});
  const env = {policy, at:Date.now(), allowed:true, role:'甲', read:[], sent:[], saved:[], summaries:[],
    rows:{'100':[{id:'1',text:'A_ONLY',sender:'甲',at:Date.now()-1000}],
          '200':[{id:'2',text:'B_ONLY',sender:'乙',at:Date.now()-2000}]}};
  const ports = {
    now:()=>env.at,policy:()=>policy,allowed:()=>env.allowed,role:()=>env.role,
    async read(q) {env.read.push(q);return env.rows[q.groupId].slice(-q.limit);},
    async send(req) {env.sent.push(req);return {status:'accepted',messageId:'777'};},
    memories:()=>env.saved,
    async saveMemories(rows,active){assert.ok(active());env.saved=rows;},
    async summarize(material){env.summaries.push(material);return '摘要';},
  };
  env.ports = ports;
  env.bridge=createOwnerGroupBridge(ports);
  env.input=(text,extra={})=>env.bridge.handle({platform:'qq',kind:'private',botId:'50',senderId:'60',
    sessionKey:'qq:private:60',messageId:String(++seq),text,...extra});
  return env;
}
function confirmation(preview,kind='发送'){
  const match=preview?.match(new RegExp('确认'+kind+' ([0-9a-f]+)'));
  assert.ok(match,preview);
  return match[0];
}

test('all four modes: no passive read, summary, notification or material in ordinary chats',async()=>{
  for(const mode of ['off','read','control','both']){
    const h=fixture();
    h.policy.groups[0].mode=mode;
    for(let n=0;n<1000;n++)for(const id of ['100','200']){
      assert.equal(await h.input('看看项目群最近十条',{kind:'group',sessionKey:'qq:group:'+id}),null);
    }
    assert.equal(await h.input('今天项目群好热闹呀'),null);
    assert.equal(await h.input('能不能聊聊昨天的事？'),null);
    assert.deepEqual([h.read.length,h.summaries.length,h.sent.length],[0,0,0]);
    await h.input('查项目群最近十条');
    assert.equal(h.read.length,mode==='off'?0:1);
    assert.equal(h.summaries.length,0);
  }
});
test('never authorize by name, quote, linked platform, bot or bare session',async()=>{
  const h=fixture();
  for(const extra of [{senderId:'61'}, {botId:'51'}, {platform:'wechat'}, {sessionKey:'desktop:pet'},
    {kind:'group'}, {sessionKey:'private:60'}, {messageId:''}]){
    assert.equal(await h.input('查项目群',{...extra}),null);
  }
  h.policy.enabled=false;
  await h.input('查项目群'); h.policy.enabled=true;
  h.allowed=false;
  await h.input('查项目群');
  assert.equal(h.read.length,0);
});
test('a single on-demand view and explicit continuation never hydrate ordinary conversation',async()=>{
  const h=fixture();
  const result = await h.input('看看项目群刚刚讨论到哪了');
  assert.match(result,/A_ONLY/);assert.doesNotMatch(result,/B_ONLY/);
  h.bridge.bindReceipt(result,'90');
  for(const text of ['你好','今天吃什么'])assert.equal(await h.input(text),null);
  assert.equal(h.read.length,1);
  assert.equal(h.read[0].limit,10);
  await h.input('看看新消息',{replyTo:'90'});
  assert.equal(h.read.at(-1).after,'1');
  await h.input('总结测试群今天讨论的结论');
  assert.equal(h.summaries.length,1);
  assert.match(h.summaries[0],/B_ONLY/);
  assert.doesNotMatch(h.summaries[0],/A_ONLY/);
});
test('multi-group limits, long content and view paging stay bounded',async()=>{
 const h=fixture();
 h.rows['100']=Array.from({length:20},(_,n)=>({id:String(n+1),at:h.at,text:'同时'.repeat(4000)}));
 const result=await h.input('总结项目群和测试群最近100条');
 assert.equal(h.read.length,2,result);
 assert.ok(h.read.reduce((n,q)=>n+q.limit,0)<=20);
 assert.ok(Buffer.byteLength(h.summaries[0])<=1200);
 assert.match(result,/截断/);
});
test('target must be unambiguous, public body independent, reference tied to a valid page',async()=>{
 const h=fixture();
 h.policy.groups[1].name='项目群';
 await h.input('查项目群');
 assert.equal(h.read.length,0);
 h.policy.groups[1].name='测试群';
 const view=await h.input('查项目群');
 const preview=await h.input('回复项目群第 1 条，说我八点到');
 assert.match(preview,/我八点到/);
 const c=confirmation(preview);
 const [receipt]=await Promise.all([h.input(c),h.input(c)]);
 assert.equal(h.sent.length,1);
 assert.equal(h.sent[0].text,'我八点到');
 assert.equal(h.sent[0].replyTo,'1');
 assert.equal(h.sent[0].groupId,'100');
 h.bridge.bindReceipt(receipt,'90');
 h.rows['100'].push({id:'8',replyTo:'777',at:h.at,text:'新回复'});
 assert.match(await h.input('看看他们怎么回的',{replyTo:'90'}),/新回复/);
 assert.equal(h.read.at(-1).replyTo,'777');
 h.bridge.bindReceipt(view,'91');
 const safe=await h.input('我有私人安排。群里只说八点到',{replyTo:'91'});
 assert.doesNotMatch(safe,/私人安排/);
 await h.input(confirmation(safe));
 assert.equal(h.sent.at(-1).text,'八点到');
 assert.equal(h.saved.length,0);
});
test('no fail-open or implicit group switching',async()=>{
 const h=fixture();
 for(const s of ['给项目群发：<cat-reply>内容</cat-reply>','给项目群发：[CQ:at,qq=all]','给测试群发：内容',
    '把刚才的结论告诉测试群','群里只说八点到','给项目群发：@全体成员','回复项目群第7条，说好']){
    assert.doesNotMatch(String(await h.input(s)),/确认发送 [0-9a-f]+/);
 }
 assert.equal(h.sent.length,0);
 assert.equal(h.read.length,0);
});
test('single purpose confirmations, independent scopes and default-deny expiry',async()=>{
 const h=fixture();
 const preview=await h.input('记住，项目群周五八点开会，只在这个群生效');
 const c=confirmation(preview,'记忆');
 await h.input(c.replace('记忆','发送'));
 assert.equal(h.saved.length,0);
 await h.input(c);
 assert.equal(h.saved.length,1);
 assert.deepEqual(h.bridge.recall('100'),['周五八点开会']);
 assert.deepEqual(h.bridge.recall('200'),[]);
 assert.deepEqual(h.bridge.recall('wechat:group:100'),[]);
 h.bridge=createOwnerGroupBridge(h.ports);
 assert.deepEqual(h.bridge.recall('100'),['周五八点开会']);
 h.role='乙';
 assert.deepEqual(h.bridge.recall('100'),[]);
 h.role='甲';h.policy.version='v2';
 assert.deepEqual(h.bridge.recall('100'),[]);
 assert.equal(h.sent.length,0);
});
test('late queued work is invalid after revocation, role changes or expiry',async()=>{
 for(const change of [h=>h.policy.enabled=false,h=>h.policy.version='v2',h=>h.allowed=false,
   h=>h.role='乙',h=>h.at+=600000,h=>h.policy.groups[0].paused=true,h=>h.policy.groups[0].expiresAt=h.at]){
  const h=fixture();
  const c=confirmation(await h.input('给项目群发：测试'));
  change(h);await h.input(c);assert.equal(h.sent.length,0);
 }
 const h=fixture();
 const gate=Promise.withResolvers();
 h.ports.read=async()=>gate.promise;
 const pending=h.input('查项目群');
 h.bridge.invalidate();
 gate.resolve(h.rows['100']);
 assert.doesNotMatch(String(await pending),/A_ONLY/);
});

test('malformed settings fail closed and old confirmations cannot change purpose',async()=>{
 for(const breakPolicy of [
   g=>delete g.send, g=>delete g.share, g=>g.mode='unknown', g=>g.hours=721,
   g=>g.limit=0, g=>g.id='9007199254740993',g=>g.paused='false',g=>g.expiresAt=-1,
 ]){
  const h=fixture();
  const c=confirmation(await h.input('给项目群发：好'));
  breakPolicy(h.policy.groups[0]);
  await h.input(c);await h.input('查项目群');
  assert.equal(h.sent.length+h.read.length,0);
 }
 const h=fixture();
 const old=confirmation(await h.input('给项目群发：旧稿'));
 const revised=confirmation(await h.input('给项目群发：新版'));
 await h.input(old);
 assert.equal(h.sent.length,0);
 h.ports.send=async q=>{h.sent.push(q);throw Error('timeout');};
 assert.match(await h.input(revised),/结果未知/);
 await h.input(revised);
 assert.deepEqual(h.sent.map(q=>q.text),['新版']);
});

test('concurrent drafts have separate queues and private results recheck grants at delivery',async()=>{
 const h=fixture();
 h.policy.groups[1].mode='control';
 const a=confirmation(await h.input('给项目群发：A_ONLY'));
 const b=confirmation(await h.input('给测试群发：B_ONLY'));
 await Promise.all([h.input(b),h.input(a),h.input(b)]);
 assert.deepEqual(h.sent.map(q=>q.groupId+q.text).sort(),['100A_ONLY','200B_ONLY']);
 let guard;
 await h.input('查项目群',{guardResult:f=>{guard=f;}});
 assert.ok(guard());
 h.role='new';
 assert.equal(guard(),false);
});
test('same group cannot reuse a cursor across roles, duplicate names or an invalid reply',async()=>{
 const h=fixture();
 const first=await h.input('查项目群');
 h.bridge.bindReceipt(first,'10');
 for(const [command,replyTo] of [['查测试群','10'],['查项目群','11'],['看看他们怎么回的','10']]) {
   await h.input(command,{replyTo});
 }
 assert.equal(h.read.length,1);
 h.role='changed';await h.input('下一页',{replyTo:'10'});
 assert.equal(h.read.length,1);
});
test('topic-specific sharing, reload and explicit revoke never use global memory',async()=>{
 const h=fixture();
 const c=confirmation(await h.input('记住，项目群【开会】周五八点，只在这个群生效'),'记忆');
 const receipt=await h.input(c);
 assert.equal(h.saved.length,1);
 assert.deepEqual(h.bridge.recall('100','闲聊'),[]);
 assert.deepEqual(h.bridge.recall('100','开会时间'),['周五八点']);
 assert.deepEqual(h.bridge.recall('200','开会时间'),[]);
 h.bridge=createOwnerGroupBridge(h.ports);
 const id=receipt.match(/撤销记忆 ([a-f0-9]{16})/)[1];
 await h.input('撤销记忆 '+id);
 assert.equal(h.saved.length,0);
 assert.deepEqual(h.bridge.recall('100','开会时间'),[]);
});
