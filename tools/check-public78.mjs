// Compare the installed surface with Git objects. Do not load scripts or execute plugin code.
import ts from 'typescript';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';

const pin='8b8878eab1ced5b8e4d557e9f41afa59c7604b84';
const repo=process.env.HAKIMI_TEST_GIT_REPO||'../agyhakimipara';
const git=(args,input)=>execFileSync('git',['-C',repo,...args],{input,maxBuffer:128*1024*1024});
assert.equal(git(['rev-parse','v4.9.10^{commit}']).toString().trim(),pin);
const list=fs.readFileSync('docs/architecture77-modules.csv','utf8').trimEnd().split(/\r?\n/).slice(1)
  .map(line=>line.split(',')).filter(row=>row[3]==='true').map(row=>row[1]);
assert.equal(new Set(list).size,472);
const objects=git(['cat-file','--batch'],list.map(f=>pin+':'+f+'\n').join(''));
let offset=0;
function parse(file,data) {
  const tree=ts.createSourceFile(file,data.toString('utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.JS);
  assert.equal(tree.parseDiagnostics.length,0,file);
  const names=new Set(),stars=[];
  const add=node=>{
    if(ts.isIdentifier(node))names.add(node.text);
    else for(const e of node.elements)if(ts.isBindingElement(e))add(e.name);
  };
  for(const s of tree.statements){
    if(ts.isExportAssignment(s)) names.add('default');
    if(ts.isExportDeclaration(s)){
      if(!s.exportClause) stars.push(path.posix.join(path.posix.dirname(file),s.moduleSpecifier.text));
      else if(ts.isNamespaceExport(s.exportClause)) add(s.exportClause.name);
      else for(const e of s.exportClause.elements) names.add(e.name.text);
    }
    if(!s.modifiers?.some(m=>m.kind===ts.SyntaxKind.ExportKeyword)) continue;
    if(s.modifiers.some(m=>m.kind===ts.SyntaxKind.DefaultKeyword)) names.add('default');
    else if(ts.isVariableStatement(s)) for(const d of s.declarationList.declarations)add(d.name);
    else if(s.name) add(s.name);
  }
  return {names,stars};
}
const old=new Map(),current=new Map();
for(const file of list){
  const newline=objects.indexOf(10,offset);
  const [oid,kind,length]=objects.toString('ascii',offset,newline).split(' ');
  assert.equal(kind,'blob',file);
  const start=newline+1,end=start+Number(length);
  assert.ok(oid && end<objects.length && objects[end]===10,file);
  old.set(file,parse(file,objects.subarray(start,end)));
  offset=end+1;
}
assert.equal(offset,objects.length);
function surface(graph,file,seen=new Set()){
  if(seen.has(file))return [];
  seen.add(file);
  if(!graph.has(file) && graph===current){
    assert.ok(!file.startsWith('..')&&!path.isAbsolute(file));
    graph.set(file,parse(file,fs.readFileSync(path.join('.runtime-ts',file))));
  }
  assert.ok(graph.has(file),file);
  const {names,stars}=graph.get(file);
  const result=new Set(names);
  for(const target of stars)for(const name of surface(graph,target,seen))if(name!=='default')result.add(name);
  return result;
}
let checked=0;
const missing=[];
for(const file of list) {
  const before=surface(old,file), after=surface(current,file);
  checked+=before.size;
  for(const name of before)if(!after.has(name))missing.push({file,name});
}
console.log(JSON.stringify({pin,paths:list.length,checked,missing},null,2));
assert.ok(checked>=2578);
assert.equal(missing.length,0);
