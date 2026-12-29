// Supplemental per-file budgets. A baseline is a reviewed ceiling, never updated by CI.
import ts from 'typescript';
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';

const logic = new Set([ts.SyntaxKind.AmpersandAmpersandToken,ts.SyntaxKind.BarBarToken,ts.SyntaxKind.QuestionQuestionToken]);
const blocking = /^(?:\w+Sync|execSync)$/;
const system = /^(?:node:)?(?:fs|child_process|zlib)$/;
const hash = text=>createHash('sha256').update(text).digest('hex');
const printer=ts.createPrinter({removeComments:true,newLine:ts.NewLineKind.LineFeed});
function decision(n) {
  return ts.isIfStatement(n)||ts.isCaseClause(n)||ts.isCatchClause(n)||ts.isConditionalExpression(n)||
    ts.isIterationStatement(n,false)||(ts.isBinaryExpression(n)&&logic.has(n.operatorToken.kind));
}

export function inspect(file,text) {
  const tree=ts.createSourceFile(file,text,ts.ScriptTarget.Latest,true);
  if(tree.parseDiagnostics.length) throw new Error('Parse failed: '+file);
  const bindings=new Map(), aliases=new Set(), clones=[], deps=new Set(), calls=[];
  const budget={medium:0,high:0,excess:0,any:0,ignore:0,io:0,asyncIO:0};
  const line=n=>tree.getLineAndCharacterOfPosition(n.getStart()).line+1;
  for(const n of tree.statements) {
    if(!ts.isImportDeclaration(n)||!system.test(n.moduleSpecifier.text)) continue;
    const clause=n.importClause;
    if(clause?.name) aliases.add(clause.name.text);
    const named=clause?.namedBindings;
    if(named && ts.isNamespaceImport(named))aliases.add(named.name.text);
    if(named && ts.isNamedImports(named))for(const x of named.elements)bindings.set(x.name.text,x.propertyName?.text??x.name.text);
  }
  function walk(n,owner) {
    if(n.kind===ts.SyntaxKind.AnyKeyword)budget.any++;
    const dynamic=ts.isCallExpression(n)&&(n.expression.kind===ts.SyntaxKind.ImportKeyword||n.expression.getText()==='require');
    const spec=dynamic?n.arguments[0]:ts.isImportTypeNode(n)?n.argument.literal:n.moduleSpecifier;
    if(spec && ts.isStringLiteralLike(spec) && spec.text.startsWith('.'))deps.add(spec.text);
    if(ts.isCallExpression(n)){
      const x=n.expression;
      const member=ts.isPropertyAccessExpression(x)&&aliases.has(x.expression.getText());
      const name=member?x.name.text:bindings.get(x.getText());
      if(name && blocking.test(name)){
        budget.io++;
        if(owner?.async)budget.asyncIO++;
        calls.push([line(n),name,Boolean(owner?.async)]);
      }
    }
    if(ts.isFunctionLike(n)&&n.body) {
      const fn={count:1,async:n.modifiers?.some(m=>m.kind===ts.SyntaxKind.AsyncKeyword)};
      ts.forEachChild(n,child=>walk(child,fn));
      if(fn.count>=15)budget.medium++;
      if(fn.count>=30)budget.high++;
      budget.excess+=Math.max(0,fn.count-14);
      if(ts.isBlock(n.body) && n.body.statements.length>=3 && n.body.getWidth()>250) {
        const body=printer.printNode(ts.EmitHint.Unspecified,n.body,tree);
        if(body.length>=300)clones.push([hash(body),line(n)]);
      }
      return;
    }
    if(owner&&decision(n))owner.count++;
    ts.forEachChild(n,c=>walk(c,owner));
  }
  walk(tree);
  budget.ignore=(text.match(/^\s*\/\/\s*@ts-(?:ignore|nocheck)\b/gm)??[]).length;
  budget.imports=deps.size;
  return {budget,clones,calls};
}

export function scan(entries) {
  const files={},groups=new Map(),io={};
  for(const [file,text] of entries){
    const {budget,clones,calls}=inspect(file,text);
    files[file]=budget;
    if(calls.length)io[file]=calls;
    for(const [id,line] of clones){
      if(!groups.has(id))groups.set(id,[]);
      groups.get(id).push([file,line]);
    }
  }
  const duplicates=Object.fromEntries([...groups].filter(([,sites])=>sites.length>1));
  return {files,duplicates,io};
}

export function compare(report,baseline) {
  const errors=[];
  for(const [file,counts] of Object.entries(report.files)){
    const prior=baseline.files[file]??{};
    for(const [metric,value] of Object.entries(counts)){
      const limit=metric==='imports'?Math.max(12,prior.imports??0):prior[metric]??0;
      if(value>limit)errors.push({file,metric,limit,value});
    }
  }
  for(const [id,sites] of Object.entries(report.duplicates)){
    const allowed=[...(baseline.duplicates[id]??[])];
    for(const [file,line] of sites){
      const idx=allowed.indexOf(file);
      if(idx<0) errors.push({file,line,metric:'duplicate body',sites});
      else allowed.splice(idx,1);
    }
  }
  return errors;
}

if(process.argv[1] && import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
  const sources=fs.readdirSync('src',{recursive:true}).map(f=>f.replaceAll('\\','/'))
    .filter(f=>/\.[cm]?ts$/.test(f)&&!f.startsWith('tests/')).sort();
  const report=scan(sources.map(f=>[f,fs.readFileSync('src/'+f,'utf8')]));
  if(process.argv.includes('--report'))console.log(JSON.stringify(report));
  else {
    const baseline=JSON.parse(fs.readFileSync('tools/quality78.json','utf8'));
    const errors=compare(report,baseline);
    console.log(JSON.stringify({sources:sources.length,duplicateGroups:Object.keys(report.duplicates).length,errors},null,2));
    if(errors.length)process.exitCode=1;
  }
}
