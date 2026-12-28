import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createAliasFolder, compileToolContract } from '../.runtime-ts/src/onebot-mcp/tool-contract.js';
import { createToolRegistry, guardedHandler } from '../.runtime-ts/src/onebot-mcp/tool-registry.js';

const { z } = createRequire(new URL('../.runtime-ts/package.json',import.meta.url))('zod');
const fold = createAliasFolder(value => String(value), value => String(value));
const contract = slim => compileToolContract(
  'fixture', { message:z.string(), count:z.number().int().positive().optional() }, slim,
  { message:['text'] }, fold,
);
const ok = text => ({ content:[{ type:'text', text }] });

for (const slim of [true,false]) {
  test('MCP contract preserves aliases, conflicts and input immutability, slim='+slim, async () => {
    const schema = contract(slim);
    const seen = [];
    const call = guardedHandler(schema, args => { seen.push('checked'); }, async (args, ...tail) => {
      seen.push({args,tail});
      return ok(args.message);
    });
    const raw = Object.freeze({ text:'a b', count:3 });
    const parsed = schema.inputSchema.parse(raw);
    assert.deepEqual(await call(parsed,42),ok('a b'));
    assert.deepEqual(seen,['checked',{args:{message:'a b',count:3},tail:[42]}]);
    assert.deepEqual(parsed,raw);
    assert.deepEqual(schema.decode({text:'same',message:'same'}),{message:'same'});
    for(const bad of [{},{text:'one',message:'two'}]){
      const result = await call(bad);
      assert.equal(result.isError,true);
      assert.match(result.content[0].text,/参数错误/);
    }
    assert.equal(seen.length,2);
    if(slim) {
      for(const raw of [{message:'a',extra:true},{text:3}]) assert.throws(()=>schema.decode(raw));
    } else assert.equal(schema.inputSchema.safeParse({message:'a',extra:true}).success,false);
  });
}

test('denied and malformed calls never invoke the handler',async()=>{
  const failure = {...ok('denied'),isError:true};
  let checked=0;
  const call = guardedHandler(contract(true),()=>{checked++;return failure},async()=>assert.fail());
  assert.equal(await call({message:'test'}),failure);
  assert.equal((await call({count:-1})).isError,true);
  assert.equal(checked,1);
});

test('SDK registration failure cannot replace the published handler', async()=>{
  let invoke;
  const sdk={registerTool(name,options,handler){
    if(invoke) throw Error('duplicate');
    assert.equal(name,'fixture');
    assert.equal(options.description,'demo');
    invoke=handler;
    return { name };
  }};
  const registry=createToolRegistry(sdk);
  const schema=contract(true);
  const announce=message=>registry.publish('fixture','demo',schema,()=>undefined,async()=>ok(message));
  assert.deepEqual(announce('first'),{name:'fixture'});
  assert.throws(()=>announce('second'),/duplicate/);
  assert.equal(registry.registeredTools.size,1);
  assert.deepEqual(await registry.registeredTools.get('fixture')({text:'hello'}),ok('first'));
  assert.deepEqual(await invoke({text:'hello'},{}),ok('first'));
});
