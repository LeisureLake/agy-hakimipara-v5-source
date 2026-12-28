import ts from 'typescript';
import { readFileSync } from 'node:fs';
// Inspect JS without running module initializers or loading services.
function exportedNames(file: string) {
  const tree = ts.createSourceFile(
    file,
    readFileSync(file, 'utf8'),
    ts.ScriptTarget.Latest,
    false,
    ts.ScriptKind.JS,
  );
  const names = new Set<string>();
  function add(name: ts.BindingName) {
    if (ts.isIdentifier(name)) names.add(name.text);
    else for (const item of name.elements) if (ts.isBindingElement(item)) add(item.name);
  }
  for (const node of tree.statements) {
    if (ts.isExportAssignment(node)) {
      names.add('default');
      continue;
    }
    if (ts.isExportDeclaration(node)) {
      const clause = node.exportClause;
      if (!clause) names.add('*:' + node.moduleSpecifier?.getText(tree));
      else if (ts.isNamespaceExport(clause)) names.add(clause.name.text);
      else for (const e of clause.elements) names.add(e.name.text);
      continue;
    }
    if (!ts.canHaveModifiers(node)) continue;
    const mods = ts.getModifiers(node);
    if (!mods?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)) continue;
    if (mods.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword)) names.add('default');
    else if (ts.isVariableStatement(node)) for (const d of node.declarationList.declarations) add(d.name);
    else if ((ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node)) && node.name) add(node.name);
  }
  return names;
}
export function checkExports(oldPath: string, nextPath: string) {
  const previous = exportedNames(oldPath),
    next = exportedNames(nextPath);
  const missing = [...previous].filter((name) => !next.has(name));
  if (missing.length) throw Error(nextPath + ' 缺少原有导出 ' + missing.join(', '));
  return previous.size;
}
