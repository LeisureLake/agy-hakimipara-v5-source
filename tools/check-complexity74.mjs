// Same conditional density as audit73. Run after build:standalone.
import fs from 'node:fs';
import ts from 'typescript';

const manifest = JSON.parse(fs.readFileSync('dist/standalone.json', 'utf8'));
const files = [...manifest.rewritten, ...manifest.auxiliaryScripts, 'desktop/preload.cjs', ...manifest.additions];
const operators = new Set([
  ts.SyntaxKind.AmpersandAmpersandToken,
  ts.SyntaxKind.BarBarToken,
  ts.SyntaxKind.QuestionQuestionToken,
]);
function isDecision(node) {
  return ts.isIfStatement(node) || ts.isCaseClause(node) || ts.isCatchClause(node) ||
    ts.isConditionalExpression(node) || ts.isIterationStatement(node, false) ||
    (ts.isBinaryExpression(node) && operators.has(node.operatorToken.kind));
}

function measure(file) {
  const tree = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest);
  let peak = 0;
  let line = 0;
  function visit(node, scope) {
    if (ts.isFunctionLike(node)) {
      const inner = { count: 1 };
      if (node.body) visit(node.body, inner);
      if (inner.count > peak) {
        peak = inner.count;
        line = tree.getLineAndCharacterOfPosition(node.getStart(tree)).line + 1;
      }
      return;
    }
    if (scope && isDecision(node)) scope.count++;
    ts.forEachChild(node, child => visit(child, scope));
  }
  visit(tree);
  return { file, peak, line };
}

const results = files.map(output => measure(output.endsWith('.cjs') ? 'src/desktop/preload.cts'
  : 'src/' + output.replace(/^src\//, 'core/').replace(/js$/, 'ts')));
const offenders = results.filter(item => item.peak >= 50);
console.log(JSON.stringify(process.argv.includes('--details') ? results : {
  files: results.length,
  peak: Math.max(...results.map(item => item.peak)),
  atLeast30: results.filter(item => item.peak >= 30).length,
  offenders,
}, null, 2));
if (offenders.length) process.exitCode = 1;
