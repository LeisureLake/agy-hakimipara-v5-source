// Run after npm run build:standalone. Read-only, with no dependency on a 4.x checkout.
import { meetsMaintenanceTargets } from './maintenance-targets.mts';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const read = (file: string) => readFileSync(file, 'utf8').replaceAll('\r\n', '\n');
const manifest: { rewritten: string[]; auxiliaryScripts: string[]; additions: string[] } =
  JSON.parse(read('dist/standalone.json'));
const paths = [...manifest.rewritten, ...manifest.auxiliaryScripts, 'desktop/preload.cjs', ...manifest.additions];
if (paths.length !== new Set(paths).size) throw new Error('Duplicate standalone entries');

function measure(file: string, typed: boolean) {
  const source = read(file);
  const root = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, false,
    typed ? ts.ScriptKind.TS : ts.ScriptKind.JS);
  const line = (offset: number) => root.getLineAndCharacterOfPosition(offset).line + 1;
  const result = { loc: source.split('\n').length, start: 0, max: 0, long: 0, empty: 0 };
  function visit(node: ts.Node) {
    if (ts.isCatchClause(node) && node.block.statements.length === 0) result.empty++;
    if (ts.isFunctionLike(node) && 'body' in node && node.body) {
      const start = line(node.getStart(root));
      const span = line(node.end) - start + 1;
      if (span > 150) result.long++;
      if (span > result.max) {
        result.max = span;
        result.start = start;
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(root);
  return result;
}

// Maintain the existing score on released JS. Keep TS source metrics separate.
function grade(x: ReturnType<typeof measure>) {
  return Math.round(100
    - Math.min(20, Math.max(0, x.loc - 400) / 110)
    - Math.min(26, Math.max(0, x.max - 100) / 38)
    - Math.min(18, x.empty * 1.5)
    - Math.min(12, x.long * 2));
}

const files = paths.sort().map((output) => {
  const file = output.endsWith('.cjs') ? 'src/desktop/preload.cts'
    : 'src/' + output.replace(/^src\//, 'core/').replace(/js$/, 'ts');
  const source = measure(file, true);
  const release = measure('.runtime-ts/' + output, false);
  return { file, output, source, release, score: grade(release) };
});
const summary = {
  files: files.length,
  emptyCatches: files.reduce((n, x) => n + x.source.empty, 0),
  functionsOver150: files.reduce((n, x) => n + x.source.long, 0),
  sourceFilesOver1000: files.filter((x) => x.source.loc > 1000).length,
  filesWithFunctionOver1000: files.filter((x) => x.source.max > 1000).length,
  atLeast95: files.filter((x) => x.score >= 95).length,
};
console.log(JSON.stringify(process.argv.includes('--details') ? { summary, files } : summary, null, 2));
if (process.argv.includes('--strict') && !meetsMaintenanceTargets(summary)) process.exitCode = 1;
