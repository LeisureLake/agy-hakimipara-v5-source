import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {handleUiPrefs} from '../.runtime-ts/src/v5/admin-appearance.js';
import {DEFAULT_UI_OPTICS} from '../.runtime-ts/src/v5/ui-preferences.js';
import {createSessionLifecycle} from '../.runtime-ts/src/bridge/v5-contacts-lifecycle.js';
import {postSocialV2ToolLogClear,getSocialV2MessageDetail} from '../.runtime-ts/src/v5/inspect-activity.js';

function temp(t) {
  const root=fs.mkdtempSync(join(tmpdir(),'hot77-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true,maxRetries:3}));
  return root;
}

function appearance(root) {
  return async (method,path='',body={})=>{
    let result;
    await handleUiPrefs({STATE_DIR:root,ROOT:root,DEFAULT_UI_OPTICS,
      req:{method,headers:{}},url:new URL('http://localhost/api/ui-prefs'+path),
      readBody:async()=>body,sendJson:x=>{result=x;},
      atomicWriteJson:(f,v)=>fs.writeFileSync(f,JSON.stringify(v))});
    return result;
  };
}
const png='data:image/png;base64,iVBORw0KGgo=';
test('parallel appearance updates retain BOM preferences, file and nested sections', async t=>{
  const dir=temp(t),call=appearance(dir);
  fs.writeFileSync(join(dir,'ui-prefs.json'),'\ufeff{"theme":"dark"}');
  const replies=await Promise.all([
    call('POST','/bg',{dataUrl:png,prefs:null,fileName:'a.png'}),
    call('POST','',{optics:{frost:12}}),
  ]);
  assert.ok(replies.every(x=>x.ok));
  const prefs=await call('GET');
  assert.equal(prefs.prefs.theme,'dark');
  assert.equal(prefs.prefs.fileName,'a.png');
  assert.equal(prefs.optics.frost,12);
  assert.equal(prefs.bgBytes,8);
  const cleared=await Promise.all([call('DELETE','/bg'),call('POST','/bg/clear')]);
  assert.equal(cleared.filter(x=>x.cleared).length,1);
  assert.deepEqual(fs.readdirSync(dir),['ui-prefs.json']);
});

test('a failed background rename retains previous bytes and releases queued updates',async t=>{
  const dir=temp(t),call=appearance(dir);
  const previous=join(dir,'ui-custom-bg.png');
  fs.writeFileSync(previous,'old');
  const mock=t.mock.method(fs.promises,'rename',async()=>{throw new Error('busy')});
  await assert.rejects(call('POST','/bg',{dataUrl:png}),/busy/);
  mock.mock.restore();
  assert.equal(fs.readFileSync(previous,'utf8'),'old');
  assert.deepEqual(fs.readdirSync(dir),['ui-custom-bg.png']);
  assert.ok((await call('POST','/bg',{dataUrl:png})).ok);
});

test('session reset during directory preparation cancels shared creation before workspace RPC',async t=>{
  const state={sessions:{}},sessionPromises=new Map();
  let epoch=0,created=0;
  const lifecycle=createSessionLifecycle({
    STATE_DIR:temp(t),getCfg:()=>({}),getState:()=>state,
    getApi:()=>({workspace:{create(){created++;}}}),getDshPresetIds:()=>[],
    getSessionEpoch:()=>epoch,sessionPolicy:()=>1,isSessionAllowedInCurrentMode:()=>true,
    sessionPromises,
  });
  const attempts=Array.from({length:10},()=>lifecycle.ensureSession('qq:group:123'));
  assert.equal(sessionPromises.size,1);
  epoch++;
  await Promise.all(attempts.map(p=>assert.rejects(p,/重置/)));
  assert.equal(created,0);
  assert.equal(sessionPromises.size,0);
});

test('tool log clear preserves denied log and reports storage errors',async t=>{
  const dir=temp(t),file=join(dir,'log');
  fs.writeFileSync(file,'text');
  async function clear(path,headers) {
    let status;
    await postSocialV2ToolLogClear({ctx:{TOOL_LOG_FILE:path,log(){}},req:{headers},
      sendJson:(data,code=200)=>{status=code;}});
    return status;
  }
  assert.equal(await clear(file,{'x-agent-token':'fixture'}),403);
  assert.equal(fs.readFileSync(file,'utf8'),'text');
  assert.equal(await clear(dir,{}),500);
  assert.equal(await clear(file,{}),200);
  assert.equal(fs.readFileSync(file,'utf8'),'');
});

test('unread sequence precedes colliding recent message, retaining article and forward metadata',async()=>{
  const row={seq:1,messageId:99,text:'x'.repeat(201),forwardIds:['f'],hasForward:true};
  const ctx={getSocialV2State:()=>({unread:[row],recentMessages:[{seq:2,messageId:1,fullText:'other'}]})};
  async function detail() {
    let result;
    await getSocialV2MessageDetail({ctx,req:{headers:{}},
      url:new URL('http://localhost/?key=qq:group:123&messageId=1'),sendJson:value=>{result=value;}});
    assert.equal(result.ok,true, result.error);
    return result.info;
  }
  const short=await detail();
  assert.equal(short.messageId,'99');
  assert.equal(short.text.length,200);
  assert.equal(short.textTruncated,true);
  assert.deepEqual(short.forwardIds,['f']);
  row.articleMarkdown='a'.repeat(8100);
  const article=await detail();
  assert.equal(article.text.length,8000);
  assert.equal(article.fullChars,8100);
  assert.equal(article.isArticle,true);
});
