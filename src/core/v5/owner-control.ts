import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { createOwnerGroupBridge, validPolicy, type OwnerPolicy, type OwnerMemory, type OwnerEvent, type OwnerQuery, type OwnerRow } from './owner-group-bridge.js';

type Group = {id:string;name:string};
type Active = () => boolean;
type Host = {
  owner():string;
  bot():string;
  current():boolean;
  role(id:string):string;
  allowed(id:string,write:boolean):boolean;
  groups(): Promise<Group[]>;
  member(id:string): Promise<boolean>;
  rows(id:string): readonly unknown[];
  longTerm?(q:OwnerQuery):OwnerRow[];
  deliver(key:string,text:string,reply:string,active:Active):Promise<string>;
};
type State = { policy:OwnerPolicy; memories:OwnerMemory[] };
type Mutation = {policy?:OwnerPolicy;clearGroup?:string;version?:string};
const controls = new Map<string, Control>();
const groupKey = (id:string) => 'qq:group:' + id;
const object = (value:unknown):value is Record<string,unknown> => !!value && typeof value==='object' && !Array.isArray(value);

function scopedRow(raw:unknown,bot:string,role:string):OwnerRow|null {
  if (!object(raw) || raw.recalled || raw.controlBot!==bot || raw.controlRole!==role) return null;
  const id=String(raw.messageId??'');
  const at=Number(raw.time??raw.at);
  if (!id || !Number.isFinite(at)) return null;
  return {id,at,text:String(raw.plain||raw.text||'').slice(0,1200),sender:String(raw.sender??'').slice(0,64),
    replyTo:String(raw.controlReply??raw.quotedMessageId??'')};
}

function page(host:Host,q:OwnerQuery) {
  const rows=host.rows(q.groupId);
  const out:OwnerRow[]=[];
  const bot=host.bot(),role=host.role(q.groupId);
  const start=Math.max(0,rows.length-500);
  const step=q.after?1:-1;
  let i=rows.length-1;
  const anchor=q.after || q.before;
  if(anchor){
    while(i>=start && scopedRow(rows[i],bot,role)?.id!==anchor)i--;
    if(i<start)return [];
    i+=step;
  }
  const seen=new Set<string>();
  for(;i>=start && i<rows.length && out.length<q.limit;i+=step){
    const row=scopedRow(rows[i],bot,role);
    if(!row || !qualifies(row,q) || seen.has(row.id))continue;
    seen.add(row.id);
    out.push(row);
  }
  return q.after?out:out.reverse();
}
function qualifies(r:OwnerRow,q:OwnerQuery){
  return r.at>=q.since && r.at<=Math.min(Date.now(),q.until??Infinity) && (!q.replyTo || r.replyTo===q.replyTo) && (!q.keyword || r.text.includes(q.keyword));
}

// No conversation is created and no content survives in model history.
// Preserve source numbers so a follow-up quote still targets the right row.
function localExtract(material:string) {
  const lines=['本地摘要（按群摘录最近发言）'];
  let count=0;
  for(const line of material.split('\n')){
    if(!/^\d+\. /.test(line)){count=0;lines.push(line);}
    else if(count++<3)lines.push(line.length>100 ? line.slice(0,99)+'…' : line);
  }
  return lines.join(' · ');
}

class Control {
  private state:State;
  private consent=new AbortController();
  get signal(){return this.consent.signal;}
  cancelRecall(){
    const previous=this.consent;
    this.consent=new AbortController();
    previous.abort();
  }
  approved(sessionKey:string,bot:string,role:string,query=''):OwnerMemory[]{
    const id=/^qq:group:([1-9]\d*)$/.exec(sessionKey)?.[1];
    if(!id || bot!==this.host.bot() || role!==this.host.role(id))return [];
    if(!this.host.current() || !this.host.allowed(id,true))return [];
    const expiry=this.policy().groups.find(g=>g.id===id)?.expiresAt||Infinity;
    return this.bridge.approved(id,query).map(row=>({...row,expiresAt:Math.min(row.expiresAt,expiry)}));
  }

  private readonly file:string;
  private readonly ready:Promise<void>;
  private disabled=false;
  private changes=0;
  private readonly recallTimes=new Map<string,number>();
  private bad=false;
  private writes=Promise.resolve();
  private bridge:ReturnType<typeof createOwnerGroupBridge>;
  constructor(root:string,private host:Host){
    this.file=path.join(root,'owner-control.json');
    this.state=this.empty();
    this.ready=this.load();
    this.bridge=createOwnerGroupBridge({
      policy:()=>this.policy(),role:id=>host.role(id),allowed:(id,write)=>host.allowed(id,write),
      memories:()=>this.state.memories.slice(),
      saveMemories:(rows,active)=>this.queue(async()=>{
        if(!active())throw Error('授权已变化');
        await this.commit({...this.state,memories:rows},active);
      }),
      read:q=>this.read(q),
      summarize:async material=>localExtract(material),
      send:async q=>{
        if(!await this.canUse(q.groupId,q.active))return {status:'failed'};
        const guard=()=>q.active() && this.reference(q.groupId,q.replyTo);
        if(!guard())return {status:'failed'};
        const messageId=await host.deliver(groupKey(q.groupId),q.text,q.replyTo,guard);
        return messageId?{status:'accepted',messageId}:{status:'unknown'};
      }
    });
  }
  private empty():State{
    return {policy:{enabled:false,botId:this.host.bot(),ownerId:this.host.owner(),groups:[],version:randomUUID()},memories:[]};
  }
  private async load(){
    try{
      const raw:State=JSON.parse(await fs.readFile(this.file,'utf8'));
      if(!Array.isArray(raw.memories) || raw.memories.length>500)throw Error('invalid');
      if(raw.policy.enabled===false && raw.policy.groups.length===0)return;
      if(!validPolicy(raw.policy))throw Error('invalid');
      this.state=raw;
    }catch(err){this.bad=(err as NodeJS.ErrnoException).code!=='ENOENT';}
  }
  private matches(){
    const p=this.state.policy;
    return this.host.bot()===p.botId && this.host.owner()===p.ownerId;
  }
  private policy(forEdit=false){
    if((forEdit || !this.changes) && this.matches() && !this.disabled && !this.bad)return this.state.policy;
    return {...this.empty().policy,version:this.state.policy.version};
  }
  private queue(action:()=>Promise<void>){
    const pending=this.writes.then(action);
    this.writes=pending.catch(()=>undefined);
    return pending;
  }
  private async commit(next:State,active:Active){
    if(this.bad)throw Error('授权文件异常，已停用，请检查备份');
    const tmp=this.file+'.'+randomUUID();
    await fs.mkdir(path.dirname(tmp),{recursive:true});
    const handle=await fs.open(tmp,'wx',0o600);
    try{
      try{await handle.writeFile(JSON.stringify(next));}finally{await handle.close();}
      if(!active())throw Error('授权已变化');
      await fs.rename(tmp,this.file);
      this.state=next;
      this.cancelRecall();
    }finally{await fs.rm(tmp,{force:true});}
  }
  private async canUse(id:string,active:Active){
    if(!active() || !this.host.current())return false;
    return await this.host.member(id) && active() && this.host.current();
  }
  private reference(id:string,reply:string){
    if(!reply)return true;
    return this.host.rows(id).some(raw=>scopedRow(raw,this.host.bot(),this.host.role(id))?.id===reply);
  }
  private async read(q:OwnerQuery):Promise<OwnerRow[]>{
    if(!await this.canUse(q.groupId,q.active))throw Error('不在群内');
    if(q.kind!=='memory')return page(this.host,q);
    const shared=q.memoryScope==='longTerm'?[]:this.bridge.approved(q.groupId,'')
      .filter(m=>!q.keyword || m.text.includes(q.keyword) || m.topic.includes(q.keyword))
      .map(m=>({id:'shared-'+m.id,at:m.createdAt??0,text:m.text,sender:'本群指定记忆'}));
    const stored=q.memoryScope==='shared'?[]:this.host.longTerm?.(q)??[];
    if(!q.active())return [];
    return [...shared,...stored].filter(row=>row.at>=q.since && row.at<=(q.until??Date.now()))
      .sort((a,b)=>a.at-b.at).slice(-q.limit);
  }
  private async change(input:Mutation){
    const prev=this.policy(true);
    const off=input.policy?.enabled===false;
    if(!off && (input.policy?.version??input.version)!==prev.version)throw Error('设置已变化，请刷新');
    let next=this.empty();
    if(!off){
      const p=input.policy??prev;
      if(!validPolicy(p)||p.groups.length>200||p.botId!==this.host.bot()||p.ownerId!==this.host.owner())throw Error('授权无效');
      const version=next.policy.version;
      next.policy={...p,version};
      next.memories=this.state.memories.filter(m=>this.matches() && m.expiresAt>Date.now() && m.version===prev.version && m.groupId!==input.clearGroup &&
        p.groups.some(g=>g.id===m.groupId && g.mode==='both' && g.share && !g.paused))
        .map(m=>({...m,version}));
    }
    await this.commit(next,()=>off||this.host.current());
    if(this.changes===1)this.disabled=false;
    this.recallTimes.clear();
    this.bridge.invalidate();
  }
  async settings(input?:Mutation){
    await this.ready;
    if(this.bad)throw Error('授权文件异常，已停用');
    if(input){
      if(input.policy?.enabled===false)this.disabled=true;
      this.changes++;
      this.cancelRecall();
      this.bridge.invalidate();
      try{await this.queue(()=>this.change(input));}
      finally{this.changes--;}
    }
    const policy=this.policy();
    const available=await this.host.groups().catch(()=>[]);
    return {policy,available,memoryCount:this.matches()?this.state.memories.length:0};
  }
  async receive(e:OwnerEvent){
    if(e.platform!=='qq'||e.botId!==this.host.bot()||!this.host.current())return false;
    await this.ready;
    const p=this.policy();
    if(!p.enabled)return false;
    if(e.kind==='group')return this.groupRecall(e);
    let resultActive: Active=()=>true;
    const text=await this.bridge.handle({...e,guardResult:check=>{resultActive=check;}});
    if(text===null)return false;
    const active=()=>resultActive() && this.host.current() && this.policy().enabled && this.policy().version===p.version;
    if(active()){
      const id=await this.host.deliver(e.sessionKey,'【私聊总控】\n'+text,'',active);
      if(id && active())this.bridge.bindReceipt(text,id);
    }
    return true;
  }
  private async groupRecall(e:OwnerEvent){
    const id=/^qq:group:(\d+)$/.exec(e.sessionKey)?.[1];
    if(!id || !/^查(?:本群)?授权记忆/.test(e.text))return false;
    if(!e.messageId || e.senderId===e.botId || !e.senderId)return true;
    const now=Date.now();
    if(now-(this.recallTimes.get(id)??0)<5000)return true;
    const rows=this.bridge.recall(id,e.text);
    if(!rows.length)return true;
    this.recallTimes.set(id,now);
    const active=()=>this.host.allowed(id,true) && rows.length>0 && this.bridge.recall(id,e.text).join('\n')===rows.join('\n');
    if(await this.canUse(id,active))await this.host.deliver(e.sessionKey,rows.join('\n'),'',active);
    return true;
  }
}

export function createOwnerRuntime(root:string,host:Host){
  const key=path.resolve(root);
  const current=()=>controls.get(key)===control && host.current();
  const control:Control=new Control(key,{
    ...host,current,
    allowed:(id,write)=>current() && host.allowed(id,write),
    deliver:(session,text,reply,active)=>host.deliver(session,text,reply,()=>current() && active()),
  });
  const previous=controls.get(key);
  controls.set(key,control);
  previous?.cancelRecall();
  return (event:OwnerEvent)=>controls.get(key)===control?control.receive(event):Promise.resolve(false);
}
export async function ownerSettings(root:string,input?:Mutation){
  const control=controls.get(path.resolve(root));
  if(!control)throw Error('QQ 桥接尚未就绪');
  return control.settings(input);
}

export function approvedGroupMemories(root:string,sessionKey:string,botId:string,role:string,query=''):OwnerMemory[]{
  return controls.get(path.resolve(root))?.approved(sessionKey,botId,role,query)??[];
}
export function approvedGroupSignal(root:string):AbortSignal|undefined{
  return controls.get(path.resolve(root))?.signal;
}
