import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import { Worker } from 'node:worker_threads';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import ts from 'typescript';
import { inventory, compare, snapshot } from './check-blocking94.mjs';

// A virtual TypeScript project, no product edits and no fixture code executed.
function scan(entry,reader="export function read(){return stat('file')}") {
  const files={
    'fs.d.ts':"declare module 'node:fs' { export function statSync(path:string):unknown; }",
    'worker_threads.d.ts':"declare module 'node:worker_threads' { export const isMainThread:boolean; }",
    'zlib.d.ts':"declare module 'node:zlib' { export function gzipSync(data:string):unknown; }",
    'child_process.d.ts':"declare module 'node:child_process' { export function execSync(cmd:string):unknown; }",
    'sqlite.d.ts':"declare module 'node:sqlite' { export class DatabaseSync { constructor(db:string); exec(sql:string):void; } }",
    'legacy.ts':"import {statSync as stat} from 'node:fs';"+reader,
    'index.ts':"export {read as compat} from './legacy';",
    'api.ts':`
      import {compat as lookup} from './index';
      import {statSync} from 'node:fs';
      import {isMainThread as main} from 'node:worker_threads';
      import {execSync} from 'node:child_process';
      import {gzipSync} from 'node:zlib';
      import {DatabaseSync} from 'node:sqlite';
      declare const Atomics:any, handlers:any;
      declare function schedule(cb:()=>unknown):void;
      function run(cb:()=>unknown){return cb();}
      function wrapper(){return lookup()}
      ${entry}
    `,
  };
  const opts={noLib:true,types:[],module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2023};
  const host=ts.createCompilerHost(opts);
  const virtual=new Map(Object.entries(files).map(([name,text])=>[path.resolve('src/core',name),text]));
  host.fileExists=name=>virtual.has(path.resolve(name));
  host.readFile=name=>virtual.get(path.resolve(name));
  host.getSourceFile=name=>host.fileExists(name)?ts.createSourceFile(name,host.readFile(name),opts.target,true):undefined;
  const program=ts.createProgram([...virtual.keys()],opts,host);
  assert.deepEqual(program.getSyntacticDiagnostics(),[]);
  return inventory(program);
}
const initial=scan('');
const approved=snapshot(initial);
const delta=entry=>compare(scan(entry),approved);

test('direct files, compression, wait, child and database calls each block',()=>{
  for(const [expression,method] of [
    ["statSync('x')",'fs.statSync'],["schedule(statSync)",'fs.statSync'],["gzipSync('x')",'zlib.gzipSync'],['Atomics.wait()','Atomics.wait'],
    ["execSync('cmd')",'child_process.execSync'],["new DatabaseSync('x').exec('BEGIN')",'sqlite.exec'],
  ])assert.ok(delta('function api(){'+expression+'}').added.some(c=>c.key.includes(method)),method);
});

test('alias, barrel, wrapper, old fallback, injected and scheduled callbacks add paths',()=>{
  for(const expression of [
    'lookup()', 'const alias=lookup;alias()', 'wrapper()', 'try{}catch{wrapper()}',
    'run(lookup)', 'schedule(lookup)', 'schedule(()=>wrapper())',
  ])assert.ok(delta('function api(){'+expression+'}').added.some(c=>c.key.includes('api.ts#api')),expression);
});

test('shifting lines or introducing async-only work leaves the reviewed shape intact',()=>{
  const changed=scan('\nasync function api(){await 1}',"\n// harmless\nexport function read(){ return stat(  'file' ) }");
  assert.equal(snapshot(changed),approved);
  assert.match(approved,/legacy.ts#read\tfs.statSync/);
  assert.deepEqual(compare(changed,approved),{added:[],removed:[]});
  assert.ok(compare(scan('',"export function read(){return stat('other')}"),approved).added.length);
  assert.ok(compare(scan('',"export function read(){return 1}"),approved).removed.length);
  assert.throws(()=>compare(initial,'1\t*'));
});

test('duplicate calls count, shadowed names do not grant worker isolation',()=>{
  const one=scan('function api(){wrapper()}');
  const two=scan('function api(){wrapper();wrapper()}');
  assert.equal(compare(two,snapshot(one)).added[0].delta,1);
  const guarded=scan("if(!main){statSync('file');wrapper()}");
  assert.equal(guarded.isolated.size,2);
  assert.equal(snapshot(guarded),approved);
  assert.ok(delta("function api(main:boolean){if(!main){statSync('x')}}").added.length);
  assert.ok(delta("if(!main){schedule(()=>statSync('x'))}").added.length);
});

test('unresolved dispatch is listed and a real Worker executes the selected filesystem operation',async t=>{
  const result=scan('function api(key:string){return handlers[key]()}');
  assert.ok([...result.pending.keys()].some(id=>id.endsWith('api.ts#api')));
  const root=await fs.promises.mkdtemp(path.join(tmpdir(),'gate94-'));
  t.after(()=>fs.promises.rm(root,{recursive:true,force:true}));
  const file=path.join(root,'sample.txt');
  await fs.promises.writeFile(file,'fixture');
  const code=`
    import {isMainThread,parentPort,workerData,threadId} from 'node:worker_threads';
    import {statSync} from 'node:fs';
    const handlers={read:()=>statSync(workerData.file).size};
    function api(key){return handlers[key]();}
    parentPort.postMessage({size:api(workerData.key),isMainThread,threadId});
  `;
  const worker=new Worker(new URL('data:text/javascript,'+encodeURIComponent(code)),{
    workerData:{key:'read',file},execArgv:[],
  });
  t.after(()=>worker.terminate());
  const [message]=await once(worker,'message');
  assert.equal(message.isMainThread,false);
  assert.ok(message.threadId>0);
  assert.equal(message.size,7);
});

test('private CI and source rehearsal both require the same read-only check',()=>{
  const workflow=fs.readFileSync('.github/workflows/source-ci.yml','utf8');
  assert.match(workflow,/^\s*- run: node tools\/check-blocking94\.mjs\s*$/m);
  const gates=fs.readFileSync('tools/release-gates.mjs','utf8');
  assert.match(gates,/\['node','tools\/check-blocking94\.mjs'\]/);
});
