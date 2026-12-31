import test from 'node:test';
import assert from 'node:assert/strict';
import { cp, mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createExtensionManager } from '../.runtime-ts/src/extensions-loader.js';
import { developerCheck } from '../.runtime-ts/src/v5/developer-check.js';
import {
  formatIdiomHelpText, formatLocalIdiomReply, formatIdiomNotFoundReply, normalizeIdiomAnalyzerConfig,
} from '../.runtime-ts/src/idiom-analyzer.js';

const id = 'idiom-analyzer';
const folder = fileURLToPath(new URL('../plugins/idiom-analyzer/', import.meta.url));
const word = '画蛇添足';
const entry = { word, pinyin: 'huà shé tiān zú', explanation: '多此一举', derivation: '战国策', example: '不要～。★ 也别~。◎例' };

test('idiom ZIP source passes static SDK checks without a second command handler', async () => {
  const files = new Map();
  for (const f of await readdir(folder)) files.set(f, await readFile(join(folder, f)));
  assert.deepEqual(developerCheck(files, true).findings, []);
  const {default: plugin} = await import('../plugins/idiom-analyzer/index.mjs');
  const manifest = JSON.parse(files.get('extension.json'));
  for (const key of ['api', 'id', 'name', 'version', 'hostAccess', 'capabilities']) {
    assert.deepEqual(plugin[key], manifest[key], key);
  }
  assert.deepEqual(plugin.hostAccess, ['policy']);
  assert.equal(plugin.commands, undefined);
  assert.equal(plugin.hooks, undefined);
});

for (const sandbox of [true, false]) test('idiom actions preserve legacy help, routing and examples, sandbox=' + sandbox, async t => {
  const dir = await mkdtemp(join(tmpdir(), 'idiom118-'));
  const extensionsDir = join(dir, 'extensions');
  await cp(folder, join(extensionsDir, id), {recursive:true});
  const mgr = createExtensionManager({extensionsDir, stateDir:join(dir,'state'), sandbox});
  t.after(async () => {
    await mgr.close();
    await rm(dir, {recursive:true,force:true,maxRetries:5});
  });
  await mgr.init();
  const invoke = async (action, payload) => {
    const result = await mgr.runAction(id, action, payload);
    assert.equal(result.ok, true, result.error);
    return result.result;
  };
  for (const triggerKeywords of [[], ['举个例子', '解成语', '举个例子']]) {
    const expected = formatIdiomHelpText(normalizeIdiomAnalyzerConfig({triggerKeywords}));
    assert.deepEqual(await invoke('plan', {word:'', mode:'slash', triggerKeywords}), {kind:'help',text:expected});
  }
  assert.deepEqual(await invoke('plan', {word, useLlm:true}), {kind:'llm'});
  assert.deepEqual(await invoke('plan', {word, useLlm:'false', packAsForward:true, enableOnlineLookup:false}),
    {kind:'local',online:false,forward:'force'});
  assert.deepEqual(await invoke('plan', {word, enableOnlineLookup:true}),
    {kind:'local',online:true,forward:'never'});
  for (const showDerivation of [true,false]) for (const record of [entry, {word}, null]) {
    const options = {prefix:'  词典  ', showDerivation};
    const expected = record ? formatLocalIdiomReply(record, options) : formatIdiomNotFoundReply(word, options);
    assert.deepEqual(await invoke('format', {word, entry:record, ...options}), {text:expected});
  }
  assert.equal((await mgr.updateConfig(id, {compact:true})).ok, true);
  assert.deepEqual(await invoke('format', {word, entry}), {text:'📖 画蛇添足（huà shé tiān zú）\n多此一举'});
  assert.equal((await mgr.runAction(id, 'format', {word,entry:{word:'另一词条'}})).ok,false);
  assert.equal((await mgr.setEnabled(id,false)).ok,true);
  assert.equal((await mgr.runAction(id,'plan',{word})).ok,false);
});
