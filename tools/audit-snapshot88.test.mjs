import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createOwnerGroupBridge} from '../.runtime-ts/src/v5/owner-group-bridge.js';

test('recent group snapshot includes messages created during host read, but rejects future and aged rows',async()=>{
 let now=Date.UTC(2026,10,4,9),reads=0;
 const before=now;
 const group={id:'100',name:'项目群',mode:'read',hours:24,recent:true,history:true,memory:false,replies:false,share:false,send:false};
 const policy={enabled:true,botId:'50',ownerId:'60',version:'v1',groups:[group]};
 const bridge=createOwnerGroupBridge({
  now:()=>now,allowed:()=>true,role:()=>'甲',
  policy:()=>policy,
  async read(q){
   reads++;
   now+=50;
   return [{id:'1',at:before-86400000,text:'OLD_ROW'},
    {id:'2',at:now,text:'CURRENT_ROW'},{id:'3',at:now+1,text:'FUTURE_ROW'}]
    .filter(row=>row.at<=(q.until??now));
  }
 });
 const answer=await bridge.handle({platform:'qq',kind:'private',botId:'50',senderId:'60',
  sessionKey:'qq:private:60',messageId:'8888',text:'查项目群最近十条'});
 assert.equal(reads,1,String(answer));
 assert.match(answer,/CURRENT_ROW/);
 assert.doesNotMatch(answer,/OLD_ROW|FUTURE_ROW/);
});
