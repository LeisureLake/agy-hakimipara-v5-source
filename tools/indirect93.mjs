// Reconcile the reviewed filesystem ledger with resolved calls and sampled JS stacks.
// Run offline after updating the I/O ledger. Does not execute or instrument the product.
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
import ts from 'typescript';
// Same simple comma-free fields as audit-io88. Avoid loading unrelated historical Git objects.
function csv(raw) {
  const [header,...rest]=raw.trimEnd().split(/\r?\n/);
  const keys=header.split(',');
  return rest.map(row=>{
    const values=row.split(',');
    assert.equal(values.length,keys.length);
    return Object.fromEntries(keys.map((key,i)=>[key,values[i]]));
  });
}
function table(name,rows){
  const keys=Object.keys(rows[0]);
  const lines=rows.map(row=>keys.map(k=>String(row[k]??'').replace(/[",\r\n]/g,' ')).join(','));
  fs.writeFileSync('docs/indirect93-'+name+'.csv',[keys.join(','),...lines,''].join('\n'));
}

const sourceRoot = 'src/';
const stem = s => s.replaceAll('\\','/').replace(/^src\//,'');
const read = name => csv(fs.readFileSync('docs/'+name+'.csv','utf8'));
const dict = list => new Map(list.map(row => [row.id,row]));
const builtin = /^(node:)?(fs|zlib|child_process)$/;
const loopCall = new Set(['map','forEach','filter','reduce','find','flatMap','some','every','sort']);
const timerCall = new Set(['setTimeout','setInterval','setImmediate']);
const pathOf = node => stem(path.relative('.',node.getSourceFile().fileName));
const lineOf = node => node.getSourceFile().getLineAndCharacterOfPosition(node.getStart()).line+1;
function symbolAt(check,node) {
  const symbol = check.getSymbolAtLocation(node);
  return symbol?.flags & ts.SymbolFlags.Alias ? check.getAliasedSymbol(symbol) : symbol;
}
function functionOf(node) {
  for(let p=node;p;p=p.parent) if(ts.isSourceFile(p)||ts.isFunctionLike(p)&&p.body) return p;
}
function functionName(fn) {
  if(ts.isSourceFile(fn))return '<module>';
  if(ts.isConstructorDeclaration(fn))return fn.parent.name?.text || 'constructor';
  const name=fn.name || fn.parent.name;
  return name && ts.isIdentifier(name) ? name.text : '@'+lineOf(fn);
}
function callName(expr) {
  if(ts.isIdentifier(expr)) return expr.text;
  if(ts.isPropertyAccessExpression(expr))return expr.name.text;
  if(ts.isElementAccessExpression(expr)&&ts.isStringLiteralLike(expr.argumentExpression))return expr.argumentExpression.text;
  return '';
}
function targets(node,check,seen=new Set()) {
  if(!node||seen.has(node)) return [];
  seen.add(node);
  if(ts.isFunctionLike(node)&&node.body)return [node];
  if(ts.isClassDeclaration(node))return node.members.filter(x=>ts.isConstructorDeclaration(x)&&x.body);
  if(ts.isVariableDeclaration(node)||ts.isPropertyAssignment(node)||ts.isPropertyDeclaration(node))
    return targets(node.initializer,check,seen);
  if(ts.isShorthandPropertyAssignment(node))
    return (check.getShorthandAssignmentValueSymbol(node)?.declarations??[]).flatMap(x=>targets(x,check,seen));
  if(ts.isConditionalExpression(node))return [...targets(node.whenTrue,check,seen),...targets(node.whenFalse,check,seen)];
  if(ts.isPropertyAccessExpression(node)||ts.isIdentifier(node)||ts.isElementAccessExpression(node)){
    const symbol = symbolAt(check,node.name??node);
    return (symbol?.declarations??[]).flatMap(x=>targets(x,check,seen));
  }
  return [];
}
function guards(node,owner) {
  const edges=[];
  for(let child=node,parent=node.parent;parent&&parent!==owner;child=parent,parent=parent.parent){
    if(ts.isIfStatement(parent)||ts.isConditionalExpression(parent)){
      if(parent.expression!==child&&parent.condition!==child)edges.push((parent.elseStatement===child||parent.whenFalse===child?'else':'if')+'@'+lineOf(parent));
    }else if(ts.isCatchClause(parent))edges.push('catch@'+lineOf(parent));
    else if(ts.isTryStatement(parent)&&parent.finallyBlock===child)edges.push('finally@'+lineOf(parent));
    else if(ts.isCaseClause(parent)||ts.isDefaultClause(parent))edges.push('case@'+lineOf(parent));
    else if(ts.isBinaryExpression(parent)&&parent.right===child&&['||','&&','??'].includes(parent.operatorToken.getText()))
      edges.push(parent.operatorToken.getText()+'@'+lineOf(parent));
  }
  return edges.reverse().join('→');
}
function effects(node,check) {
  const expr=node.expression;
  const name=callName(expr);
  if (name==='wait' && expr.expression?.getText()==='Atomics') return 'Atomics.wait';
  const methodNode=name==='native'&&expr.expression ? expr.expression : expr;
  const symbol=symbolAt(check,methodNode.name??methodNode);
  // Resolve a local alias or destructuring through the *called* declaration.
  const decl=check.getResolvedSignature(node)?.declaration;
  for(const source of [decl,...(symbol?.declarations??[])]){
    if(!source?.getSourceFile().isDeclarationFile)continue;
    const method=source.name?.text;
    const file=path.basename(source.getSourceFile().fileName).replace(/\.d\.ts$/,'');
    if(file==='sqlite'&&['DatabaseSync','StatementSync'].includes(source.parent?.name?.text)){
      if(ts.isConstructorDeclaration(source))return 'sqlite.'+source.parent.name.text;
      if(['close','open','prepare','exec','get','all','run','iterate'].includes(method))return 'sqlite.'+method;
    }
    if(!method?.endsWith('Sync'))continue;
    if(builtin.test(file))return file+'.'+method+(name==='native'?'.native':'');
  }
}
export function sourceProgram() {
  const config = ts.readConfigFile('tsconfig.json',ts.sys.readFile);
  const {options}=ts.parseJsonConfigFileContent(config.config,ts.sys,'.');
  const names=fs.readdirSync(sourceRoot,{recursive:true}).map(x=>sourceRoot+stem(x)).filter(x=>/\.[cm]?ts$/.test(x)&&!/(?:\/tests\/|\.test\.[cm]?ts$|\.d\.[cm]?ts$)/.test(x)).sort();
  return ts.createProgram(names,options);
}
const operation = fn => pathOf(fn)+':'+lineOf(fn)+' '+functionName(fn);

export function graph(program, expected, hooks = {}) {
  const check=program.getTypeChecker();
  const sources=program.getSourceFiles().filter(sf=>!sf.isDeclarationFile&&path.relative('.',sf.fileName).replaceAll('\\','/').startsWith(sourceRoot));
  const files=new Set(sources);
  const nodes=new Map(),sites=new Map(),bindings=new Map(),deferred=[];
  function record(fn) {
    if(!nodes.has(fn)) nodes.set(fn,{from:new Map(),to:new Map(),unresolved:[],timed:false});
    return nodes.get(fn);
  }
  function link(from,to,kind,call) {
    if(!to||!files.has(to.getSourceFile())||from===to)return;
    hooks.edge?.(from,to,kind,call);
    const src=record(from), dest=record(to);
    if(src.to.get(to)==='repeat'||src.to.get(to)==='call'&&kind!=='repeat')return;
    src.to.set(to,kind);
    dest.from.set(from,kind);
  }
  function bind(slot,impl) {
    if(!slot)return;
    const fns=targets(impl,check).filter(fn=>files.has(fn.getSourceFile()));
    if(!fns.length)return;
    if(!bindings.has(slot))bindings.set(slot,new Set());
    for(const fn of fns)bindings.get(slot).add(fn);
  }
  function examine(node,owner,loop) {
    const expr=node.expression, name=callName(expr);
    const sf=node.getSourceFile(), pos=sf.getLineAndCharacterOfPosition(node.getStart());
    const loc=sourceRoot+pathOf(node)+':'+(pos.line+1)+':'+(pos.character+1);
    const item=expected.get(loc);
    const method=item && item.call===expr.getText().replace(/\s/g,'') ? item.call : effects(node,check) ?? hooks.effect?.(node,check);
    if(method){
      // db.prepare(...).all(...) has two separate signatures with the same expression start.
      const member=!item&&expr.name ? sf.getLineAndCharacterOfPosition(expr.name.getStart()) : pos;
      const location=sourceRoot+pathOf(node)+':'+(member.line+1)+':'+(member.character+1);
      assert(!sites.has(location),'duplicate '+location);
      sites.set(location,{owner,method,loop,guard:guards(node,owner),node});
      return;
    }
    hooks.arguments?.(node,owner,check);
    const fn=check.getResolvedSignature(node)?.declaration;
    const local=fn&&files.has(fn.getSourceFile())&&ts.isFunctionLike(fn)&&fn.body;
    const candidates=local?[fn]:targets(expr,check);
    for(const target of candidates)link(owner,target,loop?'repeat':'call',node);
    if(!candidates.length&&(!fn||files.has(fn.getSourceFile()))){
      let slot=symbolAt(check,expr.name??expr)?.valueDeclaration;
      if(slot&&ts.isBindingElement(slot)&&ts.isObjectBindingPattern(slot.parent)){
        const key=slot.propertyName??slot.name;
        if(ts.isIdentifier(key))slot=check.getTypeAtLocation(slot.parent).getProperty(key.text)?.valueDeclaration??slot;
      }
      deferred.push({owner,slot,at:lineOf(node),node});
    }
    for(const [i,arg] of node.arguments?.entries()??[]){
      if(ts.isFunctionLike(arg)||ts.isIdentifier(arg)||ts.isPropertyAccessExpression(arg)){
        for(const callback of targets(arg,check)){
          if(!files.has(callback.getSourceFile()))continue;
          const timed=timerCall.has(name);
          if(timed)record(callback).timed=true;
          if(local && fn.parameters[i]) bind(fn.parameters[i],callback);
          else link(owner,callback,timed?'timer':loopCall.has(name)?'repeat':'callback',node);
        }
      }
    }
  }
  function walk(node,owner,loop=false) {
    if(ts.isFunctionLike(node)&&node.body){owner=node;record(owner);loop=false;}
    if(ts.isIterationStatement(node,false))loop=true;
    if(ts.isPropertyAssignment(node)||ts.isShorthandPropertyAssignment(node)||ts.isMethodDeclaration(node)){
      if(ts.isObjectLiteralExpression(node.parent)&&node.name&&ts.isIdentifier(node.name)){
        const slot=check.getContextualType(node.parent)?.getProperty(node.name.text)?.valueDeclaration;
        if(slot)bind(slot,node);
      }
    }
    if(ts.isCallExpression(node)||ts.isNewExpression(node))examine(node,owner,loop);
    ts.forEachChild(node,n=>walk(n,owner,loop));
  }
  for(const sf of sources){record(sf);walk(sf,sf);}
  for(const {owner,slot,at,node} of deferred){
    const choices=bindings.get(slot);
    if(choices?.size)for(const fn of choices)link(owner,fn,'injection',node);
    else record(owner).unresolved.push(at);
  }
  for(const loc of expected.keys())if(!sites.has(loc)&&!process.argv.includes('--preview'))throw new Error('stale ledger '+loc);
  return {nodes,sites,files:files.size};
}

// Product entry points, not inferred from textual imports. Each BFS retains a shortest possible route.
// Links through a timer or callback describe registration and need stack evidence for timing claims.
const entryRules = [
  ['实际轮换前置',/^(dispatchTurn|prewarmSessionForUpcomingTurn|prepareTurnSession|postContextGuardCompact|handleSessionsAndLiveRoutes|wireBackend|createAgyRpcFacades|executeCliTurnWithSlot)$/],
  ['版本诊断',/^(getLocalVersionInfoAsync|readGitHeadMetaAsync|requireUpdateChannelAsync|collectLocalVersion|resolveRepoSlugAsync)$/],
  ['外观保存',/^(handleUiPrefs|saveAppearance|saveBackground|clearBackground|createWallpaperStore|writeJsonAsync|publishAtomicText)$/],
  ['桌面轮询',/^(queryWindowsClientAndSmtc|startProcessHook|startRunningAlivePoll|startFallbackIdlePoll)$/],
  ['客户端预热和尾读',/^(preparePromptTokens|prepareRotation|resolveTurnTokens|probeTranscriptLastPromptTokensAsync|readStableTail)$/],
  ['消息收发',/^(handleIncoming|runConversation|routeNonV2IncomingMessage|handleGenericChannelMessage|beginTurn|sendMessagesV2|sendBurstToQQ)$/],
  ['推理',/^(executeClientLsTurn|executeClientLsTurnMethod|executeExternalApiTurnMethod|executeCliTurn|executeTurn)$/],
  ['上下文统计',/^getSessionContextStats/],
  ['会话恢复',/^(_loadState|preparePromptTokens)$/],
  ['轮换',/^(willRotateOnNextTurn|checkAndRotateIfNeeded)/],
  ['群记忆',/^(getGroupMemory|getGroupDetail|appendLinkedGroupInjections|getGroupRecentMessagesForStyle|recallGroupMemory|loadFactVectors|publish|loadAll|saveAll)$/, /memory|reminder/],
  ['控制台',/^(serveConsolePage|serveStatus|listenConsoleServer|handleConfigOperations|handleConsoleRequest)$/],
  ['角色',/^(postRoles|postRole$|getRoles|importRole|batchImportRole|handleRole)/],
  ['插件',/^(reload|load|dispatch|postExtension|installExtension|loadExtensions|loadPublishFiles)/,/plugin-hosts|extension/],
  ['轮询',/^(readCycle|runBiliPollTick|runReminderPollTick|pollTurn|runCheckDshOnce)$/],
  ['定时器',/^startReminderTimer$/],
  ['日志',/^(appendActivity|log|flushLogs|createCappedLogger|drain)$/, /bootstrap-fs-and-lock|v5-capped-log/],
  ['更新',/^(performOnlineUpdate|checkPluginUpdate|extractTarGzBuffer|refreshConsoleMcpServer|getLocalVersionInfo)$/],
  ['退出与取消',/^(exitBridgeGracefully|runStopSequence|stopSessionWork|flushStateSync|cancelSession|shutdown)$/],
  ['冷启动',/^(ensureRuntimeInitialized|createBackupAndRunStartupMigrations|AgyClient|startBridge|loadRoles|startLiteServer)$/],
  ['存档提交与重试',/^(atomicWriteJson|atomicWriteText|commitLocked|saveConfigStore)$/],
  ['媒体与表情',/^(uninstallOfficialStickerPack|installOfficialStickerPack|createMediaAnalysisCache|normalizeMedia|normalizeImage|cleanupWorkspace|uninstallPack)/],
];
function forward(nodes,starts) {
  const via=new Map(starts.map(n=>[n,null]));
  for(const node of via.keys())for(const next of nodes.get(node).to.keys())if(!via.has(next))via.set(next,node);
  return via;
}
function pathText(nodes,list) {
  return list.map((n,i)=>i===0?operation(n):' →'+nodes.get(list[i-1]).to.get(n)+'→ '+operation(n)).join('');
}
function upstream(nodes,owner) {
  const via=new Map([[owner,null]]);
  let outer=owner;
  for(const node of via.keys()){
    const next=nodes.get(node).from;
    if(!next.size){outer=node;break;}
    for(const caller of next.keys())if(!via.has(caller)){via.set(caller,node);outer=caller;}
  }
  const list=[];
  while(outer){list.push(outer);outer=via.get(outer);}
  return pathText(nodes,list);
}

const critical=new Map(Object.entries({
 '370':'宠物资源切换的两次移动不可分割，等待会暴露半套资源',
 '371':'卷内切换故障须逆序恢复已移动目录，禁止中途重入',
 '721':'同进程改名前验证来源及错误优先级',
 '722':'同进程目标重名保护，与改名之间不能插入等待',
 '723':'同卷改名及角色引用同步提交，故障检查后复核映射',
 '724':'删除前异步备份，提交时再次核对版本并同步清理引用'
}));
function scenarios() {
  const byId=new Map();
  for(const [i,t] of read('io88-traces').entries()){
    if(!byId.has(t.id))byId.set(t.id,[]);
    byId.get(t.id).push({...t,line:i+2});
  }
  return byId;
}
function evidence(samples) {
  const peak=samples.reduce((a,b)=>!a||+b.maxUs>+a.maxUs?b:a,null);
  const stack=samples.reduce((a,b)=>!a||b.stack.split('>').length>a.stack.split('>').length?b:a,null);
  return {
    thread:[...new Set(samples.map(t=>t.thread))].join('/')||'未测',
    syntheticCalls:samples.length?samples.reduce((n,t)=>n+Number(t.calls),0):'',
    maxUs:peak?.maxUs, peakSource:peak?peak.scenario+'#'+peak.line:'',
    deepestStack:stack?.stack,stackSource:stack?stack.scenario+'#'+stack.line:'',
  };
}
function classify(id,current,r,ev,meta) {
  if(!current)return /异步/.test(r?.reason||'')?'已异步化原点':'已移除原点';
  if(critical.has(id)||meta?.classification==='必要同步临界区')return '保留临界区';
  if(ev.thread==='worker')return '仅采样到 Worker';
  if(!ev.syntheticCalls)return '未命中待验证';
  if(meta?.classification==='历史兼容接口')return '保留兼容入口';
  if(+ev.maxUs>20000)return '已见慢样本待归因';
  return '有样本，生产频率待测';
}

function report() {
  const before=dict(read('indirect93-before')),ledger=dict(read('io88-ledger')),audit=dict(read('V5-SYNC-IO-AUDIT'));
  const review=dict(read('io91-review')),pending=dict(read('pending91')),traces=scenarios();
  const preview=process.argv.includes('--preview');
  assert.equal(before.size,1068);
  for(const key of [...before.keys(),...review.keys(),...pending.keys()])assert(ledger.has(key),'lost '+key);
  const active=new Map([...audit.values()].filter(r=>r.current).map(r=>[r.current,r]));
  const {nodes,sites,files}=graph(sourceProgram(),active);
  console.log({files,functionsAndModules:nodes.size,sites:sites.size,reviewed:active.size});
  const rows=[],paths=[],counts=[],origins=new Map(),unresolved=new Map();
  const ids=new Map([...sites].map(([loc,s])=>[loc,active.get(loc)?.id??'extra-'+loc]));
  for(const [group,rule,file] of entryRules){
    const starts=[...nodes.keys()].filter(n=>rule.test(functionName(n))&&(!file||file.test(pathOf(n)))||group==='定时器'&&nodes.get(n).timed);
    const via=forward(nodes,starts);
    for(const n of via.keys())if(nodes.get(n).unresolved.length){
      if(!unresolved.has(n))unresolved.set(n,[]);
      unresolved.get(n).push(group);
    }
    let reached=0;
    for(const [loc,{owner,method}] of sites){
      if(!via.has(owner))continue;
      const list=[];
      for(let n=owner;n;n=via.get(n))list.push(n);
      const chain=pathText(nodes,list.reverse());
      paths.push({group,id:ids.get(loc),current:loc,call:method,chain,
        dynamic:list.some(n=>nodes.get(n).unresolved.length)?'存在未解析调用':'',
        indirect:list.length>1?'是':'入口内'});
      if(!origins.has(loc))origins.set(loc,[]);
      origins.get(loc).push(group);
      reached++;
    }
    counts.push({group,entryFunctions:starts.length,reachableFunctions:via.size,possibleSites:reached,
      unknownCalls:[...via.keys()].reduce((total,n)=>total+nodes.get(n).unresolved.length,0)});
  }
  console.table(counts);
  const reverse=new Map();
  const add=(id,loc)=>{
    const site=sites.get(loc), r=ledger.get(id), old=before.get(id),meta=audit.get(id);
    const observation=evidence(traces.get(id)??[]),status=classify(id,loc,r,observation,meta);
    if(r&&!preview){
      assert.equal(r.current,meta.current);
      assert.equal(+r.calls||0,+observation.syntheticCalls||0,id+' samples');
      if(loc)assert.equal(r.siteHash,meta.signature);
    }
    if(!site&&loc&&preview)return;
    const owner=site?.owner;
    if(owner&&!reverse.has(owner))reverse.set(owner,upstream(nodes,owner));
    const info=nodes.get(owner);
    const chain=owner?reverse.get(owner):'';
    const callers=info?[...info.from].map(([fn,kind])=>kind+' '+operation(fn)):[];
    const reviewRow=review.get(id);
    rows.push({id,group:r?.group??'额外扫描',current91:old?.current91,current:loc,
      area:!loc?'历史':loc.startsWith('src/core/')?'核心':loc.startsWith('src/scripts/')?'辅助脚本':
        loc.startsWith('src/sidecars/')?'侧车':/^src\/(mods|market-catalog)\//.test(loc)?'插件':'其他源码',
      change:!old?(loc?'新增覆盖':'前轮已移除'):!loc?'本轮移除':old.current91===loc?'坐标不变':'坐标变化',
      call:site?.method??meta?.call,phase:reviewRow?.scenario??r?.phase??functionName(owner),condition:site?.guard,context:r?.context??(ts.isSourceFile(owner)?'module':owner.modifiers?.some(m=>m.kind===ts.SyntaxKind.AsyncKeyword)?'async':'sync'),
      entryFamilies:origins.get(loc)?.join('|'),upstream:chain,
      immediateCallers:callers.length,callerExamples:callers.slice(0,3).join('|'),
      dynamicLines:info?[...new Set(info.unresolved)].join('|'):'',
      amplification:site?.loop?'循环内':/→repeat→/.test(chain)||callers.some(x=>x.startsWith('repeat '))?'集合回调':'循环放大待测',
      ...observation,calls91:old?.calls91,peakUs91:old?.peakUs91,
      gap91:pending.get(id)?.status91,review91:reviewRow?.review,status,
      reason:critical.get(id)??r?.reason??'原文件系统口径外，须按调用线程实测',
      followup:pending.get(id)?.nextTest??reviewRow?.retest??(loc?'核对冷启动和稳态、失败重试及取消；未命中不能判为安全':'确认原位置无同步调用')});
  };
  for(const r of ledger.values())add(r.id,r.current);
  for(const [loc,id] of ids)if(!active.has(loc))add(id,loc);
  console.log('area',Object.fromEntries([...new Set(rows.map(r=>r.area))].map(a=>[a,rows.filter(r=>r.area===a).length])));
  console.log('additional',rows.filter(r=>r.group==='额外扫描').length,'routes',paths.length,'owners',reverse.size);
  if(preview)return;
  assert.equal(rows.filter(r=>r.current).length,sites.size);
  assert.equal(new Set(rows.map(r=>r.id)).size,rows.length);
  table('sites',rows);
  table('paths',paths);
  table('entries',counts);
  table('unresolved',[...unresolved].map(([fn,groups])=>({function:operation(fn),groups:groups.join('|'),
    lines:[...new Set(nodes.get(fn).unresolved)].join('|')})));
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)report();
