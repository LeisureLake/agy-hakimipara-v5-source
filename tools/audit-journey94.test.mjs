import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import ts from 'typescript';
import {readFileSync} from 'node:fs';

// The console uses classic scripts. Extract selected declarations without booting the live shell.
function fixture(source,names,context={}) {
  const code=readFileSync(new URL('../src/'+source+'.ts',import.meta.url),'utf8');
  const ast=ts.createSourceFile('fixture.ts',code,ts.ScriptTarget.Latest,true);
  const body=ast.statements.filter(node=>{
    if(ts.isFunctionDeclaration(node))return names.includes(node.name?.text);
    return ts.isVariableStatement(node)&&names.includes(node.declarationList.declarations[0].name.getText());
  }).map(node=>node.getText()).join('\n');
  const js=ts.transpileModule(body,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
  return vm.runInNewContext(js+'\n({'+names.join(',')+'})',context);
}
const doctor='public/views/v5-console-doctor';
const setup='public/views/v5-channel-setup';

test('doctor preview excludes untrusted titles, diagnostic details, advice and filesystem paths',()=>{
  const {doctorSafePreview}=fixture(doctor,['doctorNames','doctorState','doctorSafePreview']);
  const hostile={title:'SECRET',advice:'SECRET',detail:'SECRET',summary:'SECRET'};
  const text=doctorSafePreview({checks:[
    {...hostile,id:'onebot_napcat',status:'fail'},
    {...hostile,id:'constructor',status:'SECRET'},
    {...hostile,id:'SECRET',status:'warn'},
  ]},[]);
  assert.doesNotMatch(text,/SECRET|Object/);
  assert.match(text,/QQ 连接 · 故障/);
  assert.match(text,/未检测/);
});

test('storage check distinguishes low disk, healthy and unreadable without sharing paths',async()=>{
  let free=0;
  const {doctorStorageStatus}=fixture('core/bridge/console-shell',['doctorStorageStatus'],{
    statfs: async()=>{if(free===null)throw Error('SECRET');return {bavail:free,bsize:1024*1024};},
    fallbackChannel:{publish(){}},
  });
  for(const [size,status] of [[0,'low'],[149,'low'],[150,'ok'],[null,'unknown']]){
    free=size;
    assert.equal(await doctorStorageStatus('synthetic'),status);
  }
});

test('manual check is read-only, reports unavailable metadata, plugin failure and unconfigured plugins',async()=>{
  const calls=[];
  let extensions=[];
  const {doctorSupplement}=fixture(doctor,['doctorSupplement'],{
    api:async(...args)=>{
      calls.push(args);
      if(args[0]==='/api/extensions')return {ok:true,extensions};
      throw Error('offline');
    },
  });
  let results=await doctorSupplement({},false);
  assert.equal(calls.length,0);
  assert.equal(results[2].result,'未检测');
  results=await doctorSupplement({storageStatus:'low'},true);
  assert.deepEqual(calls,[['/api/system/version'],['/api/extensions']]);
  assert.equal(results[1].result,'故障');
  assert.equal(results[2].result,'未启用');
  assert.equal(results[3].result,'未检测');
  extensions=[{enabled:false,loadFailed:true}];
  assert.equal((await doctorSupplement({},true))[2].result,'故障');
});

test('first chat retry neither grants permissions nor sends messages, including failed checks',async()=>{
  let offline=false;
  const calls=[];
  const {recheckFirstChat,firstChatSteps}=fixture(setup,['firstChatSteps','recheckFirstChat'],{
    api:async(...args)=>{
      calls.push(args);
      if(offline)throw Error('SECRET');
      return {ok:true,ownerQQ:'synthetic',health:{connected:false}};
    },
    renderObAgyChecklistItem(){},document:{getElementById:()=>null},
  });
  assert.equal(firstChatSteps.length,5);
  const note={};
  await recheckFirstChat(note);
  assert.match(note.textContent,/需本人核对/);
  assert.match(note.textContent,/QQ 未连接/);
  offline=true;
  await recheckFirstChat(note);
  assert.match(note.textContent,/读取失败/);
  assert.doesNotMatch(note.textContent,/synthetic|SECRET/);
  assert.deepEqual(calls,[['/api/onebot/config'],['/api/whitelist'],['/api/onebot/config'],['/api/whitelist']]);
});
