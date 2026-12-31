import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { createFeedReader } from '../.runtime-ts/src/v5/qzone-feed-reader.js';
import { createQzonePosting } from '../.runtime-ts/src/bridge/v5-companion-qzone.js';
import { createQzoneBrowseRunner } from '../.runtime-ts/src/bridge/companion-and-slow-runtime.js';
import { createQzoneRoutes } from '../.runtime-ts/src/routes/qzone.js';

test('#387 #353 comment detail uses the message-list proxy and retains reply attribution', async () => {
  const origin = 'https://user.qzone.qq.com/proxy/domain';
  const reader = createFeedReader({
    QZONE_PROXY_BASE: origin, getConfig: () => ({enabled: true}), normalizeQzoneConfig: cfg => cfg,
    resolveCredentials: async () => ({ok: true, uin: '10001', gtk: 1}), buildQzoneHeaders: () => ({}),
    fetchImpl: async url => {
      const request = new URL(url);
      if (request.origin + request.pathname !== origin + '/taotao.qq.com/cgi-bin/emotion_cgi_msgdetail_v6')
        return Response.json({code: -10004, subcode: -4003});
      assert.equal(request.searchParams.get('uin'), '20002');
      assert.equal(request.searchParams.get('tid'), 'feed_1');
      const reply = {tid: 'r1', uin: '40004', content: '回应'};
      const comment = {tid: 'c1', uin: '30003', content: '评论', list_3: [reply]};
      return Response.json({code: 0, subcode: 0, commentlist: [comment]});
    }
  });
  const result = await reader.listFeedComments({targetUin: '20002', tid: 'feed_1'});
  assert.equal(result.ok, true);
  assert.deepEqual(result.comments.map(c => [c.commentId, c.parentCommentId, c.replyToUin]),
    [['c1', undefined, ''], ['r1', 'c1', '30003']]);
});

test('#386 console reports explicit CLI mode without disclosing the engine config', async () => {
  const agy = {backendMode:'agy-cli', binaryPath:'private-path'};
  const route = createQzoneRoutes({getCfg: () => ({agy}), qzoneClient:{getStatusSnapshot:async () => ({})}});
  for (const mode of ['agy-cli', 'auto', 'client-ls']) {
    agy.backendMode = mode;
    let status;
    await route({method:'GET', headers:{}}, {}, new URL('http://localhost/api/qzone/status'),
      {sendJson: data => {status = data;}});
    assert.equal(status.cliOnly, mode === 'agy-cli');
    assert.ok(!JSON.stringify(status).includes('private-path'));
  }
});

test('#386 no desktop call, blind like or forced placeholder in CLI-only mode', async () => {
  const qzone = {enabled:true, postAgent:true, browseMain:true, fallbackLikeOnAuxError:true};
  const getCfg = () => ({agy:{backendMode:'agy-cli'}, qzone});
  const client = {getLedgerSummary: () => ({}), listFriendFeeds: assert.fail, publishEmotion: assert.fail};
  const ports = {getCfg, getSemanticAux: assert.fail, log() {}};
  const posting = createQzonePosting(ports, client, {}, {});
  const browse = createQzoneBrowseRunner({...ports, qzoneClient:client});
  for (const run of [posting.runAutonomousQzonePost, browse]) {
    const result = await run({force:true});
    assert.equal(result.skipped, true);
    assert.match(result.error, /agy-cli/);
  }
});

test('#386 CLI-only native request does not read references or use an alternate engine', async () => {
  let reads = 0;
  const posting = createQzonePosting({
    getCfg: () => ({agy:{backendMode:'agy-cli'}}), log() {},
    refImageStore:{list(){ reads++; return []; }}
  }, {}, {}, {});
  assert.deepEqual(await posting.resolveDynamicQzoneImages({
    qCfg:{postNativeImage:true}, forceDynamic:true,
  }), []);
  assert.equal(reads, 0);
});

test('#386 desktop options are unavailable on CLI but previous selections remain revocable', async () => {
  const script = await readFile(new URL('../.runtime-ts/public/views/social-v2-addons.js', import.meta.url), 'utf8');
  const ids = ['qzPostAgent','qzBrowseMain','qzPostNativeImage'];
  const fields = Object.fromEntries([...ids, 'qzCliOnlyNotice'].map(id =>
    [id, {addEventListener() {}, setAttribute() {}, removeAttribute() {}}]));
  const render = runInNewContext(script + '\n;renderQzoneSnapshot', {
    document: {getElementById: id => fields[id] ?? null}, window: {}, api: async () => ({ok:false}),
  });
  render({cliOnly:true, config:{postAgent:true}}, {fillForm:true});
  assert.equal(fields.qzCliOnlyNotice.hidden, false);
  assert.equal(fields.qzPostAgent.checked, true);
  assert.deepEqual(ids.map(id => fields[id].disabled), [false,true,true]);
  render({cliOnly:true, config:{}}, {fillForm:true});
  assert.ok(ids.every(id => fields[id].disabled));
  render({cliOnly:false});
  assert.ok(ids.every(id => !fields[id].disabled));
  assert.equal(fields.qzCliOnlyNotice.hidden, true);
});
