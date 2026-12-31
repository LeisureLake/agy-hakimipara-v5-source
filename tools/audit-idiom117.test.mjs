import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clearIdiomOnlineCache, detectIdiomTrigger, formatIdiomHelpText, formatIdiomNotFoundReply,
  formatLocalIdiomReply, lookupIdiomLocal, normalizeIdiomAnalyzerConfig,
} from '../.runtime-ts/src/idiom-analyzer.js';
import { planIdiom } from '../.runtime-ts/src/v5/idiom-plugin.js';

function query(plainContent, options = {}, userId = '10001') {
  const config = normalizeIdiomAnalyzerConfig({enabled:true, enableOnlineLookup:false, ...options});
  const trigger = detectIdiomTrigger({plainContent, config, userId, sessionKey:'qq:group:20001'});
  return planIdiom(trigger, config, '测试' + userId);
}

test('idiom plan leaves disabled, excluded and admin commands to the host, and preserves slash help', async () => {
  for (const [text, cfg] of [
    ['/成语 画蛇添足', {enabled:false}], ['/成语 画蛇添足', {allowGroups:['20002']}],
    ['/成语加白 10001', {}], ['普通消息', {}],
  ]) assert.deepEqual(await query(text, cfg), {kind:'none'});
  const cfg = {triggerKeywords:['示例解释']};
  assert.deepEqual(await query('/成语', cfg), {kind:'help', text:formatIdiomHelpText(cfg)});
});

test('offline idiom results preserve formatting, forward mode, history preview and miss policy', async () => {
  const cfg = {showDerivation:false, replyPrefix:'示例', packAsForward:true};
  const result = await query('/成语 画蛇添足', cfg);
  assert.equal(result.kind, 'local');
  assert.equal(result.forward, 'force');
  assert.equal(result.text, formatLocalIdiomReply(lookupIdiomLocal('画蛇添足'), {showDerivation:false, prefix:'示例'}));
  assert.deepEqual(result.history, {
    word:'画蛇添足', sender:'测试10001', mode:'local', triggerMode:'slash', source:'local', preview:result.text.slice(0,260),
  });
  assert.equal(result.activity, '[idiom_analyze] 0-Token 秒回「画蛇添足」（local）');
  const miss = await query('/idiom 合成猫猫', {packAsForward:false});
  assert.equal(miss.text, formatIdiomNotFoundReply('合成猫猫'));
  assert.equal(miss.forward, 'never');
  assert.equal(miss.history.source, 'not_found');
});

test('only local plan uses online enrichment, without contaminating concurrent model queries', async t => {
  clearIdiomOnlineCache();
  t.after(clearIdiomOnlineCache);
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response(
    '<section class="dict-section__char" id="xxjs"><div class="xxjs-item__def">' + '模拟释义'.repeat(90) + '</div></section>'));
  const cfg = {enableOnlineLookup:true, llmWhitelist:['10002'], ownerSlashUseLlm:true};
  const model = await query('/成语 合成猫猫', cfg, '10002');
  assert.equal(fetch.mock.callCount(), 0);
  assert.equal(model.kind, 'llm');
  assert.equal(model.pending.entry, null);
  assert.equal(model.pending.word, '合成猫猫');
  assert.equal(model.pending.sender, '测试10002');
  assert.match(model.pending.directive, /测试10002正在查询成语「合成猫猫」/);
  assert.equal(model.history.source, 'web_search');
  assert.equal(model.history.preview, '已直唤大模型润色（参考来源：待联网核实）');
  const [local, known] = await Promise.all([
    query('/成语 合成猫猫', cfg), query('/成语 画蛇添足', cfg, '10002'),
  ]);
  assert.equal(fetch.mock.callCount(), 1);
  assert.equal(local.history.source, 'zdic');
  assert.equal(local.history.preview.length, 260);
  assert.equal(local.history.sender, '测试10001');
  assert.equal(known.pending.entry.source, 'local');
  assert.equal(known.pending.mode, 'slash');
  assert.equal(known.history.sender, '测试10002');
});

test('idiom routing keeps management messages separate from lookup commands',async()=>{
  const {reservesIdiomCommand}=await import('../.runtime-ts/src/v5/idiom-plugin.js');
  for(const text of ['/成语','/成语画蛇添足','/IDIOM 画蛇添足'])assert.ok(reservesIdiomCommand(text));
  for(const text of ['/成语加白 123','/成语移白 123','/成语白名单','/成语2','聊天'])assert.equal(reservesIdiomCommand(text),false);
});
