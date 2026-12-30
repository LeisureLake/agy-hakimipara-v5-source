// node tools/audit-release-coverage.mjs <measure.log> <coverage dir>...
// Only count code from the independent build or a tag verifier's isolated copy.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import ts from 'typescript';
const [measure,...dirs]=process.argv.slice(2);
assert.ok(measure && dirs.length);
const json = p=>JSON.parse(fs.readFileSync(p,'utf8'));
const manifest=json('dist/standalone.json');
assert.deepEqual(manifest.omitted,[]);
const pin='8b8878eab1ced5b8e4d557e9f41afa59c7604b84';
const git=(...args)=>execFileSync('git',['-C','../agyhakimipara',...args],{maxBuffer:100e6});
assert.equal(git('rev-parse','v4.9.10^{commit}').toString().trim(),pin);
const tag=new Set(git('ls-tree','--name-only','-rz',pin).toString().split('\0'));
const old=[...manifest.rewritten,...manifest.commonJs,...manifest.auxiliaryScripts];
const all=[...old,...manifest.additions].sort();
const records=new Map(json(measure).files.map(x=>[x.output,x]));
assert.equal(new Set(all).size,records.size);
const root=path.resolve('.runtime-ts');
const sha=b=>createHash('sha256').update(b).digest('hex');
const errors=[];
const summary={pin,modules:all.length,originalPaths:old.length,added:manifest.additions.length,imports:0,dynamicLiterals:0};
// Load exact Git blobs without executing the old package or visiting user data.
const batch=execFileSync('git',['-C','../agyhakimipara','cat-file','--batch'],{
  input:old.map(name=>pin+':'+name+'\n').join(''),maxBuffer:128e6
});
const originals=new Map();
let offset=0;
for(const name of old) {
  const end=batch.indexOf(10,offset);
  const length=Number(batch.toString('utf8',offset,end).split(' ').at(-1));
  assert.ok(Number.isSafeInteger(length));
  const data=batch.subarray(end+1,end+1+length);
  originals.set(name,ts.createSourceFile(name,data.toString(),ts.ScriptTarget.Latest,true,ts.ScriptKind.JS));
  offset=end+length+2;
}
function names(tree, legacy=false, seen=new Set()) {
  if (seen.has(tree.fileName)) return new Set();
  seen.add(tree.fileName);
  const list=new Set();
  function add(name) {
    if(ts.isIdentifier(name)) list.add(name.text);
    else for(const e of name.elements) if(ts.isBindingElement(e)) add(e.name);
  }
  for(const node of tree.statements) {
    if(ts.isExportDeclaration(node)) {
      const clause=node.exportClause;
      if(!clause) {
        const dest=path.posix.join(path.posix.dirname(tree.fileName.replaceAll('\\','/')),node.moduleSpecifier.text);
        const imported=legacy?originals.get(dest):ts.createSourceFile(dest,fs.readFileSync(dest,'utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.JS);
        assert.ok(imported,dest);
        for(const key of names(imported,legacy,seen)) if(key!=='default')list.add(key);
      }
      else if(ts.isNamespaceExport(clause)) list.add(clause.name.text);
      else for(const entry of clause.elements) list.add(entry.name.text);
    } else if(ts.isExportAssignment(node)) list.add('default');
    else if(node.modifiers?.some(m=>m.kind===ts.SyntaxKind.ExportKeyword)) {
      if(node.modifiers.some(m=>m.kind===ts.SyntaxKind.DefaultKeyword))list.add('default');
      else if(ts.isVariableStatement(node))for(const d of node.declarationList.declarations)add(d.name);
      else if(node.name)list.add(node.name.text);
    }
  }
  return list;
}
summary.tagNamedExports=0;
const audit=new Map();
for (const name of all) {
  const file=path.join(root,name);
  const record=records.get(name);
  assert.ok(record && record.score>=95 && !record.source.long && !record.release.long,name);
  if(!manifest.additions.includes(name)) assert.ok(tag.has(name),name);
  const code=fs.readFileSync(file);
  const ast=ts.createSourceFile(file,code.toString(),ts.ScriptTarget.Latest,true,ts.ScriptKind.JS);
  if(ast.parseDiagnostics.length) errors.push([name,'parse']);
  const baseline=originals.has(name)?names(originals.get(name),true):new Set();
  const now=names(ast);
  for(const key of baseline)if(!now.has(key))errors.push([name,'missing export',key]);
  summary.tagNamedExports+=baseline.size;
  const refs=new Set();
  function walk(n) {
    const dynamic=ts.isCallExpression(n)&&n.expression.kind===ts.SyntaxKind.ImportKeyword;
    const target=dynamic?n.arguments[0]:n.moduleSpecifier;
    if(target&&ts.isStringLiteralLike(target)&&target.text.startsWith('.')) {
      const dest=path.resolve(path.dirname(file),target.text.split(/[?#]/)[0]);
      if(!dest.startsWith(root+path.sep)||!fs.existsSync(dest)) errors.push([name,target.text]);
      refs.add(target.text);
      if(dynamic) summary.dynamicLiterals++;
    }
    ts.forEachChild(n,walk);
  }
  walk(ast);
  summary.imports+=refs.size;
  audit.set(name,{name,source:record.file,tag:tag.has(name),exportCount:baseline.size,score:record.score,relative:refs.size,sha256:sha(code),
    reached:new Set(),declared:new Set(),called:new Set()});
}
for (const dir of dirs) {
  const files=fs.readdirSync(dir).filter(f=>/^coverage-.*\.json$/.test(f));
  assert.ok(files.length);
  for (const file of files) for(const script of json(path.join(dir,file)).result) {
    const m=script.url.match(/^file:.*?\/(?:\.runtime-ts|QA-Hakimi-[^/]+\/app)\/([^?#]+)/);
    if(!m) continue;
    const row=audit.get(decodeURIComponent(m[1]));
    if(!row)continue;
    if(script.functions[0]?.ranges[0]?.count>0)row.reached.add(path.basename(dir));
    for(const fn of script.functions.slice(1)){
      const r=fn.ranges[0];
      if(!r)continue;
      const key=r.startOffset+':'+r.endOffset;
      row.declared.add(key);
      if(r.count>0)row.called.add(key);
    }
  }
}
const browser=json('docs/audit68-browser.json');
assert.deepEqual(browser.map(r=>r.width),[390,1440]);
const rows=[...audit.values()];
for (const row of rows) {
  row.browser=browser.every(r=>!r.errors.length && r.loaded.some(file=>row.name==='public/views/'+file));
}
summary.browserScripts=rows.filter(r=>r.browser).length;
summary.neither=rows.filter(r=>!r.browser&&!r.reached.size).length;
const called=rows.filter(r=>r.called.size).length;
const loaded=rows.filter(r=>r.reached.size).length;
Object.assign(summary,{loaded,called,notLoaded:rows.length-loaded,errors});
console.log(JSON.stringify(summary));
assert.deepEqual(errors,[]);
const csv=[['module','source','tag_path','tag_named_exports','score','relative_refs','execution','browser_load','observed_functions','called_functions','coverage_sources','sha256'],
  ...rows.map(r=>[r.name,r.source,r.tag,r.exportCount,r.score,r.relative,r.called.size?'function':r.reached.size?'top-level':'unobserved',r.browser,
    r.declared.size,r.called.size,[...r.reached].join('|'),r.sha256])];
fs.writeFileSync('docs/audit68-modules.csv',csv.map(r=>r.join(',')).join('\n')+'\n');
fs.writeFileSync('docs/audit68-coverage.json',JSON.stringify(summary,null,2)+'\n');
