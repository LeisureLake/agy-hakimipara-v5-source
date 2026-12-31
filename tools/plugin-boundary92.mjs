import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

// The built-in heart plugin already shares these erased data types. Do not
// turn this into a runtime dependency or a blanket exception for the plugin.
function heartContract(file, node, spec) {
  if (file !== 'src/mods/hakimi-heart/heart.mts' || spec !== '../../core/memory/hakimi-heart-engine.js') return false;
  if (!ts.isImportDeclaration(node) || !node.importClause?.isTypeOnly || node.importClause.name) return false;
  const bindings = node.importClause.namedBindings;
  return bindings && ts.isNamedImports(bindings) && bindings.elements.every(e =>
    ['HeartState', 'HeartConfig', 'WakeContext'].includes((e.propertyName ?? e.name).text));
}

function dependency(node) {
  if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return node.moduleSpecifier;
  if (ts.isExternalModuleReference(node)) return node.expression;
  if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) return node.argument.literal;
  if (!ts.isCallExpression(node)) return;
  const fn = node.expression;
  if (fn.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(fn) && fn.text === 'require') ||
      (ts.isPropertyAccessExpression(fn) && fn.expression.getText() === 'require' && fn.name.text === 'resolve')) {
    return node.arguments[0];
  }
}

function outside(file, base, spec) {
  const name = spec.replace(/%2e/gi, '.').replaceAll('\\', '/');
  if (name.startsWith('node:')) return false;
  if (/^(?:\/|#|\w+:|@?\/?(?:src|dist|core|hakimipara-v5|agy-hakimipara)(?:\/|$))/i.test(name)) return true;
  if (!name.startsWith('.')) return false;
  if (!base) return true; // SDK checks are copied as standalone files.
  const target = path.posix.join(path.posix.dirname(file), name);
  return !target.startsWith(base + '/');
}

export function checkPlugins(root) {
  const errors = [];
  function scan(file, base, code, scaffold = false) {
    const source = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true);
    function visit(node) {
      if (scaffold && ts.isVariableDeclaration(node) && ['indexSource', 'EXAMPLE_EXTENSION_SOURCE'].includes(node.name.getText())) {
        const value = node.initializer;
        // Read the source template without executing any generator or plugin.
        if (value && ts.isStringLiteralLike(value)) scan(file + '.mjs', base, value.text);
        else if (value && ts.isTemplateExpression(value)) {
          scan(file + '.mjs', base, value.head.text + value.templateSpans.map(s => 'placeholder' + s.literal.text).join(''));
        } else errors.push(file + ' 插件模板无法静态检查');
      }
      const arg = scaffold ? undefined : dependency(node);
      if (arg) {
        const spec = ts.isStringLiteralLike(arg) ? arg.text : undefined;
        if (!spec || (outside(file, base, spec) && !heartContract(file, node, spec))) {
          const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
          errors.push(file + ':' + line + ' 插件须通过公开 API 或包内静态依赖访问能力');
        }
      }
      ts.forEachChild(node, visit);
    }
    visit(source);
  }
  function walk(dir, base) {
    const local = path.join(root, dir);
    if (!fs.existsSync(local)) return;
    for (const item of fs.readdirSync(local, {withFileTypes: true})) {
      const file = dir + '/' + item.name;
      if (item.isSymbolicLink()) errors.push(file + ' 插件源码不应使用符号链接');
      else if (item.isDirectory() && item.name !== 'node_modules') walk(file, base ?? file);
      else if (item.isFile() && /\.[cm]?[jt]sx?$/i.test(file)) scan(file, base ?? dir, fs.readFileSync(path.join(root,file), 'utf8'));
    }
  }
  for (const rootDir of ['src', 'resources']) {
    for (const folder of ['mods', 'market-catalog/src', 'extensions']) walk(rootDir + '/' + folder);
  }
  walk('plugins');
  const sdk = 'resources/docs/guides/plugin-development/sdk';
  walk(sdk, sdk);
  for (const file of ['src/core/v5/developer-check.ts','src/core/v5/developer-zip.ts','src/core/extension-scaffold-templates.ts']) {
    const local = path.join(root,file);
    if (fs.existsSync(local)) scan(file, undefined, fs.readFileSync(local,'utf8'), file.endsWith('templates.ts'));
  }
  return errors.sort();
}
