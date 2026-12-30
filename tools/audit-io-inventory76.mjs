// Identify candidates for manual review. Async context alone does not imply that yielding is safe.
import ts from 'typescript';
import { readFileSync, readdirSync } from 'node:fs';
const calls = [];
const root = 'src/core/';
for (const file of readdirSync(root, { recursive: true }).sort()) {
  if (!/\.m?ts$/.test(file)) continue;
  const ast = ts.createSourceFile(file, readFileSync(root + file, 'utf8'), ts.ScriptTarget.Latest, true);
  function walk(node, fn) {
    if (ts.isFunctionLike(node)) fn = node;
    if (ts.isCallExpression(node)) {
      const callee = node.expression.getText();
      if (/^(?:fs\.)?(?:readFile|writeFile|appendFile|readdir|stat|exists|mkdir|rename|rm|unlink)Sync$/.test(callee)) {
        const group = !fn ? 'module' : fn.modifiers?.some(m => m.kind === ts.SyntaxKind.AsyncKeyword) ? 'async' : 'sync';
        calls.push({file:file.replaceAll('\\','/'), line:ast.getLineAndCharacterOfPosition(node.getStart()).line+1,
          name:fn?.name?.getText() || fn?.parent?.name?.getText() || '', group, callee});
      }
    }
    ts.forEachChild(node, child => walk(child, fn));
  }
  walk(ast);
}
const counts = Object.fromEntries(['module','sync','async'].map(g=>[g,calls.filter(c=>c.group===g).length]));
if (process.argv.includes('--check')) {
  const baseline = JSON.parse(readFileSync(new URL('./io76-async-baseline.json',import.meta.url),'utf8'));
  const excess = [];
  for (const call of calls) {
    if (call.group === 'sync') continue;
    const allowed = baseline[call.file]?.[call.callee] ?? 0;
    if (call.group === 'module' || allowed <= 0) excess.push(call);
    else baseline[call.file][call.callee]--;
  }
  console.log(JSON.stringify({total:calls.length,counts,excess},null,2));
  if (excess.length || calls.length > 1286) process.exitCode = 1;
} else {
  console.log(JSON.stringify({total:calls.length,counts,calls},null,2));
}
