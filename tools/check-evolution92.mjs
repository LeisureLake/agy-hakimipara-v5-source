// Run from a clean checkout or the developer's current tree, without a Git history dependency.
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import ts from 'typescript';
import {checkAssembly} from './assembly92.mjs';
import {checkPlugins} from './plugin-boundary92.mjs';
import {checkReuse} from './reuse92.mjs';

// Consumers of raw migration operations. Business logic may use normalized legacy-storage results.
const consumers = new Map([
  ['v5/migration-files', ['bridge', 'config-snapshots', 'routes/console-ops-hub', 'v5/backup-archive', 'v5/migration-plan']],
  ['v5/migration-plan', ['config-snapshots', 'v5/backup-archive']],
  ['memory/schema-and-migrations', ['v5/memory-sqlite-services']],
  ['bridge/v5-mux-legacy', ['bridge/mux-pending-and-notices']],
  ['bridge/admin-legacy-and-poke', ['bridge/v5-incoming-services', 'bridge/v5-incoming-contracts.d']],
]);

export function checkCompatibility(root) {
  const base = path.join(root, 'src/core');
  const violations = [];
  for (const name of fs.readdirSync(base, {recursive:true})) {
    if (!/\.[cm]?ts$/.test(name)) continue;
    const text = fs.readFileSync(path.join(base, name), 'utf8');
    const file = name.replaceAll('\\','/').replace(/\.[cm]?ts$/, '');
    const source = ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true);
    function report(node, message) {
      const {line} = source.getLineAndCharacterOfPosition(node.getStart(source));
      violations.push('src/core/' + name + ':' + (line+1) + ' ' + message);
    }
    function visit(node) {
      if (ts.isStringLiteralLike(node) && node.text.startsWith('.') && (
        ts.isImportDeclaration(node.parent) || ts.isExportDeclaration(node.parent) ||
        ts.isExternalModuleReference(node.parent) ||
        (ts.isLiteralTypeNode(node.parent) && ts.isImportTypeNode(node.parent.parent)) ||
        (ts.isCallExpression(node.parent) && node.parent.arguments[0] === node &&
          (node.parent.expression.kind === ts.SyntaxKind.ImportKeyword || node.parent.expression.getText(source) === 'require'))
      )) {
        const target = path.posix.join(path.posix.dirname(file), node.text).replace(/\.[cm]?[jt]s$/, '');
        const allowed = consumers.get(target);
        if (allowed && !allowed.includes(file)) report(node, '禁止直接依赖旧版实现 ' + target + '，使用已有适配入口');
      }
      if (file !== 'v5/legacy-storage') {
        const field = ts.isPropertyAccessExpression(node) ? node.name.text :
          ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression) ? node.argumentExpression.text :
          ts.isBindingElement(node) && ts.isObjectBindingPattern(node.parent) ? (node.propertyName ?? node.name).text : '';
        if (field === 'qqUid' || (field === 'qzoneIndexVersion' && file !== 'shared-memory'))
          report(node, '旧字段 ' + field + ' 请由 v5/legacy-storage 归一化');
      }
      ts.forEachChild(node, visit);
    }
    visit(source);
  }
  return violations;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = process.cwd();
  for (const check of [checkAssembly, checkCompatibility, checkPlugins, checkReuse]) {
    const errors = await check(root);
    console.log(check.name, errors.length);
    for (const error of errors) console.error(error);
    if (errors.length) process.exitCode = 1;
  }
}
