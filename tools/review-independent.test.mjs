import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import ts from 'typescript';
import { orderConsoleViews } from '../.runtime-ts/src/console-template-assembler.js';

const root = '.runtime-ts';
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const html = read('public/console.html');
const scriptTags = [...html.matchAll(/<script src="\/(views\/[^"]+)" defer><\/script>/g)];
const manifest = JSON.parse(fs.readFileSync('dist/standalone.json', 'utf8'));
const modules = ['rewritten', 'commonJs', 'auxiliaryScripts', 'additions'].flatMap((k) => manifest[k]);
function syntax(file) {
  return ts.createSourceFile(file, read(file), ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
}
test('every classic view has one owner for each top-level declaration', () => {
  const owners = new Map();
  function register(node, file) {
    if (ts.isIdentifier(node)) {
      assert.ok(!owners.has(node.text), node.text + ' repeated in ' + owners.get(node.text) + ' and ' + file);
      owners.set(node.text, file);
    } else if (ts.isObjectBindingPattern(node) || ts.isArrayBindingPattern(node)) {
      for (const field of node.elements) if (ts.isBindingElement(field)) register(field.name, file);
    }
  }
  for (const [, view] of scriptTags) {
    const file = 'public/' + view;
    for (const s of syntax(file).statements) {
      if (ts.isVariableStatement(s)) for (const d of s.declarationList.declarations) register(d.name, file);
      if ((ts.isFunctionDeclaration(s) || ts.isClassDeclaration(s)) && s.name) register(s.name, file);
    }
  }
  assert.ok(owners.size > 1000);
});
test('HTTP and embedded startup recover 200 deterministic permutations of the complete view list', () => {
  const tags = scriptTags.map(([s]) => s);
  assert.ok(tags.length > 100);
  const expected = tags.join('\n');
  let state = 0x1337;
  for (let attempt = 0; attempt < 200; attempt++) {
    const shuffled = tags.slice();
    for (let i = shuffled.length - 1; i > 0; i--) {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      const j = state % (i + 1);
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    assert.equal(orderConsoleViews(shuffled.join('\n')), expected);
  }
});
test('standalone module closure and rejection handlers across all deployment roots', () => {
  const files = new Set(modules);
  assert.equal(files.size, modules.length);
  const issues = [];
  for (const file of files) {
    const tree = syntax(file);
    function walk(node) {
      let spec;
      if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) spec = node.moduleSpecifier?.text;
      if (ts.isCallExpression(node)) {
        if (node.expression.kind === ts.SyntaxKind.ImportKeyword) spec = node.arguments[0]?.text;
        const handler = node.arguments[0];
        if (
          ts.isPropertyAccessExpression(node.expression) &&
          node.expression.name.text === 'catch' &&
          handler &&
          (ts.isArrowFunction(handler) || ts.isFunctionExpression(handler)) &&
          ts.isBlock(handler.body) &&
          !handler.body.statements.length
        )
          issues.push([file, 'empty rejection handler']);
      }
      if (spec?.startsWith('.')) {
        const target = path.posix.join(path.posix.dirname(file), spec);
        if (!fs.existsSync(path.join(root, target))) issues.push([file, target]);
      }
      ts.forEachChild(node, walk);
    }
    walk(tree);
  }
  assert.deepEqual(issues, []);
});
