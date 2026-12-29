// This ledger identifies existing predicates rather than offering one reusable branch budget.
// Review removals alongside the associated entry. Never regenerate this list from CI.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import ts from 'typescript';

const file='src/core/bridge.ts';
const shortCircuit=new Set(['&&','||','??','&&=','||=','??=']);
const collections=new Set(['find','filter','map','flatMap','some','every','reduce','forEach','sort']);
const printer=ts.createPrinter({removeComments:true,newLine:ts.NewLineKind.LineFeed});
const print=(node,tree)=>printer.printNode(ts.EmitHint.Unspecified,node,tree).replace(/\n\s*/g,' ');

// Do not duplicate long application regexes in the checker's own source.
function signature(key){
  return key.length<=110 ? key : key.slice(0,28)+' #'+createHash('sha256').update(key).digest('hex').slice(0,20);
}

function predicate(n,tree){
  if(ts.isIfStatement(n))return 'if '+print(n.expression,tree);
  if(ts.isConditionalExpression(n))return 'ternary '+print(n.condition,tree);
  if(ts.isForOfStatement(n))return 'for of '+print(n.expression,tree);
  if(ts.isIterationStatement(n,false)||ts.isSwitchStatement(n))return ts.SyntaxKind[n.kind];
  if(ts.isRegularExpressionLiteral(n))return 'regexp '+n.text;
  if(ts.isCallExpression(n)&&ts.isPropertyAccessExpression(n.expression)&&collections.has(n.expression.name.text))
    return 'collection '+print(n.expression,tree);
  if(ts.isBinaryExpression(n)){
    const op=n.operatorToken.getText(tree);
    if(shortCircuit.has(op))return op+' '+print(n.left,tree);
  }
}

function inspect(text,emit){
  const tree=ts.createSourceFile(file,text,ts.ScriptTarget.Latest,true);
  if(tree.parseDiagnostics.length)throw new Error('Invalid TypeScript in '+file);
  function visit(n){
    const key=predicate(n,tree);
    if(key)emit(signature(key),tree.getLineAndCharacterOfPosition(n.getStart(tree)).line+1);
    ts.forEachChild(n,visit);
  }
  visit(tree);
}

export function checkAssembly(root){
  const remaining=[...reviewed],problems=[];
  inspect(readFileSync(join(root,file),'utf8'),(key,line)=>{
    const index=remaining.indexOf(key);
    if(index<0)problems.push(file+':'+line+' new assembly decision ('+key.split(' ')[0]+'). Move policy to its owner and legacy mapping to the compatibility boundary.');
    else remaining.splice(index,1);
  });
  return problems;
}

const reviewed=[
  "if process.argv[2] === '--check-imports'","for of [process.stdout, process.stderr]",
  "if err?.code === 'EPIPE' || err?.code === 'ERR_STREAM_DESTROYED'","|| err?.code === 'EPIPE'",
  "|| String(pkg?.version || '').trim()","|| pkg?.version","if !parsed || parsed.kind !== 'group'","|| !parsed",
  "ternary parsed.platform === 'wechat'","ternary Array.isArray(memContactsCache?.groups)",
  "collection groups.find","if !g","ternary g.platform === 'wechat'","&& gp === targetPlatform",
  "?? g.group_id ?? g.id","?? g.group_id","?? hit?.group_name ?? hit?.name","?? hit?.group_name",
  "ternary targetPlatform === 'wechat'","regexp /^\\[微信\\]\\s*/","if !welcomeCfg?.enabled",
  "if resolveSessionWakeOverrideV2(key)?.preset === 'at_only'","if !await flushLogs()",
  "if String(reason ?? '').split(':')[0] !== 'fact_check_auto'","?? reason",
  "if !pendingFactCheckPrevCooldown.has(key)","if prev !== undefined && Number.isFinite(prev) && prev > 0",
  "&& prev !== undefined && Number.isFinite(prev)","&& prev !== undefined",
  "if String(reason ?? '').split(':')[0] === 'fact_check_auto'","?? reason","|| uid","if !targetUid",
  "ternary Array.isArray(memContactsCache?.friends)",
  "ternary Array.isArray(ctx.files.state?.contacts?.friends)","collection pool.find","if !f",
  "ternary f.platform === 'wechat'","if fp !== plat","?? f.id ?? f.user_id","?? f.id","ternary hit",
  "|| hit.remark","ternary getCachedGroupMemberNameRef","?? ctx.files.state?.contacts?.friends",
  "ternary snap?.config?.moodEnabled","?? ctx.companion?.companionState?.getState?.()",
  "ternary sc.startsWith('wechat:')","?? ctx.stores.wechatHealth.selfId","?? ctx.stores.selfUserId",
  "?? ctx.social?.currentRoleHint(sc)","|| resolveSessionRole(sc)","if isOwnerQqSessionKey(k)",
  "if isOwnerWechatSessionKey(k)","?? resolveSessionRole(key)","?? wakeReasonSeq(reason)",
  "&& isAgyBackend && ctx.store #d8e0753ab833059ec9dc","&& isAgyBackend && ctx.store #75bbed281364504d691e",
  "&& isAgyBackend && ctx.stores.dshReady && !queued.has(key) && !ctx.stores.pending.has(key)",
  "&& isAgyBackend && ctx.stores.dshReady && !queued.has(key)","&& isAgyBackend && ctx.stores.dshReady",
  "&& isAgyBackend",
  "if !isAgyBackend || !ctx.stores.dshReady || cfg.socialV2?.fastPath?.debouncePrewarm === false",
  "|| !isAgyBackend || !ctx.stores.dshReady","|| !isAgyBackend",
  "if sid && typeof api.prewarmSessionForUpcomingTurn === 'function'","&& sid",
  "if cfg.socialV2?.memoryV2?.enabled !== false",
  "if !bf.skipped && (bf.eventsAdded || bf.profilesAdded || bf.factsAdded)","&& !bf.skipped",
  "|| bf.eventsAdded || bf.profilesAdded","|| bf.eventsAdded","ternary bfErr instanceof Error",
  "?? requestedReadThroughSeqV2(live(st), opts, strict)",
  "if frame.sessionId !== slangLearnerSessionId && !(learnerWaiters.get(frame.sessionId)?.length! > 0)",
  "&& frame.sessionId !== slangLearnerSessionId","ternary Number(guardSt.wakeConfig?.maxWakePerHour) > 0",
  "if !guardSt.wakeConfig.maxWakePerHour && prevMaxWakePerHour > 0","&& !guardSt.wakeConfig.maxWakePerHour",
  "regexp /^[。\\.…·\\s]+$/","|| isPureFinishPunctuation | #7218ab804e53593e431f","|| isPureFinishPunctuation",
  "regexp /(?:^(?:已收尾|进入潜水|本轮唤醒 #894af71248d96f480cad","if storesReady","ternary error instanceof Error",
  "?? error.stack","if error?.code === 'EPIPE' || error?.code === 'ERR_STREAM_DESTROYED'",
  "|| error?.code === 'EPIPE'","?? error?.stack ?? error?.message","?? error?.stack","if storesReady",
];
