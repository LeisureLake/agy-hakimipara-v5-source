// Read-only. Output candidates on stdout for explicit review, never write approvals.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';
import { writerInjections } from './writer-injections101.mjs';
import { graph, sourceProgram } from './indirect93.mjs';

const source = node => path.relative('.',node.getSourceFile().fileName).replaceAll('\\','/');
const at = node => source(node)+':'+(node.getSourceFile().getLineAndCharacterOfPosition(node.getStart()).line+1);
const digest = text => createHash('sha256').update(text).digest('hex').slice(0,24);

function symbolPath(node) {
  const names=[];
  for(let n=node;n&&!ts.isSourceFile(n);n=n.parent) {
    if(ts.isClassLike(n) || ts.isFunctionLike(n) && n.body) {
      const name=n.name || n.parent.name;
      if(name && ts.isIdentifier(name)) names.push(name.text);
      else if(ts.isConstructorDeclaration(n)) names.push('constructor');
      else if(ts.isCallExpression(n.parent)) {
        const call=n.parent.expression;
        names.push('@'+(call.name?.text ?? call.text ?? 'call')+'['+n.parent.arguments.indexOf(n)+']');
      } else names.push('@'+ts.SyntaxKind[n.kind]);
    }
  }
  return source(node)+'#'+(names.reverse().join('.')||'<module>');
}

// Keep literals intact, ignore whitespace and line breaks, never emit source strings or SQL.
function signature(node) {
  const parts=[];
  function visit(n) {
    parts.push(n.kind);
    if(ts.isIdentifier(n)||ts.isLiteralExpression(n)||ts.isTemplateLiteralToken(n)) parts.push(n.text);
    ts.forEachChild(n,visit);
  }
  visit(node);
  return digest(JSON.stringify(parts));
}
function nativeBinding(check,id,library,name){
  const sym=check.getSymbolAtLocation(id);
  const target=sym?.flags & ts.SymbolFlags.Alias ? check.getAliasedSymbol(sym) : sym;
  return target?.name===name && target.declarations?.some(d=>path.basename(d.getSourceFile().fileName)===library+'.d.ts');
}
function workerBranch(check,node,owner){
  for(let n=node;n&&n!==owner;n=n.parent){
    const parent=n.parent;
    if(!parent || !ts.isIfStatement(parent))continue;
    const test=parent.expression;
    const neg=ts.isPrefixUnaryExpression(test)&&test.operator===ts.SyntaxKind.ExclamationToken;
    if(neg?parent.thenStatement!==n:parent.elseStatement!==n)continue;
    const id=neg?test.operand:test;
    if(ts.isIdentifier(id)&&nativeBinding(check,id,'worker_threads','isMainThread'))return true;
  }
  return false;
}
function extraEffect(node,check){
  const decl=check.getResolvedSignature(node)?.declaration;
  if(decl?.name?.text==='wait' && decl.parent?.name?.text==='Atomics')return 'Atomics.wait';
  const expr=node.expression;
  const id=expr.name??expr;
  if(ts.isIdentifier(id)&&/Sync$/.test(id.text)){
    for(const lib of ['fs','zlib','child_process']) if(nativeBinding(check,id,lib,id.text))return lib+'.'+id.text;
  }
}
function add(rows,key,node) {
  if(!rows.has(key))rows.set(key,[]);
  rows.get(key).push(at(node));
}
export function inventory(program){
  const check=program.getTypeChecker();
  const edges=new Map(), reviewed=new Map(), pending=new Map(), isolated=new Map();
  const callbacks=[];
  const {sites,nodes,files}=graph(program,new Map(),{
    effect:extraEffect,
    arguments(node,owner,checker){
      for(const arg of node.arguments??[]){
        if(!ts.isIdentifier(arg)&&!ts.isPropertyAccessExpression(arg))continue;
        const sym=checker.getSymbolAtLocation(arg.name??arg);
        const target=sym?.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(sym) : sym;
        for(const decl of target?.declarations??[]){
          const lib=path.basename(decl.getSourceFile().fileName,'.d.ts');
          const name=decl.name?.text;
          if(!name?.endsWith('Sync')||!['fs','zlib','child_process'].includes(lib))continue;
          callbacks.push({owner,node:arg,method:lib+'.'+name,guard:'callback'});
          break;
        }
      }
    },
    edge(from,to,kind,call){
      if(!edges.has(to))edges.set(to,[]);
      edges.get(to).push({from,kind,call});
    },
  });
  const ids=new Map();
  function key(n){
    if(!ids.has(n))ids.set(n,symbolPath(n));
    return ids.get(n);
  }
  const affected=new Set();
  for(const {node,owner,method,loop,guard} of [...sites.values(),...callbacks]){
    const worker=workerBranch(check,node,owner);
    const shape=[loop?'loop':'once',guard.replace(/@\d+/g,'')||'plain',signature(node)];
    const record=['site',worker?'worker':'potential-main',key(owner),method,...shape].join('\t');
    add(worker?isolated:reviewed,record,node);
    if(!worker)affected.add(owner);
  }
  writerInjections(check,nodes,sites,edges,(owner,node,target,kind)=>{
    const worker=workerBranch(check,node,owner);
    const record=['site',worker?'worker':'potential-main',key(owner),'json.'+kind,
      target?key(target):'structural',signature(node)].join('\t');
    add(worker?isolated:reviewed,record,node);
  });
  // Traverse every incoming edge, not just one shortest witness per root.
  // A new caller of an unchanged wrapper changes the graph even when all sinks were already reachable.
  for(const to of affected){
    for(const {from,kind,call} of edges.get(to)??[]){
      const worker=workerBranch(check,call,from);
      const record=['edge',worker?'worker':'potential-main',key(from),kind,key(to)].join('\t');
      add(worker?isolated:reviewed,record,call);
      if(!worker)affected.add(from);
    }
  }
  for(const [fn,meta] of nodes){
    for(const line of meta.unresolved){
      const id=key(fn);
      if(!pending.has(id))pending.set(id,new Set());
      pending.get(id).add(line);
    }
  }
  return {reviewed,isolated,pending,files,sites:sites.size+callbacks.length};
}

export function snapshot(report) {
  return [...report.reviewed].map(([key,items])=>items.length+'\t'+key).sort().join('\n')+'\n';
}
export function compare(report,baseline) {
  const known=new Map();
  for(const row of baseline.trimEnd().split(/\r?\n/).filter(Boolean)){
    const cut=row.indexOf('\t');
    const count=Number(row.slice(0,cut)), key=row.slice(cut+1);
    assert(Number.isSafeInteger(count)&&count>0&&!known.has(key)&&/^(edge|site)\tpotential-main\tsrc\//.test(key),'invalid blocking baseline');
    known.set(key,count);
  }
  const added=[],removed=[];
  for(const [key,locations] of report.reviewed){
    const delta=locations.length-(known.get(key)??0);
    if(delta>0)added.push({key,delta,locations});
    else if(delta<0)removed.push({key,delta});
    known.delete(key);
  }
  for(const [key,count] of known)removed.push({key,delta:-count});
  return {added,removed};
}

function main() {
  const mode=process.argv[2];
  assert([undefined,'--candidate','--pending'].includes(mode)&&process.argv.length<=3,'unexpected arguments');
  const report=inventory(sourceProgram());
  assert(report.files>0&&report.sites>0,'empty product scan');
  if(mode==='--candidate')return process.stdout.write(snapshot(report));
  if(mode==='--pending'){
    for(const [name,lines] of report.pending)console.log(name,[...lines].join(','));
    return;
  }
  const baseline=fs.readFileSync('tools/blocking94.tsv','utf8');
  const {added,removed}=compare(report,baseline);
  console.log(JSON.stringify({files:report.files,sites:report.sites,workerOnly:report.isolated.size,
    pendingDynamicOwners:report.pending.size,additions:added.length,retired:removed.length}));
  for(const change of [...added,...removed]) console.error(JSON.stringify(change));
  if(added.length||removed.length)process.exitCode=1;
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)main();
