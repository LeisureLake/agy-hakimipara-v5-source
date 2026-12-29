// Reconcile only reviewed P0 changes. Leave previous evidence intact for identical JS and TS sites.
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {scan,loc,csv,write,consume,scope,mapJs} from './audit-io88.mjs';

const [dir,out]=process.argv.slice(2);
assert.ok(dir&&out&&path.resolve(out).startsWith(path.resolve('.data')+path.sep));
const round93=process.argv.includes('--round93');
const baseline=file=>round93?csv(fs.readFileSync('docs/'+file+'.csv','utf8')):csv(execFileSync('git',['show','883a93cc:docs/'+file+'.csv'],{encoding:'utf8',maxBuffer:32e6}));
const rows=baseline('V5-SYNC-IO-AUDIT'),ledger=baseline('io88-ledger');
const byId=new Map(ledger.map(r=>[r.id,r]));
const old=baseline('io88-traces');
const removed=new Map([
 ...['374','380'].map(id=>[id,'宿主异步枚举和读取；保留原同步列表接口']),
 ...['645','646','Y012','Y013','Y014','Z025','Z026','Z027'].map(id=>[id,'用户根目录、版本和工作区探测已改异步'])
]);
const compat=new Map([
 ...['375','376','377','378','379','Z016'].map(id=>[id,'插件同步列表兼容接口；实际热加载走有界异步扫描']),
 ...['88','89','90','91','92','93'].map(id=>[id,'历史同步日志契约；生产追加与控制台尾读改为异步']),
 ...['197','198'].map(id=>[id,'同步发现兼容接口；宿主轮询使用异步目录发现'])
]);
if(round93){
  for(const id of ['342','343','344'])removed.set(id,'客户端轮询仅目录配置异步列举，启动前核对监控代际');
  for(const id of ['180','181','X012','X013','X014'])compat.set(id,'旧同步首次读取契约，实际启动、统计、轮换与回合使用异步尾读');
  compat.set('539','旧同步卸载接口，正式路由异步删除已退役目录');
  compat.set('654','旧同步清理接口，模型图片与表情压缩使用异步清理');
}
const round94=process.argv.includes('--round94');
if(round94){
  assert.ok(round93);
  for(const id of ['421','422'])removed.set(id,'Windows 控制台异步查询浏览器与文件属性');
}
const scanned=scan('.');
const rest=new Set(scanned),current=new Map();
for(const row of rows){
 if(!row.current||removed.has(row.id))continue;
 let candidates=[...rest].filter(s=>s.file===row.source&&s.name===row.call);
 candidates=candidates.filter(s=>s.signature===row.signature);
 const site=candidates.find(s=>loc(s)===row.current)??candidates[0];
 assert.ok(site,'needs review '+row.id);
 rest.delete(site);current.set(row.id,site);
}
assert.deepEqual([...rest].map(loc),[]);
// Historical IDs and JS traversal order diverge where X/Y/Z sites were appended.
const ids=new Map([...current].map(([id,site])=>[site,id]));
const ordered=new Map(scanned.map(s=>[ids.get(s),s]));
const {table}=mapJs(ordered,'.runtime-ts/src');
const {records,details,unknown}=consume(ordered,dir,'.runtime-ts/src');
const hashes=new Map();
const traces=old.filter(t=>{
 if(table.get(t.js)!==t.id)return false;
 const s=current.get(t.id);
 if(!s||records.has(t.id)||s.signature!==byId.get(t.id).siteHash)return false;
 const file=t.js.split(' ')[1].split(':')[0];
 if(!hashes.has(file))hashes.set(file,createHash('sha256').update(fs.readFileSync('.runtime-ts/src/'+file,'utf8').replaceAll('\r\n','\n')).digest('hex'));
 return hashes.get(file)===t.normalizedJs;
});
const carried=new Set(traces.map(t=>t.id));
for(const r of rows){
 const id=r.id,l=byId.get(id),s=current.get(id),obs=records.get(id);
 if(!r.current)continue;
 if(!carried.has(id)){
  for(const k of ['calls','us','p95us','maxUs','threads'])l[k]=obs?.[k]??'';
  Object.assign(r,{thread:obs?'合成 '+obs.threads:'未测',frequency:obs?'合成 '+obs.calls+' 次':'未测',
    observedStack:obs?.stack??'',evidence:(round94?'94 AST ':round93?'93 AST ':'91 AST ')+(s?loc(s):'已移除'),
    verification:obs?'合成 p95='+obs.p95us+'us max='+obs.maxUs+'us':'无本构建命中'});
 }
 if(!s){
  l.current=l.siteHash=l.moduleHash=l.context=l.scope='';
  l.reason=removed.get(id);l.result='已移除';
  Object.assign(r,{current:'',currentContext:'',signature:'',moduleHash:'',decision:l.reason,phase:'已替换',classification:'历史兼容接口',risk:'原位置已消失'});
  continue;
 }
 r.current=l.current=loc(s);r.currentContext=l.context=s.context;r.signature=l.siteHash=s.signature;
 r.moduleHash=l.moduleHash=s.moduleHash;r.chain=l.chain=s.path;l.scope=scope(s);
 if(compat.has(id)){
  l.result='保留同步兼容入口';r.classification='历史兼容接口';l.reason=r.decision=compat.get(id);
 }else if(!l.calls){
  r.classification='尚无运行证据';l.result='待验证';l.reason=r.decision='当前构建未采样命中，保留原入口复测';
 }else if(obs&&r.classification==='尚无运行证据'){
  r.classification='建议异步化';l.result='命中待评估';l.reason=r.decision='合成入口已命中，尚需复核生产频率与慢盘成本';
 }
}
fs.mkdirSync(out);
for(const [file,data] of [['V5-SYNC-IO-AUDIT',rows],['io88-ledger',ledger],['io88-traces',traces.concat(details)]])write(path.join(out,file+'.csv'),data);
fs.writeFileSync(path.join(out,'unmapped.json'),JSON.stringify(unknown));
for(const group of ['A','B','C','Z']){
 const g=ledger.filter(l=>l.group===group);
 console.log(group,g.length,'observed',g.filter(l=>l.calls).length,'removed',g.filter(l=>!l.current).length,'pending',g.filter(l=>l.current&&!l.calls).length);
}
console.log('carried',carried.size,'active',current.size,'async',ledger.filter(l=>l.context==='async').length);
