// Derive a work list from verify-maintenance.mts --details without changing its scoring.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import ts from 'typescript';

type Metrics = { loc: number; max: number; long: number; empty: number };
type Row = { file: string; score: number; source: Metrics; release: Metrics };
type Snapshot = {
  summary: {
    files: number;
    filesOver1000?: number; // Older snapshots counted files containing a long function.
    filesWithFunctionOver1000?: number;
    sourceFilesOver1000?: number;
    functionsOver150: number;
    atLeast95: number;
    emptyCatches: number;
  };
  files: Row[];
};
const load = (file: string): Snapshot => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
const baseline = load(process.argv[2]!);
const current = load(process.argv[3]!);
const original = new Map(baseline.files.map((row) => [row.file, row]));
const long: { file: string; name: string; start: number; length: number }[] = [];
const rows = current.files.slice().sort((a, b) => a.score - b.score || b.source.max - a.source.max);
const scores = [
  'file,prior_score,score,source_max,source_long,source_empty,release_loc,release_max,release_long',
];
for (const { file, score, source, release } of rows) {
  scores.push(
    [
      file,
      original.get(file)?.score,
      score,
      source.max,
      source.long,
      source.empty,
      release.loc,
      release.max,
      release.long,
    ].join(','),
  );
  if (!source.long) continue;
  const root = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  const line = (p: number) => root.getLineAndCharacterOfPosition(p).line + 1;
  function visit(n: ts.Node) {
    if (ts.isFunctionLike(n) && 'body' in n && n.body) {
      const start = line(n.getStart(root));
      const length = line(n.end) - start + 1;
      if (length > 150) {
        const parent = n.parent;
        const name =
          n.name?.getText(root) ??
          (ts.isVariableDeclaration(parent) ||
          ts.isPropertyAssignment(parent) ||
          ts.isPropertyDeclaration(parent)
            ? parent.name.getText(root)
            : ts.isCallExpression(parent)
              ? parent.expression.getText(root).slice(0, 80)
              : '(anonymous)');
        long.push({ file, name, start, length });
      }
    }
    ts.forEachChild(n, visit);
  }
  visit(root);
}
if (current.summary.sourceFilesOver1000 !== undefined) {
  assert.equal(rows.filter((row) => row.source.loc > 1000).length, current.summary.sourceFilesOver1000);
}
assert.equal(long.length, current.summary.functionsOver150);
assert.equal(
  new Set(long.filter((x) => x.length > 1000).map((x) => x.file)).size,
  current.summary.filesWithFunctionOver1000 ?? current.summary.filesOver1000,
);
const out = process.argv[4]!;
fs.writeFileSync(out + '-scores.csv', scores.join('\n') + '\n');
fs.writeFileSync(
  out + '-functions.json',
  JSON.stringify(
    long.sort((a, b) => b.length - a.length),
    null,
    2,
  ) + '\n',
);
console.log(current.summary);
