import ts from 'typescript';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const output='docs/V5-SYNC-IO-AUDIT.csv';
const check=process.argv.includes('--check');
const enumerate=process.argv.includes('--sites');
const source=check||enumerate?output:'docs/V5-SYNC-IO-BASELINE85.csv';
const [header,...input]=fs.readFileSync(source,'utf8').trimEnd().split(/\r?\n/);
const columns=header.split(',');
const rows=input.map(line=>Object.fromEntries(line.split(',').map((value,i)=>[columns[i],value])));
const hash=text=>createHash('sha256').update(text).digest('hex');
const clean=text=>String(text??'').replace(/[",\n\r]/g,' ');
const sites=[];
const idOf=(file,line,column)=>file+':'+line+':'+column;
function scan(file) {
  const text=fs.readFileSync(file,'utf8').replaceAll('\r\n','\n');
  const ast=ts.createSourceFile(file,text,ts.ScriptTarget.Latest,true);
  const local=[];
  const callers=new Map();
  function walk(node,chain) {
    if(ts.isFunctionLike(node))chain=chain.concat(node.name?.getText()||node.parent?.name?.getText()||'@'+(ast.getLineAndCharacterOfPosition(node.getStart()).line+1));
    if(ts.isCallExpression(node)){
      const name=node.expression.getText().replace(/\s/g,'');
      const last=name.split('.').at(-1);
      if(!callers.has(last))callers.set(last,new Set());
      callers.get(last).add(chain.at(-1)||'module');
      if(/^(?:fs\.)?(?:access|appendFile|chmod|chown|close|copyFile|cp|exists|fchmod|fchown|fdatasync|fstat|fsync|ftruncate|futimes|lchmod|lchown|link|lstat|lutimes|mkdir|mkdtemp|open|opendir|read|readFile|readdir|readlink|readv|realpath|rename|rm|rmdir|stat|statfs|symlink|truncate|unlink|utimes|write|writeFile|writev)Sync$/.test(name)||/^(?:fs\.)?realpathSync\.native$/.test(name)){
        const {line,character}=ast.getLineAndCharacterOfPosition(node.getStart());
        let fn=node.parent;
        while(fn&&!ts.isFunctionLike(fn))fn=fn.parent;
        const context=!fn?'module':fn.modifiers?.some(m=>m.kind===ts.SyntaxKind.AsyncKeyword)?'async':'sync';
        local.push({file,line:line+1,column:character+1,name,context,chain,signature:hash(node.getText()),moduleHash:hash(text)});
      }
    }
    ts.forEachChild(node,c=>walk(c,chain));
  }
  walk(ast,[]);
  for(const site of local){
    const parents=callers.get(site.chain[0]);
    site.path=[file.split('/').at(-1),parents?[...parents].join('|'):'',...site.chain,site.name].filter(Boolean).join('→');
    sites.push(site);
  }
}
for(const f of fs.readdirSync('src/core',{recursive:true}).sort())if(/\.m?ts$/.test(f))scan('src/core/'+f.replaceAll('\\','/'));
if(enumerate) {
 process.stdout.write(JSON.stringify(sites));
} else {
const loc=s=>idOf(s.file,s.line,s.column);
const remaining=new Map(sites.map(s=>[loc(s),s]));
const ids=new Set(rows.map(r=>r.id));
assert.equal(ids.size,rows.length);
for(let n=1;n<=1063;n++)assert(ids.has(n<=938?String(n):'X'+String(n-938).padStart(3,'0')));
if(check){
  for(const row of rows){
    if(!row.current)continue;
    const site=remaining.get(row.current);
    assert(site && site.name===row.call && site.signature===row.signature && site.moduleHash===row.moduleHash && clean(site.path)===row.chain,row.id+' needs review');
    remaining.delete(row.current);
  }
  assert.deepEqual([...remaining.keys()],[]);
  const {verifyLedger}=await import('./check-io88.mjs');
  verifyLedger(rows);
  console.log('Reviewed',rows.length,'active',sites.length);
  process.exit(0);
}
const decisions={
  75:'异步 stat 读取管理员命令资源',325:'合并至323提交前重新核验版本',430:'异步校验目标目录',719:'角色选择改用异步检查',
  727:'直接读取配置并比对用户选择',856:'合并至855的扫描循环',X051:'异步 realpath 并复核设置'
};
const critical=new Set(['323','369','370','371','720','721','722','723','724']);
for(const row of rows){
  if(row.match==='absent85'||decisions[row.id])continue;
  const candidates=[...remaining.values()].filter(s=>s.file===row.source&&s.name===row.call);
  const fn=candidates.filter(s=>s.chain.at(-1)===row.function || (!row.function&&s.chain.at(-1)?.startsWith('@')));
  const chosen=fn[0]??candidates[0];
  if(!chosen){console.log('unmatched',row.id,row.source,row.call);continue;}
  row.site=chosen;
  remaining.delete(loc(chosen));
}
let added=0;
for(const site of remaining.values()){
  console.log('new',loc(site),site.name);
  rows.push({id:'Y'+String(++added).padStart(3,'0'),source:site.file,call:site.name,scope:'new86',site});
}
// Join profiled JS calls to TS only for exact per-method cardinality and source order.
function observations(dir) {
 const found=new Map();
 const raw=new Map();
 for(const file of fs.readdirSync(dir).filter(name=>name.endsWith('.json'))){
  const data=JSON.parse(fs.readFileSync(dir+'/'+file,'utf8'));
  const thread=/-0\.json$/.test(file)?'main':'worker';
  for(const [record,values] of Object.entries(data)){
    const [name,chain]=record.split('|');
    if(!raw.has(name))raw.set(name,{chains:new Set(),values:[],threads:new Set()});
    const item=raw.get(name);
    item.chains.add(chain);item.values.push(...values);
    item.threads.add(thread);
  }
 }
 for(const file of new Set(sites.map(s=>s.file))){
  const js=file.slice(9).replace(/\.mts$/,'.mjs').replace(/\.ts$/,'.js');
  const path='.runtime-ts/src/'+js;
  if(!fs.existsSync(path))continue;
  const ast=ts.createSourceFile(js,fs.readFileSync(path,'utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.JS);
  const calls=new Map();
  function visit(node){
   if(ts.isCallExpression(node)){
    const method=node.expression.getText().split('.').at(-1);
    if(method.endsWith('Sync')){
     const {line,character}=ast.getLineAndCharacterOfPosition((node.expression.name??node.expression).getStart());
     if(!calls.has(method))calls.set(method,[]);
     calls.get(method).push(method+' '+js+':'+(line+1)+':'+(character+1));
    }
   }
   ts.forEachChild(node,visit);
  }
  visit(ast);
  for(const [method,names] of calls){
   const matches=sites.filter(s=>s.file===file&&s.name.split('.').at(-1)===method);
   if(names.length!==matches.length)continue;
   names.forEach((name,i)=>{
     const data=raw.get(name);
     if(!data)return;
     const sorted=data.values.sort((a,b)=>a-b);
     found.set(matches[i],{chain:[...data.chains].sort((a,b)=>b.length-a.length)[0],calls:sorted.length,threads:[...data.threads].sort().join('/'),max:sorted.at(-1),p95:sorted[Math.ceil(sorted.length*.95)-1]});
   });
  }
 }
 console.log('observations',found.size,'of',raw.size);
 return found;
}
const traces=process.argv[2]?observations(process.argv[2]):new Map();

const audit=['current','chain','thread','phase','frequency','classification','risk','decision','evidence','verification','signature','moduleHash','currentContext'];
function assess(r){
 const s=r.site;
 if(!s){
   assert(r.match==='absent85'||decisions[r.id],r.id);
   return ['',r.source+'→'+r.function+'→'+r.call,'—','已替换','0','历史兼容接口','原位置已消失',decisions[r.id]||'85轮已去掉重复存在性探测','AST + 85对照表','原位置无独立调用','','',''];
 }
 const trace=traces.get(s);
 const phase=/migration|import|backup|snapshot/.test(s.file)?'导入导出或恢复':
 /wallpaper/.test(s.file)?'壁纸请求或兼容接口':
 /role/.test(s.file)?'角色读取或管理':
 /client-ls|host-rpc|agy/.test(s.file)?'客户端或模型':
 /memory|heart|lorebook/.test(s.file)?'记忆或存档':
 /extension|market|update/.test(s.file)?'扩展或更新':
 /bridge|whale|onebot/.test(s.file)?'桥接或消息处理':'模块调用';
 const batch=/readdir|rmSync|copyFile/.test(s.name);
 const commit=critical.has(r.id)||s.name==='fs.linkSync'&&s.file.endsWith('hakimi-heart-core.ts');
 const scan=r.id==='855';
 const syncApi=s.chain.includes('extractPreCachedImagesFromPrompt');
 const durable=s.chain.includes('write')&&s.file.endsWith('migration-files.ts');
 const evidence='AST '+s.file+':'+s.line+(r.v8_block85?' / 85 V8 '+r.v8_block85:'');
 const reason=syncApi?'模型请求使用异步 loadTurnImages，同步导出保留旧调用契约':durable?'恢复与同步导入需要日志顺序及持久化，在线预写另走异步路径':commit?(r.id.startsWith('72')?'角色文件快照后重验与提交之间不让出执行权':s.file.includes('pet-art')?'换包与回滚期间保持进程内可见性':'存档代次校验后原子提交或独占创建'):
 scan?'控制台扫描在Worker内执行，保留同步目录接口':
 batch?'目录或批量操作需核验规模与线程':'待采样，不能由函数声明推断线程';
 return [loc(s),s.path,trace?'合成 '+trace.threads:scan?'控制台 Worker / 同步调用方待核':'按主线程风险审查',phase,trace?'合成 '+trace.calls+' 次':commit?'按提交触发':scan?'缓存未命中或刷新':'生产频率未测',
 commit||durable?'必要同步临界区':scan||syncApi?'历史兼容接口':trace?'建议异步化':'尚无运行证据',batch?'目录规模敏感':'慢盘长尾',trace&&!commit&&!durable&&!syncApi?'依据生产频率复核，合成耗时不代表在线请求':reason,evidence,
 trace?'合成 p95='+trace.p95+'us max='+trace.max+'us':commit?'需复验长尾':scan?'audit-wall86':'静态定位，未证明无阻塞',s.signature,s.moduleHash,s.context];
}
const lines=rows.map(r=>[...columns.map(c=>r[c]),...assess(r),traces.get(r.site)?.chain].map(clean).join(','));
fs.writeFileSync(output,[columns.concat(audit,'observedStack').join(','),...lines,''].join('\n'));
console.log('rows',rows.length,'sites',sites.length);
}
