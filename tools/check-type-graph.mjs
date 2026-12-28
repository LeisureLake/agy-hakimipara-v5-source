import path from 'node:path';
import fs from 'node:fs';
import ts from 'typescript';

const config = ts.readConfigFile('tsconfig.json', ts.sys.readFile);
if (config.error) throw new Error(ts.flattenDiagnosticMessageText(config.error.messageText, '\n'));
const opts = ts.parseJsonConfigFileContent(config.config, ts.sys, '.').options;

const root = process.argv.includes('--core') ? 'src/core' : 'src';
const files = fs
    .readdirSync(root, { recursive: true })
    .filter((f) => /\.[cm]?ts$/.test(f))
    .map((f) => path.resolve(root, f)),
  edges = new Map(files.map((f) => [f, new Set()])),
  unresolved = [];
const counts = { static: 0, importType: 0 };
for (const f of files) {
  const src = fs.readFileSync(f, 'utf8'),
    t = ts.createSourceFile(f, src, ts.ScriptTarget.Latest, true);
  function walk(n) {
    let spec, kind;
    if (ts.isImportTypeNode(n)) {
      spec = n.argument.literal?.text;
      kind = 'importType';
    } else if (ts.isImportDeclaration(n) || ts.isExportDeclaration(n)) {
      spec = n.moduleSpecifier?.text;
      kind = 'static';
    }
    if (spec?.startsWith('.')) {
      const target = ts.resolveModuleName(spec, f, opts, ts.sys).resolvedModule?.resolvedFileName;
      if (!target) unresolved.push([f, spec]);
      else if (edges.has(path.resolve(target))) {
        edges.get(f).add(path.resolve(target));
        counts[kind]++;
      }
    }
    ts.forEachChild(n, walk);
  }
  walk(t);
}
// Tarjan's algorithm includes type-only cycles and self references.
const onStack = new Set(),
  indices = new Map(),
  low = new Map(),
  stack = [],
  groups = [];
function visit(v) {
  indices.set(v, indices.size);
  low.set(v, indices.get(v));
  stack.push(v);
  onStack.add(v);
  for (const w of edges.get(v)) {
    if (!indices.has(w)) {
      visit(w);
      low.set(v, Math.min(low.get(v), low.get(w)));
    } else if (onStack.has(w)) low.set(v, Math.min(low.get(v), indices.get(w)));
  }
  if (indices.get(v) === low.get(v)) {
    let w,
      component = [];
    do {
      w = stack.pop();
      onStack.delete(w);
      component.push(path.relative(root, w));
    } while (w !== v);
    if (component.length > 1 || edges.get(v).has(v)) groups.push(component);
  }
}
for (const f of files) if (!indices.has(f)) visit(f);
console.log(JSON.stringify({ files: files.length, counts, unresolved, groups }, null, 2));
if (groups.length || unresolved.length) process.exitCode = 1;
