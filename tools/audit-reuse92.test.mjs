import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {checkReuse} from './reuse92.mjs';

function check(t,files){
  const root=mkdtempSync(join(tmpdir(),'reuse92-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  for(const [file,text] of Object.entries(files)){
    const parts=file.split('/');
    mkdirSync(join(root,'src',...parts.slice(0,-1)),{recursive:true});
    writeFileSync(join(root,'src',file),text);
  }
  return checkReuse(root);
}

test('reject modules forwarding every argument including aliases and rest',t=>{
  const issues=check(t,{
    'core/foo.ts':"import {send as sendImpl} from './out.js'; export function send(x:string){return sendImpl(x)}",
    'core/bar.mts':"import * as util from './out.js'; export const run=(...xs:string[])=>util.send(...xs);",
  });
  assert.equal(issues.length,2);
  for(const issue of issues)assert.match(issue,/only forwards/);
});

test('permit public re-exports, adaptation and code with its own responsibilities',t=>{
  const prefix="import {send} from './out.js'; ";
  assert.deepEqual(check(t,{
    'index.ts':"export {send} from './out.js';",
    'a.ts':prefix+'export function run(x:string){return send(x.trim())}',
    'b.ts':prefix+'export const run=(x="pending")=>send(x);',
    'c.cts':prefix+'export function run(x:string,y:string){return send(y,x)}',
    'd.ts':prefix+'export const run=(x:string)=>send(x); export function count(){return 0}',
    'tests/a.ts':prefix+'export const run=(x:string)=>send(x);',
  }),[]);
});

function body(key,property='id'){
  return `export function read(${key}:Record<string,string>) {
    if (!${key}.${property}) throw Error('missing required identifier');
    const label = ${key}.name.trim().replace(/ +/g, ' ');
    if (!label) throw Error('empty label');
    const category = ${key}.category.toLowerCase().trim();
    if (!category) throw Error('missing required category');
    return { label, category, identifier:${key}.${property} };
  }`;
}
test('detect substantial duplicates despite parameter renaming and comments',t=>{
  const issues=check(t,{'core/a.ts':body('row'),'core/b.ts':'// other name\n'+body('item')});
  assert.equal(issues.length,1);
  assert.match(issues[0],/duplicates core\/a.ts:1/);
});
test('property names remain significant and exact clones stay with quality78',t=>{
  assert.deepEqual(check(t,{'a.ts':body('row'),'b.ts':body('item','name'),'c.ts':body('row')}),[]);
});
