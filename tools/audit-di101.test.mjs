import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import ts from 'typescript';
import {inventory,compare,snapshot} from './check-blocking94.mjs';

function analyze(body) {
 const text={
  'fs.d.ts':"declare module 'node:fs' { export function writeFileSync(f:string,d:string):void; }",
  'worker_threads.d.ts':"declare module 'node:worker_threads' { export const isMainThread:boolean; }",
  'write.ts':"import {writeFileSync} from 'node:fs';export function legacy(){writeFileSync('f','v')} legacy.async=async()=>1;",
  'index.ts':"export {legacy as store} from './write';",
  'route.ts':`import {store as sync} from './index'; import {isMainThread} from 'node:worker_threads';
    function register(options:any){const {save:commit}=options;return ()=> (commit.async??commit)()}
    function legacyCall(){ sync() }
    function forward(o:any){return register(o)}
    ${body}`
 };
 const opts={noLib:true,types:[],target:ts.ScriptTarget.ES2023,module:ts.ModuleKind.CommonJS};
 const host=ts.createCompilerHost(opts);
 const files=new Map(Object.entries(text).map(([n,s])=>[path.resolve('src/core',n),s]));
 host.fileExists=f=>files.has(path.resolve(f));
 host.readFile=f=>files.get(path.resolve(f));
 host.getSourceFile=f=>host.fileExists(f)?ts.createSourceFile(f,host.readFile(f),opts.target,true):undefined;
 const p=ts.createProgram([...files.keys()],opts,host);
 assert.deepEqual(p.getSyntacticDiagnostics(),[]);
 return inventory(p);
}
const reviewed=snapshot(analyze(''));
const changes=src=>compare(analyze(src),reviewed).added;
test('DI gate detects object aliases, forwarding, defaults and loss of the async companion',()=>{
 for(const body of [
  'function online(){register({save:sync})}',
  'function online(){const store=sync;const ports={save:store};forward(ports)}',
  'function online(){const save=sync;forward({save})}',
  'function online({save=sync}:any){register({save})}',
  'function online(){register({save:()=>legacyCall()})}',
  'function online(){const deps={save:sync};const {save:w}=deps;return w()}',
 ])assert.ok(changes(body).some(d=>d.key.includes('route.ts#online')),body);
});
test('DI gate retains approved compatibility, async and worker-only use',()=>{
 for(const body of ['','function online(){register({save:sync.async})}', 'if(!isMainThread){register({save:sync})}'])
  assert.deepEqual(changes(body),[],body);
});
