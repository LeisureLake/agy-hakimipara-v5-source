import assert from 'node:assert/strict';
import {test} from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import {createReverseImageRoutes, readReverseImageSettings} from '../.runtime-ts/src/reverse-image-settings.js';
import {REQUIRED_DEP_FILES,RUNTIME_DEP_FILES} from '../.runtime-ts/src/install-manifest.js';
import {uploadHttpsOnce} from '../.runtime-ts/src/system-proxy.js';

function isolate(t, names) {
  for (const name of names) {
    const old = process.env[name];
    t.after(() => { if (old === undefined) delete process.env[name]; else process.env[name] = old; });
    delete process.env[name];
  }
}

test('image settings serialize concurrent edits, protect corrupt input and use async file operations', async t => {
  isolate(t, ['HAKIMI_GOOGLE_VISION_API_KEY']);
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'image-settings-'));
  t.after(() => fs.promises.rm(dir, {recursive:true, force:true}));
  const route = createReverseImageRoutes({STATE_DIR:dir});
  const sync = ['readFileSync','writeFileSync','renameSync','unlinkSync','mkdirSync','statSync','lstatSync']
    .map(name => t.mock.method(fs, name));
  async function call(body) {
    let response;
    await route({method:body?'POST':'GET',headers:{}}, {}, {pathname:'/api/reverse-image-search/config'}, {
      consoleAuthenticated:true,readBody:async()=>body,sendJson(data,status=200){ response={data,status}; }
    });
    return response;
  }
  const results = await Promise.all([call({apiKey:'sample-only'}),call({enabled:true,allowPublicUpload:true}),call({maxResultsPerEngine:5})]);
  results.push(await call());
  assert.ok(results.every(r=>r.status===200));
  assert.equal(results[3].data.config.enabled,true);
  assert.equal(results[3].data.config.maxResultsPerEngine,5);
  assert.ok(!JSON.stringify(results).includes('sample-only'));
  const file=path.join(dir,'reverse-image-search.json');
  await fs.promises.writeFile(file,'{unreadable');
  assert.equal((await call({enabled:false})).status,500);
  assert.equal(readReverseImageSettings(dir).enabled,false);
  assert.equal(await fs.promises.readFile(file,'utf8'),'{unreadable');
  assert.deepEqual(sync.map(f=>f.mock.callCount()),sync.map(()=>0));
});

test('a rejected proxy tunnel never retries or falls back to a direct upload', async t=>{
  isolate(t,['NO_PROXY','no_proxy','HTTPS_PROXY','https_proxy','HTTP_PROXY','http_proxy']);
  let connections=0;
  const proxy=http.createServer();
  proxy.on('connect',(_req,socket)=>{connections++;socket.end('HTTP/1.1 403 Forbidden\\r\\nContent-Length: 0\\r\\n\\r\\n');});
  await new Promise(resolve=>proxy.listen(0,'127.0.0.1',resolve));
  t.after(()=>proxy.close());
  process.env.HTTPS_PROXY='http://127.0.0.1:'+proxy.address().port;
  const direct=t.mock.method(globalThis,'fetch',()=>{throw Error('unexpected direct upload')});
  await assert.rejects(uploadHttpsOnce('https://example.invalid/',{method:'POST',redirect:'error',body:'mock',signal:AbortSignal.timeout(2000)}));
  assert.equal(connections,1);
  assert.equal(direct.mock.callCount(),0);
});

test('core dependency contract is stable and full installs require the browser transport', async () => {
  assert.equal(REQUIRED_DEP_FILES.length,4);
  assert.deepEqual(RUNTIME_DEP_FILES,[...REQUIRED_DEP_FILES,['node_modules','playwright-core','package.json']]);
  const pkg = JSON.parse(await fs.promises.readFile(new URL('../.runtime-ts/package.json',import.meta.url),'utf8'));
  assert.equal(pkg.dependencies['playwright-core'],'1.66.1');
});
