// Read-only source scan and exact JS profile joins. Writes only a review folder under .data/.
import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import path from 'node:path';
import ts from 'typescript';

const read=p=>fs.readFileSync(p,'utf8');
const sha=b=>createHash('sha256').update(b).digest('hex');
const csv=(text)=>{
 const [first,...lines]=text.trimEnd().split(/\r?\n/);
 const keys=first.split(',');
 return lines.map(line=>{
  const values=line.split(',');
  assert.equal(values.length,keys.length);
  return Object.fromEntries(keys.map((k,i)=>[k,values[i]]));
 });
};
const file='docs/V5-SYNC-IO-AUDIT.csv';
const base=csv(execFileSync('git',['show','e48cd42:'+file],{encoding:'utf8'}));
const previous=csv(execFileSync('git',['show','e1276b3:'+file],{encoding:'utf8'}));
const prior=new Map(base.map(row=>[row.id,row]));
const special=new Set(['369','370','371','720','721','722','723','724']);
const retired=new Map(Object.entries({
 234:'启停记录读取直接区分 ENOENT 和损坏，去掉存在性探测',
 236:'与扩展配置共用目录初始化和原子发布',
 237:'启停记录取消直接覆盖，改用共享临时文件提交',
 238:'扩展配置读取直接区分 ENOENT 和损坏，去掉存在性探测',
 119:'缺失时直接独占复制，权限错误不覆盖',
 123:'备份直接复制，保留源文件不存在语义',
 214:'目录不存在由 readdir 错误码判定，移除重复探测',
 218:'导出配置直接读取，仅忽略 ENOENT，其他读取异常拒绝导出',
 219:'黑话导出直接读取，仅忽略 ENOENT',
 423:'迁移读取失败由 readFileSync 原有异常约定处理，去掉重复存在探测',
 775:'释放更新锁直接读取 PID，不存在时原样返回',
 784:'独立包检测读取时区分 ENOENT 和实际故障',
 369:'复用路径核验结果，移除重复存在性检查',
 720:'同卷异步独占创建后发布，EEXIST 不覆盖',
}));
const changes=new Map(Object.entries({
 235:'启停配置只忽略文件缺失，读取异常后拒绝覆盖',
 239:'扩展设置加载前验证完整性，读取异常后拒绝覆盖',
 240:'扩展启停及配置写入共用目录初始化',
 241:'扩展启停及配置统一先写同目录临时文件',
 242:'扩展启停及配置共用单次改名提交，失败回报调用方',
 243:'提交异常后仅检查当前进程创建的暂存文件',
 244:'扩展配置发布失败清理当前暂存文件',
 110:'控制台最多四并发只读文件句柄，旧的同步摘要只供兼容',
 111:'控制台最多四并发读取，旧的同步摘要只供兼容',
 112:'控制台异步核验头像，旧的同步摘要只供兼容',
 210:'控制台列表改为异步逐个读取；写前保护及旧接口仍同步',
 216:'控制台不再同步 stat；兼容契约保留',
 217:'成功恢复无需额外探测目录；失败保留原错误类型',
 X005:'使用独占复制防止覆盖并发生成的文件',
 X091:'路径核验不再对根目录二次调用；每段仍须重新检查',
 X092:'合并重复根目录探测；必须确认不存在或拒绝链接',
 778:'版本轮询不再重复读取 package.json，独立仓库判断仍支持旧同步约定',
 780:'一次读取同时获取版本和仓库，缓存有效期内不读盘',
 370:'同卷切换最多两次移动，不允许等待点让读者看到半套目录',
 371:'切换失败逆序恢复，仅限已完成移动，不允许等待期间重入',
 721:'改名前核验源，保留源缺失 404 的优先级',
 722:'改名前核验目标，避免同进程重名覆盖',
 723:'单次同卷改名与角色映射同一同步提交段',
 724:'异步备份后核对最新内容，单文件删除并同步清除引用',
}));
const norm=s=>String(s??'').replace(/[",\n\r]/g,' ');
const write=(file,rows)=>{
 const keys=Object.keys(rows[0]);
 const lines=rows.map(row=>keys.map(k=>norm(row[k])).join(','));
 fs.writeFileSync(file,[keys.join(','),...lines,''].join('\n'));
};
const loc=s=>s.file+':'+s.line+':'+s.column;
const scan=cwd=>JSON.parse(execFileSync(process.execPath,[path.resolve('tools/audit-io86.mjs'),'--sites'],
 {cwd,encoding:'utf8',maxBuffer:20e6}));
const method=raw=>raw.replace(/^fs\./,'');
function allocate(sites,old){
 const rest=new Set(sites);
 const map=new Map();
 for(const r of previous){
  if(!r.current||(!old&&retired.has(r.id)))continue;
  const candidates=[...rest].filter(s=>s.file===r.source&&s.name===r.call);
  let match=candidates.find(s=>s.signature===r.signature);
  if(!match&&['X005','X092'].includes(r.id))match=candidates.find(s=>s.chain.at(-1)===r.function);
  if(!old&&r.source==='src/core/extensions-loader.ts'&&Number(r.id)>=240&&Number(r.id)<=244){
   const writers=candidates.filter(s=>s.chain.at(-1)==='saveConfigStore');
   assert.equal(writers.length,1,'ambiguous shared writer '+r.id);
   match=writers[0];
  }
  if(old)assert.equal(match&&loc(match),r.current,'baseline '+r.id);
  assert.ok(match,'requires explicit review: '+r.id+' '+r.current);
  rest.delete(match);
  map.set(r.id,match);
 }
 let n=0;
 for(const s of rest){
  assert.ok(['fs.readdirSync','fs.realpathSync.native','realpathSync.native'].includes(s.name),'new unreviewed call '+loc(s));
  map.set('Z'+String(++n).padStart(3,'0'),s);
 }
 return map;
}
function parseCalls(js,source) {
 const ast=ts.createSourceFile(js,source,ts.ScriptTarget.Latest,true,ts.ScriptKind.JS);
 const byName=new Map();
 function visit(node){
  if(ts.isCallExpression(node)){
   const expression=node.expression;
   const name=method(expression.getText().replace(/\s/g,''));
   if(/^\w+Sync(?:\.native)?$/.test(name)){
    const {line,character}=ast.getLineAndCharacterOfPosition((expression.name??expression).getStart());
    if(!byName.has(name))byName.set(name,[]);
    byName.get(name).push(name+' '+js+':'+(line+1)+':'+(character+1));
   }
  }
  ts.forEachChild(node,visit);
 }
 visit(ast);
 return byName;
}
function mapJs(sites,jsRoot){
 const table=new Map();
 const moduleHashes=new Map(),normalized=new Map();
 for(const file of new Set([...sites.values()].map(s=>s.file))){
  const js=file.slice(9).replace(/\.mts$/,'.mjs').replace(/\.ts$/,'.js');
  const filename=path.join(jsRoot,js);
  if(!fs.existsSync(filename))continue;
  const bytes=fs.readFileSync(filename);
  moduleHashes.set(js,sha(bytes));
  normalized.set(js,sha(bytes.toString().replaceAll('\r\n','\n')));
  for(const [key,calls] of parseCalls(js,bytes.toString())){
   const matches=[...sites].filter(([,s])=>s.file===file&&method(s.name)===key);
   if(calls.length!==matches.length)continue;
   calls.forEach((name,i)=>table.set(name,matches[i][0]));
  }
 }
 return {table,moduleHashes,normalized};
}
function consume(sites,dir,root){
 const {table,moduleHashes,normalized}=mapJs(sites,root);
 const records=new Map(),unknown=new Set(),details=[];
 for(const batch of dir.split(';')){
 for(const name of fs.readdirSync(batch).filter(f=>/^(?:[a-f0-9-]+-)?\d+-\d+\.json$/.test(f)).sort()){
  const raw=path.join(batch,name);
  const data=JSON.parse(read(raw));
  const {entry,scenario,hashes}=JSON.parse(read(raw.slice(0,-5)+'.meta'));
  for(const [file,hash] of Object.entries(hashes)){
   if(moduleHashes.has(file))assert.equal(hash,moduleHashes.get(file),'stale profile '+file);
  }
  const [pid,tid]=name.slice(0,-5).split('-').slice(-2);
  for(const [record,values] of Object.entries(data)){
   const [js,stack]=record.split('|');
   const id=table.get(js);
   if(!id){unknown.add(js);continue}
   const file=js.split(' ')[1].split(':')[0];
   assert.equal(hashes[file],moduleHashes.get(file));
   const thread=tid==='0'?'main':'worker';
   const d={id,scenario:scenario==='suite'?entry:scenario,pid,tid,thread,js,sha256:hashes[file],normalizedJs:normalized.get(file),stack,...stats(values)};
   details.push(d);
   if(!records.has(id))records.set(id,{rows:[],values:[]});
   const point=records.get(id);
   point.rows.push(d);
   point.values.push(...values);
  }
 }
 }
 for(const p of records.values()){
  Object.assign(p,stats(p.values),{threads:[...new Set(p.rows.map(r=>r.thread))].sort().join('/'),
   stack:p.rows.sort((a,b)=>b.stack.length-a.stack.length)[0].stack});
 }
 console.log('observed',records.size,'unmapped JS',unknown.size);
 return {records,details,unknown:[...unknown]};
}
function stats(values) {
 const sorted=values.toSorted((a,b)=>a-b);
 return {calls:values.length,us:values.reduce((a,b)=>a+b,0),p95us:sorted[Math.ceil(values.length*.95)-1],maxUs:sorted.at(-1)};
}
function phase(s){
 if(s.file.includes('role'))return '角色读取或管理';
 if(/extension|update|market/.test(s.file))return '扩展或更新';
 if(/bridge/.test(s.file))return '桥接或消息处理';
 return '模块调用';
}
const scope=(site)=>/^(readFile|writeFile|appendFile|readdir|stat|exists|mkdir|rename|rm|unlink)Sync$/.test(method(site.name))?'ten':'additional';
function verdict(id,site,obs) {
 if(!site)return ['已消失',retired.get(id)||'历史位置已消失'];
 if(!obs)return ['待验证',changes.get(id)||'未命中匹配构建。复测 '+site.chain.join(' → ')+' 的真实入口与故障分支'];
 if(changes.has(id))return [special.has(id)?'同步临界区保留':'优化路径已验证',changes.get(id)];
 if(obs.threads==='worker')return ['本次仅 Worker 命中','已验证该样本的执行线程；需排查其他调用链'];
 const n=Number(id);
 if(n>=114&&n<=117)return ['保留编辑契约','角色正文与文件版本供编辑冲突检测，同步写入前需重验，慢盘待核'];
 if(n===132||n===133)return ['保留缓存校验','只缓存八份不超过 256K 字符的卡片正文；每次检查文件签名，需补慢盘高并发'];
 if(n===192)return ['保留初始化','轨迹基线首次载入，重复会话须复用已载入状态'];
 if(n===284)return ['安装核验待测','逐项核验安装文件，随清单规模增加，须补大目录冷盘'];
 if(n>=326&&n<=328)return ['保留热备顺序','数据库热备先于迁移和轮换，须补大存档耗时'];
 if(n>=359&&n<=361||n>=528&&n<=530)return ['保留同步打包契约','兼容导出调用，随包规模增长；主线程调用方应优先走隔离入口'];
 if(n>=413&&n<=420)return ['保留快照契约','同步角色快照兼容接口，在线编辑优先使用异步版本'];
 if(n===431)return ['保留启动初始化','打开运行数据库前创建目录'];
 if(n>=588&&n<=592)return ['保留同步刷盘','显式同步写入和退出刷盘须保持返回前完成'];
 if(n>=771&&n<=777)return ['保留更新锁','安装互斥区，独占创建和所有者核验后释放'];
 if(n>=779&&n<=783)return ['保留元数据缓存','正常轮询复用 60 秒内的版本信息，强制刷新需复核请求频率'];
 if(site.file.endsWith('migration-files.ts'))return ['保留事务接口','迁移与恢复日志须按序持久化；在线预写已异步，未确认慢盘上界'];
 if(site.file.endsWith('conversation-registry.ts'))return ['保留登记契约','登记异步预写，代次核验和原子提交不得并发插入'];
 if(site.file.endsWith('transcript-and-trajectory.ts'))return ['保留同步兼容入口','轮询使用异步读取，兼容读取须保持即时返回'];
 return ['命中待评估','真实入口 '+site.chain.join(' → ')+' 已采样，生产频率或慢盘上界待核'];
}
function main(){
 const [dir,out,oldDir,oldCopy]=process.argv.slice(2);
 assert.ok(dir&&out&&path.resolve(out).startsWith(path.resolve('.data')+path.sep),'use a new review folder in .data');
 const sites=allocate(scan('.'),false);
 const after=consume(sites,dir,'.runtime-ts/src');
 const before=oldDir?consume(allocate(scan(oldCopy),true),oldDir,path.join(oldCopy,'js')):null;
 const rows=previous.map(r=>({...r}));
 for(const [id,s] of sites)if(!prior.has(id))rows.push({id,source:s.file,scope:'extended88',match:'extended88',call:s.name,function:s.chain.at(-1),phase:phase(s)});
 const ledger=[];
 for(const row of rows){
  const id=row.id;
  const old=prior.get(id);
  const site=sites.get(id);
  const obs=after.records.get(id);
  const prev=before?.records.get(id);
  const [result,reason]=verdict(id,site,obs);
  const group=special.has(id)?'C':old?.classification==='尚无运行证据'?'B':old?.classification==='建议异步化'?'A':old?'history':'Z';
  const current=site?loc(site):'';
  ledger.push({id,group,classification86:old?.classification??'',current,scope:site?scope(site):'',context:site?.context,
   phase:row.phase,chain:site?.path??row.chain,result,reason,beforeCalls:prev?.calls,beforeUs:prev?.us,beforeMaxUs:prev?.maxUs,
   calls:obs?.calls,us:obs?.us,p95us:obs?.p95us,maxUs:obs?.maxUs,threads:obs?.threads,siteHash:site?.signature,moduleHash:site?.moduleHash});
  if(!site&&!retired.has(id))continue;
  const retained=site&&row.signature===site.signature&&row.moduleHash===site.moduleHash;
  if(!site){
   Object.assign(row,{current:'',thread:'—',phase:'已替换',frequency:0,classification:'历史兼容接口',risk:'原位置已消失',decision:reason,
    evidence:'88 AST',verification:'原位置无独立调用',signature:'',moduleHash:'',currentContext:'',observedStack:''});
   continue;
  }
  Object.assign(row,{current,chain:site.path,signature:site.signature,moduleHash:site.moduleHash,currentContext:site.context});
  if(!obs&&retained&&!changes.has(id))continue;
  const critical=special.has(id)||row.classification==='必要同步临界区';
  const compatibility=['110','111','112','216'].includes(id)||row.classification==='历史兼容接口';
  Object.assign(row,{thread:obs?'合成 '+obs.threads:'按主线程风险审查',frequency:obs?'合成 '+obs.calls+' 次':'生产频率未测',
   classification:critical?'必要同步临界区':compatibility?'历史兼容接口':obs?'建议异步化':'尚无运行证据',
   risk:row.risk||'慢盘长尾',decision:reason,evidence:'88 AST '+current,
   verification:obs?'合成 p95='+obs.p95us+'us max='+obs.maxUs+'us':'未证明无阻塞',observedStack:obs?.stack??''});
 }
 assert.ok(after.details.length,'no matching profile samples');
 fs.mkdirSync(out);
 for(const [group,n] of [['A',241],['B',804],['C',8]]){
  const list=ledger.filter(l=>l.group===group);
  assert.equal(list.length,n);
  console.log(group,{observed:list.filter(l=>l.calls>0).length,removed:list.filter(l=>!l.current).length,pending:list.filter(l=>l.current&&!l.calls).length});
 }
 console.log('total',ledger.length,'active',sites.size,'async',ledger.filter(l=>l.context==='async').length);
 write(path.join(out,'V5-SYNC-IO-AUDIT.csv'),rows);
 write(path.join(out,'io88-ledger.csv'),ledger);
 write(path.join(out,'io88-traces.csv'),after.details);
 if(before)write(path.join(out,'io88-before.csv'),before.details);
 fs.writeFileSync(path.join(out,'unmapped.json'),JSON.stringify(after.unknown));
}
export {scan,loc,csv,write,consume,scope,mapJs};
if(process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url)main();
