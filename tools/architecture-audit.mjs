import ts from "typescript";
import { readFileSync, readdirSync } from "node:fs";
import { posix } from "node:path";

// Compare the two deployed server trees. Never import application code or open user data.
function graph(root, types = false) {
  const files = readdirSync(root, { recursive: true })
    .map((p) => p.replaceAll("\\", "/"))
    .filter((p) => (types ? /\.m?ts$/ : /\.m?js$/).test(p))
    .sort();
  const edges = new Map(files.map((p) => [p, new Set()]));
  const calls = [],
    sizes = [],
    unresolved = [];
  let syncIO = 0,
    dynamic = 0,
    globals = 0,
    assertions = 0;
  for (const path of files) {
    const source = readFileSync(root + "/" + path, "utf8");
    const tree = ts.createSourceFile(
      path,
      source,
      ts.ScriptTarget.Latest,
      true,
    );
    const lines = tree.getLineStarts().length;
    sizes.push({ path, lines });
    function visit(n) {
      if (ts.isImportDeclaration(n) || ts.isExportDeclaration(n)) {
        const spec = n.moduleSpecifier?.text;
        if (spec?.startsWith(".")) {
          let dep = posix.join(
            posix.dirname(path),
            types ? spec.replace(/js$/, "ts") : spec,
          );
          if (types && !edges.has(dep)) dep = dep.replace(/\.ts$/, ".d.ts");
          if (edges.has(dep)) edges.get(path).add(dep);
          else if (!dep.startsWith("../")) unresolved.push([path, dep]);
        }
      }
      if (ts.isAsExpression(n) || ts.isTypeAssertionExpression(n)) assertions++;
      if (
        ts.isPropertyAccessExpression(n) &&
        n.expression.getText(tree) === "globalThis" &&
        n.name.text.startsWith("__qqCat")
      )
        globals++;
      if (ts.isCallExpression(n)) {
        if (n.expression.kind === ts.SyntaxKind.ImportKeyword) dynamic++;
        if (
          /^(?:fs\.)?(?:readFile|writeFile|appendFile|readdir|stat|exists|mkdir|rename|rm|unlink)Sync$/.test(
            n.expression.getText(tree),
          )
        )
          syncIO++;
        const arg = n.arguments[0];
        if (
          /^(?:bridge|bridge\/v5-bridge-[\w-]+)\.[jt]s$/.test(path) &&
          arg &&
          ts.isObjectLiteralExpression(arg)
        )
          calls.push([n.expression.getText(tree), arg.properties.length, path]);
      }
      ts.forEachChild(n, visit);
    }
    visit(tree);
  }
  function reach(p, seen = new Set()) {
    if (!seen.has(p)) {
      seen.add(p);
      for (const q of edges.get(p)) reach(q, seen);
    }
    return seen;
  }
  const groups = [],
    done = new Set();
  for (const p of files) {
    if (done.has(p)) continue;
    const group = [...reach(p)].filter((q) => !done.has(q) && reach(q).has(p));
    group.forEach((q) => done.add(q));
    if (group.length > 1 || edges.get(p).has(p)) groups.push(group.sort());
  }
  const degrees = [...edges]
    .map(([p, set]) => [p, set.size])
    .sort((a, b) => b[1] - a[1]);
  const entry = types ? "bridge.ts" : "bridge.js";
  return {
    root,
    files: files.length,
    edges: degrees.reduce((s, a) => s + a[1], 0),
    entryReach: reach(entry).size,
    topImports: degrees.slice(0, 5),
    cycles: groups,
    unresolved,
    dynamic,
    syncIO,
    globals,
    assertions,
    largeCalls: calls.filter((a) => a[1] >= 30).length,
    topCalls: calls.sort((a, b) => b[1] - a[1]).slice(0, 6),
    over1500: sizes.filter((x) => x.lines > 1500).length,
    largest: sizes.sort((a, b) => b.lines - a.lines).slice(0, 6),
  };
}
const manifest = JSON.parse(readFileSync("dist/standalone.json", "utf8"));
const results = [
  graph("compat/src"),
  graph(".runtime-ts/src"),
  graph("src/core", true),
];
const serverFiles = [...manifest.rewritten, ...manifest.additions].filter(
  (file) => file.startsWith("src/") && /\.m?js$/.test(file),
);
if (
  results[1].files !== serverFiles.length ||
  results.some((r) => r.unresolved.length)
) {
  console.error(
    "Check the build manifest and unresolved local imports before interpreting metrics.",
  );
  process.exitCode = 1;
}
if (results[1].cycles.length) {
  console.error("Standalone runtime import cycles:", results[1].cycles);
  process.exitCode = 1;
}
console.log(JSON.stringify(results, null, 2));
