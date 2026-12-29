// Observe the most conditional function of each compiled module. Unmatched ranges stay unknown.
import ts from 'typescript';
import {readFileSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';

const [measurement,...dirs]=process.argv.slice(2);
assert.ok(measurement && dirs.length);
const json=file=>JSON.parse(readFileSync(file,'utf8'));
const operators=new Set([ts.SyntaxKind.AmpersandAmpersandToken,ts.SyntaxKind.BarBarToken,ts.SyntaxKind.QuestionQuestionToken]);
function peakOf(name) {
  const code=readFileSync(join('.runtime-ts',name),'utf8');
  const ast=ts.createSourceFile(name,code,ts.ScriptTarget.Latest,true,ts.ScriptKind.JS);
  let peak=0, target;
  function walk(node,scope) {
    if (ts.isFunctionLike(node)) {
      const state={count:1};
      if(node.body) walk(node.body,state);
      if(state.count>peak) {
        peak=state.count;
        target={peak,start:node.getStart(),end:node.end,body:node.body?.getStart()??node.end,
          line:ast.getLineAndCharacterOfPosition(node.getStart()).line+1,reach:'unknown'};
      }
      return;
    }
    if (scope && (ts.isIfStatement(node)||ts.isCaseClause(node)||ts.isCatchClause(node)||
      ts.isConditionalExpression(node)||ts.isIterationStatement(node,false)||
      (ts.isBinaryExpression(node)&&operators.has(node.operatorToken.kind)))) scope.count++;
    ts.forEachChild(node,child=>walk(child,scope));
  }
  walk(ast);
  return target;
}
const audit=new Map(json(measurement).files.map(({output})=>[output,peakOf(output)]));
for(const dir of dirs) {
  const files=readdirSync(dir).filter(file=>/^coverage-.*\.json$/.test(file));
  assert.ok(files.length);
  for(const file of files) for(const script of json(join(dir,file)).result) {
    const path=script.url.match(/^file:.*?\/(?:\.runtime-ts|QA-Hakimi-[^/]+\/app)\/([^?#]+)/);
    const target=path && audit.get(decodeURIComponent(path[1]));
    if(!target || target.reach==='called') continue;
    for(const fn of script.functions.slice(1)) {
      const range=fn.ranges[0];
      if(!range || range.endOffset!==target.end || range.startOffset<target.start || range.startOffset>target.body) continue;
      target.reach=range.count>0?'called':'zero';
      if(range.count>0) break;
    }
  }
}
console.log(JSON.stringify(Object.fromEntries(audit),null,2));
