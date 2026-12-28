import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createContext, runInContext } from 'node:vm';
import { readFileSync } from 'node:fs';

function memoryPage() {
  const context = createContext({ URLSearchParams, URL, esc: String });
  const run = (code: string) => runInContext(code, context, { timeout: 2000 });
  run(`
 const window=globalThis;
 const pane={dataset:{}};
 const document={getElementById:id=>id==='memDetailPane'?pane:null,addEventListener(){},querySelectorAll:()=>[]};
 window.addEventListener=()=>{};
 const setInterval=()=>1;
 const requests=[];
 const api=(url,method,body)=>new Promise((resolve,reject)=>requests.push({url,method,body,resolve,reject}));
 const a={groupId:'private',userId:'123',nickname:'A'};
 const b={groupId:'wechat:private',userId:'123',nickname:'B'};
 `);
  for (const name of [
    'memory-formatters',
    'memory-avatars',
    'memory',
    'v5-memory-groups',
    'memory-audit-wiki',
  ]) {
    run(readFileSync('dist/public/views/' + name + '.js', 'utf8'));
  }
  run(`
 const rendered=[];
 getFilteredMemProfiles=()=>[a,b];
 mountMemberView=(_,view)=>rendered.push(profileKey(view.prof));
 bindMemberManagement=bindMemberTab=()=>{};
 `);
  return run;
}
test('memory detail loads once on automatic selection and ignores reversed cross-platform replies', async () => {
  const run = memoryPage();
  run('selectMemoryProfile(profileKey(a));renderMemDetailPane();renderMemDetailPane()');
  assert.equal(run('requests.length'), 1);
  run('selectMemoryProfile(profileKey(b));renderMemDetailPane()');
  assert.equal(run('requests.length'), 2);
  await run('requests[1].resolve({ok:true,profile:b})');
  await run('requests[0].resolve({ok:true,profile:a})');
  assert.equal(run('memUiState.memberDetail.profile===b'), true);
  assert.equal(run('rendered.at(-1)'), 'wechat:private:123');
  run('renderMemDetailPane();void fetchSelectedMemberDetail(a)');
  assert.equal(run('requests.length'), 2);
});
test('clearing selection invalidates outstanding detail and a failed request can retry', async () => {
  const run = memoryPage();
  run('selectMemoryProfile(profileKey(a));renderMemDetailPane();selectMemoryProfile("")');
  await run('requests[0].resolve({ok:true,profile:a})');
  assert.equal(run('memUiState.memberDetail'), null);
  assert.equal(run('rendered.length'), 1);
  run('selectMemoryProfile(profileKey(a));renderMemDetailPane()');
  await run('requests[1].reject(Error("offline"))');
  run('renderMemDetailPane()');
  assert.equal(run('requests.length'), 3);
});
test('memory tabs preserve 4.9.10 detail markup for QQ and WeChat', () => {
  function capture(root: string) {
    const context = createContext({ URLSearchParams, URL, esc: String });
    const run = (code: string) => runInContext(code, context, { timeout: 2000 });
    run(`
 const window=globalThis;
 const done={};
 const pane={dataset:{},set innerHTML(html){this.html=html;throw done}};
 const document={getElementById:id=>id==='memDetailPane'?pane:null,addEventListener(){},querySelectorAll:()=>[]};
 window.addEventListener=()=>{};
 const setInterval=()=>1;
 Date.now=()=>100000;
 `);
    for (const name of ['memory-formatters', 'memory-avatars', 'memory', 'memory-audit-wiki']) {
      run(readFileSync(root + '/public/views/' + name + '.js', 'utf8'));
    }
    return run(`
 getFilteredMemProfiles=()=>[];
 const html=[];
 for(const groupId of ['private','wechat:private']){
 const p={groupId,userId:'123',nickname:'Demo',tags:['tag'],affinity:13};
 memUiState.selectedKey=profileKey(p);
 memUiState.memberDetail={profile:p,publicFacts:[],dmFacts:[],relations:[]};
 for(const tab of ['profile','archive','traces','preview']){
 memUiState.innerTab=tab;
 try{renderMemDetailPane(p,false)}catch(e){if(e!==done)throw e;html.push(pane.html)}
 }}
 JSON.stringify(html);
 `);
  }
  const expected = capture('compat');
  assert.equal(JSON.parse(expected).length, 8);
  assert.equal(capture('dist'), expected);
});
test('late initial detail preserves user edits while untouched fields receive server values', async () => {
  const run = memoryPage();
  run(`
 selectMemoryProfile(profileKey(a));
 renderMemDetailPane();
 const nickname={value:'typed',defaultValue:'old'};
 const summary={value:'old',defaultValue:'old'};
 document.getElementById=id=>({memDetailPane:pane,memEditNickname:nickname,memEditSummary:summary})[id];
 mountMemberView=()=>{nickname.value='server';summary.value='server'};
 `);
  await run('requests[0].resolve({ok:true,profile:a})');
  assert.equal(run('nickname.value'), 'typed');
  assert.equal(run('summary.value'), 'server');
});

function episodePage() {
  const run = memoryPage();
  run(`
 const messages=[];
 const showConsoleToast=message=>messages.push(message);
 const actions=[];
 const detail={replaceChildren(...items){this.items=items}};
 document.createElement=()=>({focus(){},querySelector:()=>({append:button=>actions.push(button)}),lastElementChild:detail});
 let reloads=0;
 createEpisodeCard({id:8,note:'original',start:'t',end:'t'},'group:12',episodeReq,async()=>{reloads++});
 const [source,edit,pin,hide]=actions;
 `);
  return run;
}
test('episode edits prevent duplicate writes, retain failed input and retry once', async () => {
  const run = episodePage();
  await run('edit.onclick()');
  const first = run("const [input,save,cancel]=detail.items; input.value='new note';save.onclick()");
  await run('save.onclick();source.onclick();hide.onclick()');
  assert.equal(run('requests.length'), 1);
  assert.equal(run('requests[0].body.note'), 'new note');
  assert.equal(run('save.disabled && input.disabled && cancel.disabled'), true);
  run("requests[0].resolve({ok:false,error:'failed'})");
  await first;
  assert.equal(run('messages[0]'), 'failed');
  assert.equal(run('detail.items[0].value'), 'new note');
  assert.equal(run('save.disabled'), false);
  const second = run('save.onclick()');
  run('requests[1].resolve({ok:true})');
  await second;
  assert.equal(run('reloads'), 1);
});
test('cancelled or outdated episode editors cannot submit changes', async () => {
  const run = episodePage();
  await run('edit.onclick()');
  await run('const [,save,cancel]=detail.items;cancel.onclick();save.onclick()');
  assert.equal(run('actions.every(b=>!b.disabled)'), true);
  await run('edit.onclick();episodeReq++;detail.items[1].onclick()');
  assert.equal(run('requests.length'), 0);
});
test('affection settings keep unsaved edits across filters until explicit reload', () => {
  const run = memoryPage();
  run(`
 const setting={value:''};
 document.getElementById=id=>id==='affCfgHighThreshold'?setting:null;
 const report={config:{highDamperThreshold:55}};
 fillAffectionSettings(report,false);
 `);
  assert.equal(run('setting.value'), '55');
  run("setting.value='63';fillAffectionSettings(report,false)");
  assert.equal(run('setting.value'), '63');
  run('fillAffectionSettings(report,true)');
  assert.equal(run('setting.value'), '55');
});
test('fact edits block duplicate submissions and release the button on network errors', async () => {
  const run = memoryPage();
  run(`
 const messages=[];
 const showConsoleToast=text=>messages.push(text);
 const save={dataset:{factSave:'42'},addEventListener(event,callback){this.click=callback}};
 const changes=[];
 bindFactRowActions({
 querySelectorAll:selector=>selector==='[data-fact-save]'?[save]:[],
 querySelector:()=>({value:'demo'})
 },change=>changes.push(change));
 `);
  const first = run('save.click()');
  await run('save.click()');
  assert.equal(run('requests.length'), 1);
  run('requests[0].reject(Error("offline"))');
  await first;
  assert.equal(run('save.disabled'), false);
  assert.equal(run('changes.length'), 0);
  const second = run('save.click()');
  run('requests[1].resolve({ok:true})');
  await second;
  assert.equal(run('changes[0].id'), 42);
});
test('episode refresh failure retries the original page without repeating the write', async () => {
  const run = memoryPage();
  const load = run(`
 const nodes={};
 document.getElementById=id=>nodes[id]??={append(node){this.child=node;}};
 document.createElement=()=>({});
 loadEpisodes('group:12',20,'demo',{keepPosition:true})
 `);
  run('requests[0].reject(Error("offline"))');
  await load;
  run('nodes.episodeStats.child.onclick()');
  assert.equal(run('requests.length'), 2);
  assert.equal(run('requests[1].url'), '/api/memory-v2/episodes?scope=group%3A12&offset=20&q=demo');
  assert.equal(run('requests[1].method'), undefined);
});
test('group choices preserve platform IDs and exclude private and malformed entries', () => {
  const run = memoryPage();
  const result = run(
    `memoryGroupChoices({groups:['wechat:17','qq:group:18','wechat:private','bad-23'],profiles:[{groupId:'wechat:private'},{groupId:'qq:group:18',mergedGroupIds:['wechat:19']}],facts:[{scope:'wechat:group:20'},{scope:'private:11'},{scope:'group:8',visibility:'dm'}]}).scopes.join(',')`,
  );
  assert.equal(result, 'global,wechat:group:17,group:18,wechat:group:19,wechat:group:20');
});

test('group switch clears old summary, rejects stale replies and binds saves to the loaded group', async () => {
  const run = memoryPage();
  run(`
 const field={value:'old',defaultValue:'old'},button={},messages=[];
 const showConsoleToast=text=>messages.push(text);
 document.getElementById=id=>({memGroupSummaryInput:field,memSaveGroupSumBtn:button})[id];
 memUiState.groupDetail={scope:'global',summary:'old'};
 function select(scope){memUiState.selectedGroupScope=scope;return fetchMemGroupDetail(scope)}
 `);
  const first = run("select('group:17')");
  assert.equal(run("field.value==='' && field.disabled && button.disabled"), true);
  await run('saveSelectedGroupSummary()');
  assert.equal(run('requests.length'), 1);
  const second = run("select('wechat:group:17')");
  run("requests[1].resolve({ok:true,scope:'wechat:group:17',summary:'new'})");
  await second;
  run("requests[0].resolve({ok:true,scope:'group:17',summary:'wrong'})");
  await first;
  assert.equal(run('field.value'), 'new');
  const save = run("field.value='correct';saveSelectedGroupSummary()");
  await run('saveSelectedGroupSummary()');
  assert.equal(run('requests.length'), 3);
  assert.equal(run('requests[2].body.scope'), 'wechat:group:17');
  assert.equal(run('requests[2].body.summary'), 'correct');
  const third = run("select('group:23')");
  run('requests[2].resolve({ok:true})');
  await save;
  assert.equal(run('button.disabled'), true);
  run('requests[3].reject(Error("offline"))');
  await third;
  assert.equal(run('button.disabled && field.disabled && !field.value'), true);
  assert.equal(run('memUiState.groupDetail'), null);
});

test('mismatched group detail stays locked and refreshing the same group keeps edits', async () => {
  const run = memoryPage();
  run(`
    const field={value:'',defaultValue:''},button={},messages=[];
    const showConsoleToast=text=>messages.push(text);
    document.getElementById=id=>({memGroupSummaryInput:field,memSaveGroupSumBtn:button})[id];
    memUiState.selectedGroupScope='group:17';
    const reload=()=>fetchMemGroupDetail(memUiState.selectedGroupScope);
  `);
  const wrong = run('reload()');
  run("requests[0].resolve({ok:true,scope:'wechat:group:17',summary:'wrong'})");
  await wrong;
  assert.equal(run('button.disabled && field.disabled && !field.value'), true);
  const initial = run('reload()');
  run("requests[1].resolve({ok:true,scope:'group:17',summary:'initial'})");
  await initial;
  const refresh = run("field.value='my draft';reload()");
  run("requests[2].resolve({ok:true,scope:'group:17',summary:'updated'})");
  await refresh;
  assert.equal(run('field.value'), 'my draft');
  const save = run('saveSelectedGroupSummary()');
  run("field.value='second draft';requests[3].resolve({ok:true})");
  await save;
  assert.equal(run('field.value'), 'second draft');
  assert.equal(run('field.defaultValue'), 'my draft');
});
