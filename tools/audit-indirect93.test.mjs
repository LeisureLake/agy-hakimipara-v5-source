import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import ts from 'typescript';
import {graph} from './indirect93.mjs';

// Virtual source files. No fixture code is executed, and no folder is created in the source tree.
function fixture() {
  const files={
    'fs.d.ts':"declare module 'node:fs' { export function statSync(file:string): unknown; }",
    'child_process.d.ts':"declare module 'node:child_process' { export function execFileSync(file:string): unknown; }",
    'zlib.d.ts':"declare module 'node:zlib' { export function gzipSync(text:string): unknown; }",
    'sqlite.d.ts':"declare module 'node:sqlite' { export class DatabaseSync { constructor(file:string); prepare(sql:string):StatementSync; } class StatementSync { all():unknown; } }",
    'reader.ts':"import {statSync as inspect} from 'node:fs'; export function load(){ return inspect('file'); }",
    'facade.ts':"export {load as read} from './reader';",
    'app.ts':`
      import {read as lookup} from './facade';
      import * as io from 'node:fs';
      import {DatabaseSync} from 'node:sqlite';
      function query(){const db = new DatabaseSync(':memory:'); if(db) db.prepare('SELECT 1').all();}
      const named=io.statSync;
      function aliased(){named('file');}
      import * as zip from 'node:zlib';
      import {execFileSync} from 'node:child_process';
      declare const Promise:any, handlers:any, Atomics:any;
      function consume(cb:()=>unknown){return cb();}
      function service({fetch}: {fetch:()=>unknown}){return fetch();}
      function start() {
        consume(lookup);
        service({fetch:lookup});
        return new Promise(() => lookup());
      }
      function cleanup(){for(let j=0;j<2;j++) execFileSync('child');}
      function pack(){zip.gzipSync('payload');}
      function wait(){Atomics.wait();}
      function unknown(key:string){handlers[key]();}
      function another(){function statSync(){} statSync();}
    `,
  };
  const opts={noLib:true,types:[],module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2023};
  const host=ts.createCompilerHost(opts);
  const virtual=new Map(Object.entries(files).map(([name,text])=>[path.resolve('src/core',name),text]));
  host.fileExists=name=>virtual.has(path.resolve(name));
  host.readFile=name=>virtual.get(path.resolve(name));
  host.getSourceFile=name=>host.fileExists(name)?ts.createSourceFile(name,host.readFile(name),opts.target,true):undefined;
  return ts.createProgram([...virtual.keys()],opts,host);
}

test('indirect I/O follows real aliases, imports, re-exports, injection and Promise callbacks',()=>{
  const {sites,nodes}=graph(fixture(),new Map());
  const methods=new Map([...sites.values()].map(v=>[v.method,v]));
  assert.equal(sites.size,8);
  assert.match(methods.get('sqlite.all').guard,/if@/);
  assert.ok(methods.has('sqlite.prepare'));
  assert.equal([...sites.values()].filter(v=>v.method==='fs.statSync').length,2);
  assert.equal(methods.get('child_process.execFileSync').loop,true);
  assert.equal(methods.get('zlib.gzipSync').loop,false);
  assert.ok(methods.has('Atomics.wait'));
  const load=[...sites.values()].find(v=>v.owner.name?.text==='load').owner;
  const edges=nodes.get(load).from;
  assert.ok([...edges].some(([from,kind])=>from.name?.text==='consume'&&kind==='injection'));
  assert.ok([...edges].some(([from,kind])=>from.name?.text==='service'&&kind==='injection'));
  const callback=[...edges.keys()].find(n=>ts.isArrowFunction(n));
  assert.ok([...nodes.get(callback).from].some(([from,kind])=>from.name?.text==='start'&&kind==='callback'));
  const dynamic=[...nodes.keys()].find(n=>n.name?.text==='unknown');
  assert.equal(nodes.get(dynamic).unresolved.length,1);
});
