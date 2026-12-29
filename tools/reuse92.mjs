// check-quality78 handles verbatim clones. Here compare renamed parameters of
// substantial top-level functions and flag modules made only of call-throughs.
import ts from 'typescript';
import {readdirSync,readFileSync} from 'node:fs';
import {join} from 'node:path';

const format={removeComments:true,newLine:ts.NewLineKind.LineFeed};
const printer=ts.createPrinter(format);
const exported=n=>n.modifiers?.some(m=>m.kind===ts.SyntaxKind.ExportKeyword);
const simple=n=>ts.isIdentifier(n.name)&&!n.initializer;
const callable=n=>n&&(ts.isFunctionExpression(n)||ts.isArrowFunction(n));

function forward(fn,imports){
  if(fn.asteriskToken||fn.modifiers?.some(m=>m.kind===ts.SyntaxKind.AsyncKeyword)||!fn.parameters.every(simple))return false;
  let call=fn.body;
  if(!call)return false;
  if(ts.isBlock(call)){
    const [only]=call.statements;
    if(call.statements.length!==1||!ts.isReturnStatement(only))return false;
    call=only.expression;
  }
  if(!call||!ts.isCallExpression(call)||call.questionDotToken||fn.parameters.length!==call.arguments.length)return false;
  const target=call.expression;
  const base=ts.isPropertyAccessExpression(target)?target.expression:target;
  if(!ts.isIdentifier(base)||!imports.has(base.text))return false;
  return call.arguments.every((arg,i)=>{
    const p=fn.parameters[i];
    if(Boolean(p.dotDotDotToken)!==ts.isSpreadElement(arg))return false;
    const value=ts.isSpreadElement(arg)?arg.expression:arg;
    return ts.isIdentifier(value)&&value.text===p.name.text;
  });
}

function checkBody(fn,source,seen,errors){
  const body=fn.body;
  if(!body||!ts.isBlock(body)||body.statements.length<3||!fn.parameters.length||!fn.parameters.every(simple))return;
  const text=printer.printNode(ts.EmitHint.Unspecified,body,source);
  if(text.length<300)return;
  const params=new Map(fn.parameters.map((p,i)=>[p.name.text,'$param92_'+i]));
  // Do not reinterpret property keys or identifiers captured by nested scopes.
  function ambiguous(n){
    return ts.isFunctionLike(n)||ts.isClassLike(n)||
      (ts.isIdentifier(n)&&params.has(n.text)&&ts.isDeclarationName(n))||ts.forEachChild(n,ambiguous);
  }
  if(ambiguous(body))return;
  const normalized=ts.createPrinter(format,{
    substituteNode(hint,n){
      if(ts.isIdentifier(n)&&params.has(n.text)&&ts.isExpressionNode(n)&&
        !(ts.isPropertyAccessExpression(n.parent)&&n.parent.name===n))return ts.factory.createIdentifier(params.get(n.text));
      return n;
    }
  }).printNode(ts.EmitHint.Unspecified,body,source);
  const site=source.fileName+':'+(source.getLineAndCharacterOfPosition(fn.getStart()).line+1);
  const previous=seen.get(normalized);
  if(!previous)seen.set(normalized,{site,text});
  else if(previous.text!==text)errors.push(site+' duplicates '+previous.site+' after parameter renaming. Reuse the existing logic.');
}

export function checkReuse(root){
  const errors=[],seen=new Map(),src=join(root,'src');
  for(const file of readdirSync(src,{recursive:true}).map(f=>f.replaceAll('\\','/')).sort()){
    if(!/\.[cm]?ts$/.test(file)||/^(?:tests\/)|\.d\.[cm]?ts$/.test(file))continue;
    const source=ts.createSourceFile(file,readFileSync(join(src,file),'utf8'),ts.ScriptTarget.Latest,true);
    if(source.parseDiagnostics.length)throw Error('Parse failed: '+file);
    const imports=new Set(),functions=[];
    let other=false;
    for(const s of source.statements){
      if(ts.isImportDeclaration(s)){
        const clause=s.importClause;
        if(!clause){other=true;continue;}
        if(clause.isTypeOnly||!s.moduleSpecifier.text.startsWith('.'))continue;
        if(clause.name)imports.add(clause.name.text);
        const bindings=clause.namedBindings;
        if(bindings&&ts.isNamespaceImport(bindings))imports.add(bindings.name.text);
        if(bindings&&ts.isNamedImports(bindings))for(const b of bindings.elements)if(!b.isTypeOnly)imports.add(b.name.text);
      }else if(ts.isFunctionDeclaration(s)&&s.body){
        functions.push({fn:s,public:exported(s)});
      }else if(ts.isVariableStatement(s)){
        for(const d of s.declarationList.declarations){
          if(callable(d.initializer))functions.push({fn:d.initializer,public:exported(s)});
          else other=true;
        }
      }else if(!ts.isTypeAliasDeclaration(s)&&!ts.isInterfaceDeclaration(s)&&!ts.isExportDeclaration(s))other=true;
    }
    for(const {fn} of functions)checkBody(fn,source,seen,errors);
    if(!other&&functions.some(f=>f.public)&&functions.every(f=>forward(f.fn,imports)))
      errors.push(file+' only forwards arguments. Prefer a direct import or named re-export.');
  }
  return errors;
}
