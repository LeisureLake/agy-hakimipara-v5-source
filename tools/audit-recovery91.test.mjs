import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {createBootstrapFsAndLockManager} from '../.runtime-ts/src/bridge/bootstrap-fs-and-lock.js';
import {serveConsolePage} from '../.runtime-ts/src/bridge/v5-console-pages.js';
test('isolated lock conflict, stale recovery, startup persistence and compatibility rotation',t=>{
 const root=fs.mkdtempSync(join(tmpdir(),'isolated91-'));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const open=()=>createBootstrapFsAndLockManager({ROOT:root,CODE_ROOT:root,PLUGIN_VERSION:'test',STATE_DIR:root,
   STATE_FILE:join(root,'sessions.json'),ROLE_STATE_FILE:join(root,'roles.json'),
   ACTIVITY_LOG:join(root,'activity.log'),BRIDGE_LOG:join(root,'bridge.log'),
   getRolesDir:()=>root,canonicalV2Key:k=>k,redactSensitiveText:s=>s,getState:()=>({}),setState:()=>{}});
 const app=open();
 t.mock.method(console,'error',()=>{});
 t.mock.method(process,'exit',code=>{throw Error('exit '+code)});
 fs.writeFileSync(app.LOCK_FILE,'');
 app.acquireLock();
 assert.throws(()=>open().acquireLock(),/exit 2/);
 app.releaseLock();
 const filename=join(root,'roll.log');
 fs.mkdirSync(filename+'.1');
 const write=app.createCappedLogger(filename,1);
 write('one\n');write('two\n');
 assert.equal(fs.statSync(filename).size,0);
 t.mock.method(fs,'renameSync',()=>{throw Object.assign(Error('fixture'),{code:'EBUSY'})});
 const first=app.loadOrCreateConsoleToken();
 assert.ok(first.length>0);
 assert.ok(first===open().loadOrCreateConsoleToken());
 assert.ok(!fs.readdirSync(root).some(n=>n.endsWith('.tmp')));
});
test('offline pet entry serves the built template',()=>{
 let status,body;
 const served=serveConsolePage({req:{method:'GET',headers:{}},url:{pathname:'/pet'},SECURITY_HEADERS:{},
   CODE_ROOT:resolve('.runtime-ts'),getConsoleAssetVer:()=> 'fixture',isSidecarReq:false,
   res:{writeHead(n){status=n},end(text){body=String(text)}}});
 assert.equal(served,true);
 assert.equal(status,200);
 assert.match(body,/html/i);
});
