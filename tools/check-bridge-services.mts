// Audit the effective width of bridge object literals after spreads and report
// legacy adapter calls separately. A grouped facade cannot hide an internal fan-in.
import ts from 'typescript';
import path from 'node:path';
const config = ts.readConfigFile('tsconfig.json', ts.sys.readFile);
if (config.error) throw Error(ts.flattenDiagnosticMessageText(config.error.messageText, '\n'));
const options = ts.parseJsonConfigFileContent(config.config, ts.sys, '.');
const program = ts.createProgram(options.fileNames, options.options);
const checker = program.getTypeChecker();
type Site = { file: string; line: number; call: string; fields: number };
const expanded: Site[] = [],
  adapters: Site[] = [],
  consumers: Site[] = [];
for (const source of program.getSourceFiles()) {
  const file = path.relative('.', source.fileName).replaceAll('\\', '/');
  if (!/^src\/core\/bridge(?:\.ts|\/.*\.ts)$/.test(file) || source.isDeclarationFile) continue;
  function location(node: ts.Node, call: string, fields: number) {
    return { file, line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1, call, fields };
  }
  function inspect(node: ts.Node) {
    if (ts.isCallExpression(node) && node.arguments[0]) {
      const arg = node.arguments[0];
      if (ts.isObjectLiteralExpression(arg)) {
        const fields = checker.getTypeAtLocation(arg).getProperties().length;
        if (fields >= 30) expanded.push(location(node, node.expression.getText(source), fields));
      } else if (
        ts.isIdentifier(arg) &&
        ts.isIdentifier(node.expression) &&
        /^(create|launch|start|resolve|assemble)/.test(node.expression.text)
      ) {
        const signature = checker.getResolvedSignature(node);
        const parameter = signature?.getParameters()[0];
        if (parameter) {
          const contract = checker.getTypeOfSymbolAtLocation(parameter, node);
          const fields = (contract.flags & ts.TypeFlags.Object) || contract.isIntersection()
            ? contract.getProperties().length : 0;
          if (fields >= 30) adapters.push(location(node, node.expression.text, fields));
        }
      }
    }
    if (
      ts.isFunctionDeclaration(node) &&
      node.name &&
      node.parameters[0]?.type &&
      ts.isTypeReferenceNode(node.parameters[0].type) &&
      node.parameters[0].type.typeName.getText(source) === 'Pick'
    ) {
      consumers.push(
        location(node, node.name.text, checker.getTypeAtLocation(node.parameters[0]).getProperties().length),
      );
    }
    ts.forEachChild(node, inspect);
  }
  inspect(source);
}
console.log(
  JSON.stringify({ expanded, adapters: adapters.sort((a, b) => b.fields - a.fields), consumers }, null, 2),
);
if (expanded.length) process.exitCode = 1;
