import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {checkAssembly} from './assembly92.mjs';

function probe(t){
  const root=mkdtempSync(join(tmpdir(),'assembly92-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  mkdirSync(join(root,'src/core'),{recursive:true});
  return text=>{
    writeFileSync(join(root,'src/core/bridge.ts'),text);
    return checkAssembly(root);
  };
}

test('bridge wiring, type predicates and comments do not add runtime policy',t=>{
  const check=probe(t);
  assert.deepEqual(check(`
    type Channel<T> = T extends string ? T : never;
    // if (legacy) migrate()
    wireChannels({onMessage: event=>session.handle(event), close:()=>log.flush()});
    if ( /* closing */ storesReady ) saveState();
  `),[]);
  assert.throws(()=>check('if ('),/Invalid TypeScript/);
});

test('bridge rejects policy inside callbacks, loops and legacy fallbacks',t=>{
  const check=probe(t);
  for(const snippet of [
    "route(x=>{if (x.kind === 'group') send(x)})",
    "load(conf.legacy ? migrate(conf) : conf)",
    'data.userId ?? data.oldUserId',
    'ready && postMessage()',
    'for (const msg of queue) send(msg)',
    'switch (version) { case 4: migrate() }',
    'users.filter(isOwner)',
    '/^qq:/.test(id)'
  ])assert.match(check(snippet).join('\n'),/src\/core\/bridge\.ts:1 new assembly decision/,snippet);
});

test('existing predicates cannot fund a replacement rule or extra copy',t=>{
  const check=probe(t),existing='if (storesReady) saveState();\n';
  assert.deepEqual(check(existing.repeat(2)),[]);
  assert.equal(check(existing.repeat(3)).length,1);
  assert.equal(check(existing+'if (newPolicy) send();').length,1);
});
