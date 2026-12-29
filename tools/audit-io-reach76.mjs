// Match TypeScript I/O sites to compiled offsets only when the full callee sequence agrees.
// V8 block reach is evidence of exercised code, not a syscall count or timing measurement.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import ts from 'typescript';

const [inventory, dir] = process.argv.slice(2);
assert.ok(dir && inventory, 'usage: node tools/audit-io-reach76.mjs <inventory.json> <V8 directory>');
const json = file => JSON.parse(readFileSync(file,'utf8').replace(/^\uFEFF/,''));
const { calls } = json(inventory);
const modules = new Map();
for (const site of calls) {
  const name = 'src/'+site.file.replace(/ts$/, 'js');
  if (!modules.has(name)) modules.set(name,[]);
  modules.get(name).push(site);
}
for (const [name, sites] of modules) {
  const data = readFileSync(join('.runtime-ts',name));
  const ast = ts.createSourceFile(name,data.toString(),ts.ScriptTarget.Latest,true,ts.ScriptKind.JS);
  const offsets = [];
  function walk(node) {
    if (ts.isCallExpression(node)) {
      const callee = node.expression.getText();
      if (/^(?:fs\.)?(?:readFile|writeFile|appendFile|readdir|stat|exists|mkdir|rename|rm|unlink)Sync$/.test(callee)) {
        offsets.push({callee,offset:node.getStart()});
      }
    }
    ts.forEachChild(node,walk);
  }
  walk(ast);
  assert.deepEqual(offsets.map(s=>s.callee),sites.map(s=>s.callee),name);
  const sha256 = createHash('sha256').update(data).digest('hex');
  sites.forEach((s,i)=>Object.assign(s, {offset:offsets[i].offset, sha256, reach:'unobserved'}));
}
const files = readdirSync(dir).filter(f=>/^coverage-.*\.json$/.test(f));
assert.ok(files.length);
for (const file of files) for (const script of json(join(dir,file)).result) {
  const match = script.url.match(/^file:.*?\/\.runtime-ts\/([^?#]+)/);
  const sites = match && modules.get(decodeURIComponent(match[1]));
  if (!sites) continue;
  const ranges = script.functions.flatMap(fn=>fn.ranges).sort((a,b)=>
    (a.endOffset-a.startOffset)-(b.endOffset-b.startOffset));
  for (const site of sites) {
    if (site.reach === 'positive') continue;
    const range = ranges.find(r=>r.startOffset<=site.offset && site.offset<r.endOffset);
    if (range) site.reach = range.count>0 ? 'positive' : 'zero';
  }
}
console.log(JSON.stringify(calls,null,2));
