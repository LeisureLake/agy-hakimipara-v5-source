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
test('四模式 8000 条群消息与查群后十轮普通私聊均不额外查群',t=>{
 return measure(t);
});
async function measure(t) {
const rows=[];
for(const mode of ['off','read','control','both']){
 const h=fixture();h.policy.groups[0].mode=mode;
 h.rows['100']=Array.from({length:20},(_,i)=>({id:String(i+1),text:'公开测试'.repeat(600),at:h.at,sender:'乙'}));
 for(let i=0;i<1000;i++)for(const id of ['100','200'])await h.input('群聊',{kind:'group',sessionKey:'qq:group:'+id});
 await h.input('普通私聊');
 const passive=[h.read.length,h.sent.length,h.summaries.length];
 const query=await h.input('查项目群最近十条');
 h.bridge.bindReceipt(query||'','8000');
 const reads=h.read.length;
 for(let j=0;j<10;j++)await h.input('你好，继续聊点别的'+j);
 const extra=h.read.length-reads;
 const item={mode,passive,reads,bytes:Buffer.byteLength(query||''),extra};
 if(reads){await h.input('看看新消息',{replyTo:'8000'});item.cursor=h.read.at(-1).after;}
 rows.push(item);
}
for (const row of rows) {
 assert.deepEqual(row.passive,[0,0,0]);
 assert.equal(row.extra,0);
 assert.equal(row.reads,row.mode==='off'?0:1);
 assert.ok(row.bytes<=1300);
 if(row.reads)assert.equal(row.cursor,'20');
}
t.diagnostic(JSON.stringify(rows));
}
