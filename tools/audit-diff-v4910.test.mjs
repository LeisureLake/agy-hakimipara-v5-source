// Run after npm run build:standalone with node --test tools/audit-diff-v4910.test.mjs.
// The oracle comes directly from Git, never from the editable compat/ tree.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { serialize } from 'node:v8';

const project = fileURLToPath(new URL('../', import.meta.url));
const pin = '8b8878eab1ced5b8e4d557e9f41afa59c7604b84';
function git(args, input) {
  return execFileSync('git', ['-C', path.resolve(project, '../agyhakimipara'), ...args], {
    input,
    maxBuffer: 64 * 1024 * 1024,
  });
}
assert.equal(git(['rev-parse', 'v4.9.10^{commit}']).toString().trim(), pin);
const files = git(['ls-tree', '-r', '-z', '--name-only', pin, '--', 'src', 'package.json'])
  .toString()
  .split('\0')
  .filter((name) => name === 'package.json' || /^src\/.+\.m?js$/.test(name));
fs.mkdirSync(path.join(project, '.data'), { recursive: true });
let oracle;
const current = path.join(project, '.runtime-ts');
after(() => {
  if (oracle) fs.rmSync(oracle, { recursive: true, force: true });
});
function extract() {
  const payload = git(['cat-file', '--batch'], files.map((name) => pin + ':' + name + '\n').join(''));
  let offset = 0;
  for (const name of files) {
    const end = payload.indexOf(10, offset);
    const [, type, size] = payload.toString('utf8', offset, end).split(' ');
    assert.equal(type, 'blob');
    const dest = path.resolve(oracle, name);
    assert.ok(dest.startsWith(oracle + path.sep));
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    offset = end + 1;
    fs.writeFileSync(dest, payload.subarray(offset, offset + Number(size)));
    offset += Number(size) + 1;
  }
  assert.equal(offset, payload.length);
}
before(() => {
  oracle = fs.mkdtempSync(path.join(project, '.data/audit-diff-'));
  extract();
  // Use the same packaged third-party parsers on both sides without loading any
  // historical node_modules or executing an install script in the fixture.
  for (const dep of ['js-yaml', 'argparse', 'acorn']) {
    fs.cpSync(path.join(current, 'node_modules', dep), path.join(oracle, 'node_modules', dep), {
      recursive: true,
    });
  }
});
// Compare values, errors (including retry intervals), argument mutation and object freezing.
function invoke(fn, args) {
  const input = structuredClone(args);
  try {
    const value = fn(...input);
    return { value, frozen: Object.isFrozen(value), input };
  } catch (err) {
    return { error: { name: err.name, message: err.message, ...err }, input };
  }
}
const groups = new Map();
function compare(name, fn, cases) {
  const group = groups.get(name) ?? {};
  assert.ok(!Object.hasOwn(group, fn));
  assert.equal(
    new Set(cases.map((args) => serialize(args).toString('base64'))).size,
    cases.length,
    name + '.' + fn,
  );
  group[fn] = cases;
  groups.set(name, group);
}
const single = (rows) => rows.map((v) => [v]);
const cross = (...sets) =>
  sets.reduce((acc, values) => acc.flatMap((prefix) => values.map((value) => [...prefix, value])), [[]]);
const flag = [false, true];
const now = Date.UTC(2026, 11, 28, 8);

// Console HTML, scripts, styles and pet polling transitions.
compare(
  'desktop-cursor-backoff',
  'computeAdaptiveCursorPollIntervalMs',
  cross(flag, flag, flag, flag, flag)
    .map(([shown, petHidden, interactive, focused, nearWindow]) => [
      { shown, petHidden, interactive, focused, nearWindow },
    ])
    .concat(
      cross([0, 1499, 1500, 1501], [0, 14, 15, 16]).map(([stationaryMs, idleSec]) => [{ stationaryMs, idleSec }]),
    ),
);
compare(
  'mcp-console-compactor',
  'compactJsPreservingTemplates',
  cross(
    [
      'const sum = (a,b) => a + +b;',
      'if (q) /xx/.test(a);',
      'let t = `a // ${1 + 2}    b`;',
      'f( /* skip */ 1, 2 )',
      'function f(){ return\n 42 }',
      'a++ + ++b',
      'a?.b ?? "x  y"',
      'let p = 1; // note\n p /= 2;',
      'const escaped = "/* keep */";',
    ],
    flag.map((tightOperators) => ({ tightOperators })),
  ),
);
compare(
  'mcp-console-compactor',
  'compactCssPreservingStrings',
  single([
    'a { color: red; }',
    'b::before {content:"/* keep */  !"}',
    '/*x*/.a + .b {margin:0 2px}',
    'p{width:calc(100% - 2px)}',
    'a{--txt:"  x  "}',
    '@media (max-width: 300px){ #a > p {display:none} }',
  ]),
);
compare(
  'mcp-console-compactor',
  'compactHtmlPreservingBlocks',
  single([
    '<p>x  y</p> <!--x--> <span> ok </span>',
    '<textarea>  a\nb  </textarea>',
    '<pre>  abc </pre>',
    '<style>a { color:red }</style>',
    '<script>const a="  "</script>',
    '<b title="a  b">  hi</b>',
    '<script type="application/json">{"a":"  "}</script>',
  ]),
);

// Configuration and platform routing.
const values = [undefined, null, 0, -1, 1, 1.2, 11, 999, '0', ' 03 ', '1e2', '12x', true, [], {}];
compare(
  'group-style',
  'normalizeGroupStyleConfig',
  values.map((v) => [{ enabled: v, maxInjectItems: v, maxInjectChars: v }]),
);
compare(
  'send-limits',
  'normalizeOwnerSendLimits',
  values.map((v) => [{ maxSendPerMinute: v, burstMaxMessages: v, maxMessageChars: v }]),
);
compare(
  'turn-performance',
  'performanceOptions',
  values
    .map((v) => [{ metrics: v, archiveMerge: v, backgroundArchive: v, trialSessions: v }])
    .concat([[{ trialSessions: ['group:1', 'qq:private:2', 'wechat:group:3', null, '3', 'group:x'] }]]),
);
compare(
  'qq-faces',
  'normalizeQqFaceConfig',
  values.map((v) => [{ enabled: v, maxPerBubble: v, nonQqFallback: v }]),
);
compare('image-send-limits', 'validImageLimit', single([...values, Number.MAX_SAFE_INTEGER, Infinity, NaN]));
compare(
  'image-send-limits',
  'checkImageRateLimit',
  cross(
    [
      [],
      [now],
      [now - 59999, now],
      [now - 60000, now],
      [now - 3600000, now - 60001, now],
      [now - 3599999, now - 60001, now],
      [now - 10, now - 5, now],
    ],
    [
      {},
      { maxImagesPerMinute: 0, maxImagesPerHour: 3 },
      { maxImagesPerMinute: 1, ownerMaxImagesPerMinute: 3 },
      { maxImagesPerHour: 2, ownerMaxImagesPerHour: 0 },
    ],
    flag,
    [now],
  ),
);

const keys = [
  'group:42',
  'private:7',
  'qq:group:42',
  'qq:private:003',
  'wechat:group:room@chatroom',
  'wechat:private:wxid_user',
  'ext:bot~telegram:demo:dm:4',
  'ext:bot~discord:demo:group:5:thread',
  'group:',
  '42',
  'weibo:group:3',
  'group:loose',
  '',
  null,
];
for (const method of ['parsePlatformKey', 'canonicalPlatformSessionKey', 'extractSessionParts'])
  compare('platform-key', method, single(keys));
compare('channel-message', 'channelRoute', single(keys));
compare('channel-message', 'channelMessage', cross(keys, ['短消息'], ['message', 'poke']));
compare(
  'channel-message',
  'botConversation',
  cross(['telegram', 'discord', 'invalid'], flag, ['', 'room']).map(([platform, group, thread]) => [
    platform,
    { bot: 'botA', group, chat: 'test', thread },
  ]),
);

// Multimedia plans and downsampling use only generated in-memory input.
const sizes = [
  [0, 1],
  [1, 1],
  [32, 8],
  [8, 32],
  [640, 640],
  [1920, 1080],
  [720, 3840],
  [720, 9600],
  [1024, 2048],
  [2048, 1024],
  [2049, 1024],
  [10000, 500],
  [256, 16384],
];
compare(
  'media-normalize',
  'computeLongImageSlicePlan',
  cross(sizes, [{}, { maxSlices: 2 }, { aspectThreshold: 2, minLongEdge: 500 }]).map(([[w, h], opts]) => [
    w,
    h,
    opts,
  ]),
);
compare(
  'media-normalize',
  'planNormalization',
  cross(
    [
      null,
      { format: 'gif', width: 80, height: 80 },
      { format: 'gif', animated: true, width: 120, height: 320 },
      { format: 'jpeg', width: 4000, height: 2200 },
      { format: 'png', width: 512, height: 256 },
    ],
    [0, 65535, 65536, 65537, 18000000],
    [{ maxModelBytes: 65536 }],
  ),
);
compare(
  'media-normalize',
  'planAnimation',
  cross([0, 1, 2, 5, 6, 8, 9, 12, 300], [0, 1, 3000, 600000], [2, 6, 12]).map(
    ([frames, durationMs, gifFrames]) => [{ frames, durationMs }, { gifFrames }],
  ),
);
compare(
  'image-dhash-decoder',
  'areaAverageGrayTo9x8',
  cross(
    [
      [1, 1],
      [2, 7],
      [9, 8],
      [17, 18],
      [19, 37],
      [128, 96],
    ],
    ['flat', 'gradient', 'checker'],
  ).map(([[w, h], pattern]) => [
    Uint8Array.from({ length: w * h }, (_, i) =>
      pattern === 'flat' ? 128 : pattern === 'gradient' ? i % 256 : ((i + 1) % 2) * 255,
    ),
    w,
    h,
  ]),
);
compare(
  'voice-core',
  'isAudioFile',
  single([
    'a.mp3',
    '猫.WAV',
    'test.opus',
    '.mp3',
    'a.ogg.tmp',
    'a.flac',
    'silk.slk',
    'a.M4A',
    'a.webm',
    'a.aac',
    'file',
    'x.txt',
  ]),
);
compare('voice-core', 'parseTargetKey', single(keys));
compare(
  'voice-core',
  'resolveAudioProcessing',
  cross([0, 0.1, 0.4, 1, 4, 4.1, '2', 'wrong'], flag, ['quiet', 'normal', 'loud', 'other']).map(
    ([volume, normalize, loudness]) => [{ volume, normalize, loudness }],
  ),
);
compare('voice-core', 'formatDuration', single([0, -1, 0.5, 1, 59, 59.99, 60, 61, 3599, 3600, 86400, NaN]));
compare('voice-core', 'formatBytes', single([0, 1, 1023, 1024, 1025, 1048575, 1048576, 2147483648]));

// Multilingual search, transient facts, old timestamps, UI text and role cards.
const corpus = [
  '',
  '今天天气怎么样？',
  '明天去杭州出差',
  '深圳的猫喜欢吃鱼',
  '今天不想上班',
  'C++ and Rust 编程',
  '東京で会おう',
  '안녕하세요',
  'hello HELLO',
  '你好\r\n朋友',
  '👩‍💻写代码🚀',
  '周末 13:00 喝茶',
  '1.2.3',
  '  ok  ',
  '[图片]',
  '【表情】',
  '生日快乐',
  'e\u0301 café',
  'https://example.invalid/x',
  '好多好多好多好多',
];
for (const method of [
  'tokenizeDetailed',
  'tokenizeMultilingual',
  'passesMemoryQueryGate',
  'isShortTermStateFact',
])
  compare('bm25-search', method, single(corpus));
const docs = corpus.map((content, id) => ({ id, content }));
compare('bm25-search', 'rankByBm25', cross([docs], corpus, [{}, { minScore: 0.3, b: 0.4, k1: 1 }]));
compare(
  'bm25-search',
  'computeMemoryDecayFactor',
  cross(
    [0, now + 1000, now, now - 43200000, now - 129600000, now - 129600001, now - 86400000 * 90],
    flag,
    [1, 3, 5],
  ).map(([ts, isTransient, importance]) => [ts, now, { isTransient, importance }]),
);
compare('bm25-search', 'computeFirstEraProtectionRate', single([0, -1, 1, 3, 7, 14, 30, 45, 60, 90, 365]));
compare('prompt-profile', 'extractRelevanceTokens', single(corpus));
compare('prompt-profile', 'hasQueryRelevanceOverlap', cross(corpus, ['杭州天气', 'Hello', '写代码']));
compare(
  'prompt-profile',
  'normalizePromptProfile',
  single(['standard', 'thin_shell', 'on_demand', 'full', '', null, {}, ' Standard ']),
);
compare('meme-suspect', 'cleanSuspectedMemePhrase', cross(corpus, [{ selfNames: ['猫'] }]));
compare('meme-suspect', 'extractMemeEntityAndAbbrev', single(corpus));
const roleText = [
  '',
  '猫猫',
  '---\nname: 小猫\n---\n# 名字\n小猫',
  '---\r\nname: Cat\r\n---\r\nHello {{user}}',
  '## 性格\n听话\n## 其他\n喜欢星星',
  '---\nname: A\nname: B\n---\n内容',
  '{{char}} 和 {{user}}',
  '---\nname: truncated',
  '# 设定\n\n## 共同回忆\n第一次见面',
  '\uFEFF---\nname: 猫\n---\nA',
  '- 项目\n> 引用',
];
for (const method of ['parseRoleFrontmatter', 'parseRoleSections', 'roleCharStats'])
  compare('role-card', method, single(roleText));
compare('role-card', 'expandRoleMacros', cross(roleText, [{ charName: '猫', userName: '主人' }]));
compare('role-card', 'selectRoleText', cross(roleText, ['v1', 'v2']));
const md = [
  '',
  '**粗体**，_斜体_',
  '👩‍💻猫😄',
  '[name](https://example.invalid/)',
  '~~删除~~',
  '~~~js\nfoo\n~~~',
  '`code`',
  '> 引用\n\n- 一\n- 二',
  'x\uD800x',
  '\uDC00x',
  'abc\r\n😄\nxyz',
];
compare('md-to-plain', 'mdToPlain', single(md));
compare('md-to-plain', 'toWellFormedString', single(md));
for (const method of ['truncateText', 'truncateTextTail'])
  compare('md-to-plain', method, cross(md, [0, 1, 2, 3, 7, 32]));
const faces = [
  '[微笑]',
  '[QQ表情:14]',
  '[捂脸][微笑]',
  '[CQ:face,id=0]',
  '[QQ表情:9999]',
  '普通文本',
  '笑[呲牙]',
  '[表情:1]',
];
compare(
  'qq-faces',
  'parseQqFaceSegments',
  cross(faces, [{}, { mode: 'downgrade', nonQqFallback: 'strip' }, { maxPerBubble: 1 }]),
);
compare(
  'qq-faces',
  'formatInboundQqFace',
  single([0, 1, 14, 20, 66, 100, 141, 299, 324, 325, -1, '15', 'invalid']),
);

// Calendar and model billing boundary checks.
const dates = [
  [1930, 1, 1],
  [1970, 1, 1],
  [2000, 2, 29],
  [2024, 2, 10],
  [2025, 1, 29],
  [2025, 7, 25],
  [2026, 2, 17],
  [2026, 5, 1],
  [2026, 10, 1],
  [2026, 12, 31],
  [2027, 1, 1],
  [2038, 1, 19],
  [2101, 1, 1],
];
for (const method of ['solarToLunar', 'ymdToEpochDay', 'getFestivalsForYmd'])
  compare('lunar-days', method, dates);
const instants = dates.flatMap(([y, m, d]) => [0, 1, 9, 18, 23].map((h) => Date.UTC(y, m - 1, d, h - 8)));
for (const method of ['beijingParts', 'isPeakAt']) compare('model-prices', method, single(instants));
compare(
  'model-prices',
  'normalizeUsage',
  single([
    null,
    {},
    { input_tokens: 42, output_tokens: 7 },
    { prompt_tokens: 100, completion_tokens: 50 },
    { cache_read_tokens: 50, cache_write_tokens: 20 },
    { input_tokens: 1.8, reasoning_tokens: 1 },
    { input_tokens: -5 },
    { input_tokens: '13', output_tokens: '9' },
  ]),
);

// Conversation lifecycle, waiting boundaries, sharing, and forwarding.
const utterances = [
  ...corpus,
  '好的。',
  '还要',
  '@猫 猫呢？',
  '我想说…',
  '发张图',
  '转发一下',
  '晚安',
  '再见！',
  '我跟你讲，',
  '因为',
  '等等……',
  '（未结束',
  '明天可以吗？',
  '帮我查一下天气',
  '一言为定',
];
compare(
  'reply-completion',
  'recordReplySuccess',
  cross(
    [{}, { wakeConfig: { noActionCount: 3 } }, { lastActionAt: now - 10, wakeConfig: { noActionCount: 1 } }],
    [now],
    [now, now + 1000],
    [{ partial: true }, { partial: false }],
  ),
);
compare(
  'message-merge',
  'classifySmartMergeWaitMs',
  cross(utterances, [{}, { hasMedia: true }, { isBurstContinuation: true }, { baseWaitMs: 20 }]),
);
compare('message-merge', 'hasTerminalSentencePunctuation', single(utterances));
compare('v2-wait', 'looksLikeUnfinished', single(utterances));
compare('group-intelligence', 'detectTopicClosure', single(utterances));
compare('optional-chat-tool-intents', 'sniffOptionalChatToolIntents', single(utterances));
compare('friend-proactive', 'normalizeFriendProactiveKey', cross(keys, ['qq', 'wechat']));
const refs = [...keys, 'qq:private:123456', 'private:123456', 'private:wxid_public', 'abc\nxyz', ' 123456 '];
for (const method of ['cleanQqAccountRef', 'cleanWechatAccountRef'])
  compare('identity-links', method, single(refs));
const ids = [0, 1, 'example-id', '中文', ' A B ', 'resid:example', '', null];
compare('forward', 'sanitizeForwardId', single(ids));
compare(
  'forward',
  'extractForwardIds',
  ids.map((id) => [
    [
      { type: 'text', data: { text: 'HI' } },
      { type: 'forward', data: { id } },
      { type: 'forward', data: { resid: id } },
      { type: 'forward', data: { id: 'fallback' } },
    ],
  ]),
);
const cards = [
  { app: 'com.tencent.multimsg', meta: { detail: { resid: 'mock', news: [{ text: '摘要' }] } } },
  {
    app: 'com.tencent.structmsg',
    meta: { news: { title: '标题', desc: '描述', jumpUrl: 'https://example.invalid/page' } },
  },
  { app: 'com.tencent.miniapp_01', meta: { detail_1: { title: '小程序', desc: '测试' } } },
  {},
  [],
  null,
];
compare(
  'qq-card-parser',
  'parseQqJsonCard',
  cards
    .map((value) => [{ data: JSON.stringify(value) }])
    .concat([[{ data: '{broken' }], [{ data: '&quot;' }], [{}]]),
);
compare('word-graph', 'extractBigramCandidates', single(corpus));
compare('sticker-lib', 'sanitizeStickerText', cross(md, [4, 32]));
compare('tts-short-phrase-cache', 'normalizeShortPhraseForCache', single(utterances));
compare('tts-short-phrase-cache', 'isEligibleShortPhraseForTtsCache', cross(utterances, [4, 20]));
compare(
  'voice-core',
  'sanitizeUploadName',
  single(['', null, '语音', '日记.wav', 'a/b.m4a', 'folder\\record.slk', 'a?b.mp3', '长'.repeat(160) + '.oga']),
);
compare(
  'wallpaper-engine',
  'normalizeWallpaperPrefs',
  values.map((v) => [{ muted: v, volume: v, playbackRate: v, pauseOnHidden: v }]),
);
compare(
  'wallpaper-engine',
  'parseLenientJson',
  single(['{}', '{"id":1}', '{"id":2,}', '[1,2,]', '\uFEFF{"id":3}', '{broken']),
);
compare(
  'trpg-dice',
  'judgeCoc7',
  cross(
    [1, 5, 10, 20, 25, 49, 50, 51, 95, 96, 99, 100],
    [49, 50, 100],
    ['coc7', 'coc7-strict', 'coc7-0', 'coc7-1', 'coc7-2', 'coc7-3', 'coc7-4'],
  ),
);

const load = (base, name) => import(pathToFileURL(path.join(base, 'src', name + '.js')).href);
let total = 0,
  functions = 0;
for (const [name, spec] of groups) {
  const count = Object.values(spec).reduce((n, rows) => n + rows.length, 0);
  total += count;
  functions += Object.keys(spec).length;
  test(name + ' – ' + Object.keys(spec).length + ' functions, ' + count + ' differential rows', async () => {
    const [old, next] = await Promise.all([load(oracle, name), load(current, name)]);
    for (const [fn, cases] of Object.entries(spec)) {
      assert.equal(typeof old[fn], 'function', fn);
      assert.equal(typeof next[fn], 'function', fn);
      for (const [i, args] of cases.entries()) {
        const expected = invoke(old[fn], args);
        if (expected.error)
          assert.ok(
            ['botConversation', 'checkImageRateLimit', 'resolveAudioProcessing', 'parseLenientJson'].includes(fn),
            fn + ' unexpectedly failed on the reference',
          );
        const actual = invoke(next[fn], args);
        assert.deepStrictEqual(actual, expected, name + '.' + fn + ' #' + (i + 1));
      }
    }
  });
}
console.log(JSON.stringify({ pin, modules: groups.size, functions, rows: total }));
