import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  createAzureSpeechProvider,
  synthesizeEdgeTts,
  MAX_TTS_RESPONSE_BYTES,
  synthesizeSpeech,
} from '../core/tts-engine.js';
import * as media from '../core/social-video-extractor.js';
import * as bridge from '../core/v5/public-video.js';

test('Standalone speech sends escaped SSML to the official resource and preserves the selected voice', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'speech-local-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const bodies: string[] = [];
  const provider = createAzureSpeechProvider({
    key: 'unit-fixture',
    region: 'eastasia',
    fetchImpl: async (url, init) => {
      assert.equal(url, 'https://eastasia.tts.speech.microsoft.com/cognitiveservices/v1');
      assert.equal(init.redirect, 'error');
      const headers = new Headers(init.headers);
      assert.equal(headers.get('Ocp-Apim-Subscription-Key'), 'unit-fixture');
      assert.equal(headers.get('Content-Type'), 'application/ssml+xml');
      bodies.push(String(init.body));
      return new Response('ID3' + 'a'.repeat(1000));
    },
  });
  const result = await synthesizeEdgeTts('A < B & C', {
    voice: 'zh-TW-HsiaoChenNeural',
    rate: '+8%',
    pitch: '-2Hz',
    edgeProvider: provider,
  });
  assert.equal(result.ext, '.mp3');
  assert.match(bodies[0]!, /xml:lang="zh-TW"/);
  assert.match(bodies[0]!, /rate="\+8%" pitch="-2Hz"/);
  assert.match(bodies[0]!, /A &lt; B &amp; C/);
  const saved = await synthesizeSpeech({
    cacheDir: dir,
    text: '独立间隔测试',
    config: { engine: 'edge', fallbackToSystem: false },
    edgeProvider: provider,
  });
  assert.equal(saved.engineUsed, 'edge');
  assert.equal(bodies.length, 2);
});

test('Standalone speech enforces region, authorization response, audio limit and cancellation', async () => {
  const key = 'mock-resource-value';
  assert.throws(() => createAzureSpeechProvider({ region: 'invalid.region', key }));
  for (const [response, pattern] of [
    [new Response(key, { status: 403 }), /HTTP 403/],
    [
      new Response('bad', { headers: { 'content-length': String(MAX_TTS_RESPONSE_BYTES + 1) } }),
      /响应体积超限/,
    ],
    [new Response('not audio'), /无法识别/],
  ] as const) {
    const provider = createAzureSpeechProvider({ key, region: 'eastasia', fetchImpl: async () => response });
    await assert.rejects(
      synthesizeEdgeTts('测试', { edgeProvider: provider }),
      (e: unknown) => e instanceof Error && !e.message.includes(key) && pattern.test(e.message),
    );
  }
  await assert.rejects(synthesizeEdgeTts('取消', { signal: AbortSignal.abort() }), { name: 'AbortError' });
});
test('Standalone video entry shares public parser, public page selection and package dispatch', async (t) => {
  const stateDir = mkdtempSync(join(tmpdir(), 'standalone-media-'));
  t.after(() => rmSync(stateDir, { recursive: true, force: true }));
  assert.equal(media.extractVideoFromSocialUrl, bridge.extractPublicVideo);
  assert.deepEqual(media.parseWeiboUrlIdentifiers('https://weibo.com/1888888888/ObCdEfGhI'), {
    fid: '',
    statusId: 'ObCdEfGhI',
  });
  const lookupFn = async () => [{ address: '93.184.216.34' }];
  const requested: string[] = [];
  const opts: media.PublicVideoOptions = {
    lookupFn,
    stateDir,
    maxDurationSec: 15,
    fetchFn: async (url) => {
      requested.push(url);
      if (url.includes('/web-interface/view?'))
        return {
          statusCode: 200,
          body: JSON.stringify({
            data: { cid: 100, duration: 9, pages: [{ page: 2, cid: 201, duration: 49 }] },
          }),
        };
      return { statusCode: 200, body: '{"code":-404}' };
    },
  };
  await assert.rejects(
    bridge.extractVideoFromSocialUrl('https://www.bilibili.com/video/BV1xx411c7mD?p=2', opts),
    {
      code: 'VIDEO_TOO_LONG',
      durationSec: 49,
    },
  );
  assert.ok(requested[1]?.includes('cid=201'));
  assert.equal(requested.length, 2);
  const viaProxy = async () => [{ address: '198.18.1.3' }];
  const p = await media.validatePublicTargetUrl('https://public.example.org/', {
    lookupFn: viaProxy,
    dohResolveFn: lookupFn,
  });
  assert.equal(p.pinnedIp, '93.184.216.34');
  await assert.rejects(
    media.validatePublicTargetUrl('https://public.example.org/', {
      lookupFn: viaProxy,
      dohResolveFn: async () => [],
    }),
    { code: 'SSRF_BLOCKED' },
  );
});

test('direct public post checks duration and stops on denial before requesting video', async (t) => {
  const stateDir = mkdtempSync(join(tmpdir(), 'public-post-'));
  t.after(() => rmSync(stateDir, { recursive: true, force: true }));
  const calls: string[] = [];
  const opts: media.PublicVideoOptions = {
    stateDir,
    lookupFn: async () => [{ address: '93.184.216.34' }],
    maxDurationSec: 5,
    fetchFn: async (url) => {
      calls.push(url);
      if (url.endsWith('Denied42')) return { statusCode: 403, body: '' };
      return {
        statusCode: 200,
        body: JSON.stringify({
          data: { page_info: { media_info: { duration: 12, mp4_720p_mp4: 'https://example.org/file.mp4' } } },
        }),
      };
    },
  };
  await assert.rejects(media.extractVideoFromSocialUrl('https://weibo.com/123456/Public42', opts), {
    code: 'VIDEO_TOO_LONG',
  });
  await assert.rejects(media.extractVideoFromSocialUrl('https://weibo.com/123456/Denied42', opts), /403/);
  assert.deepEqual(calls, [
    'https://m.weibo.cn/statuses/show?id=Public42',
    'https://m.weibo.cn/statuses/show?id=Denied42',
  ]);
});


test('public video reads linked data without executing scripts or following embeds', () => {
  const base = 'https://example.org/post/';
  const html = '<script type="application/ld+json">invalid</script>' +
    '<script type="application/ld+json">' +
    JSON.stringify({'@graph': [
      {'@type':'VideoObject', embedUrl:'player.html'},
      {video:{'@type':['VideoObject'], name:'Demo &amp; More', contentUrl:'clip.mp4'}},
    ]}) + '</script>';
  const result = bridge.parsePublicMediaHtml(html, base);
  assert.deepEqual(result?.urls, [base + 'clip.mp4']);
  assert.equal(result?.title, 'Demo & More');
  assert.equal(bridge.parsePublicMediaHtml(html.replace('clip.mp4', 'file:///demo.mp4'), base), null);
  assert.equal(bridge.parsePublicMediaHtml(html.replaceAll('application/ld+json', 'text/javascript'), base), null);
});

test('public social extractors cover Weibo repost, XHS, Douyin, Bilibili shortlink, X and block visitor endpoints', async (t) => {
  const stateDir = mkdtempSync(join(tmpdir(), 'public-platforms-'));
  t.after(() => rmSync(stateDir, { recursive: true, force: true }));
  const mp4 = Buffer.concat([Buffer.from('0000ftypisom0000'), Buffer.alloc(560, 7)]);
  const lookupFn = async () => [{ address: '93.184.216.34' }];
  const baseOpts = { stateDir, lookupFn, ffmpegPath: join(stateDir, 'missing', 'ffmpeg') };

  const wb = await media.extractVideoFromSocialUrl('https://t.cn/A6wbRepost', {
    ...baseOpts,
    fetchFn: async (u) => {
      if (u === 'https://t.cn/A6wbRepost')
        return {
          statusCode: 302,
          headers: {
            location:
              'https://passport.weibo.com/visitor/visitor?entry=miniblog&a=enter&url=https%3A%2F%2Fweibo.com%2F1888888888%2FRepost123',
          },
          buffer: Buffer.alloc(0),
        };
      if (u === 'https://m.weibo.cn/statuses/show?id=Repost123')
        return {
          statusCode: 200,
          body: JSON.stringify({
            ok: 1,
            data: {
              retweeted_status: {
                raw_text: '转发公开视频',
                user: { screen_name: '原博主' },
                page_info: { media_info: { duration: 10, mp4_720p_mp4: 'https://f.video.weibocdn.com/r.mp4' } },
              },
            },
          }),
        };
      return { statusCode: 200, buffer: mp4 };
    },
  });
  assert.equal(wb.platform, 'weibo');
  assert.equal(wb.author, '原博主');

  const xhs = await media.extractVideoFromSocialUrl('http://xhslink.com/a/demo123', {
    ...baseOpts,
    fetchFn: async (u) =>
      u === 'http://xhslink.com/a/demo123'
        ? {
            statusCode: 200,
            body: '<meta property="og:title" content="小红书视频"/><script>{"masterUrl":"https:\\u002F\\u002Fsns-video-bd.xhscdn.com\\u002Fx.mp4"}</script>',
          }
        : { statusCode: 200, buffer: mp4 },
  });
  assert.equal(xhs.platform, 'xiaohongshu');
  assert.equal(xhs.title, '小红书视频');

  const dy = await media.extractVideoFromSocialUrl('https://v.douyin.com/demoDy/', {
    ...baseOpts,
    fetchFn: async (u) => {
      if (u === 'https://v.douyin.com/demoDy/')
        return {
          statusCode: 302,
          headers: { location: 'https://www.iesdouyin.com/share/video/7399887766554433221/' },
          buffer: Buffer.alloc(0),
        };
      if (u === 'https://www.iesdouyin.com/share/video/7399887766554433221/')
        return {
          statusCode: 200,
          body:
            '<script>window._ROUTER_DATA = ' +
            JSON.stringify({
              loaderData: {
                page: {
                  videoInfoRes: {
                    item_list: [
                      {
                        desc: '抖音无水印',
                        author: { nickname: '作者' },
                        video: {
                          play_addr: { url_list: ['https://aweme.snssdk.com/aweme/v1/playwm/?video_id=v1'] },
                        },
                      },
                    ],
                  },
                },
              },
            }) +
            '</script>',
        };
      assert.ok(u.includes('/play/'));
      return { statusCode: 200, buffer: mp4 };
    },
  });
  assert.equal(dy.platform, 'douyin');
  assert.equal(dy.author, '作者');

  const bili = await media.extractVideoFromSocialUrl('https://b23.tv/shortBV1', {
    ...baseOpts,
    fetchFn: async (u) => {
      if (u === 'https://b23.tv/shortBV1')
        return {
          statusCode: 302,
          headers: { location: 'https://www.bilibili.com/video/BV1xx411c7mD' },
          buffer: Buffer.alloc(0),
        };
      if (u.includes('web-interface/view'))
        return {
          statusCode: 200,
          body: JSON.stringify({ code: 0, data: { cid: 2, title: 'B站短链', duration: 9, owner: { name: 'UP' } } }),
        };
      if (u.includes('player/playurl'))
        return {
          statusCode: 200,
          body: JSON.stringify({ code: 0, data: { durl: [{ url: 'https://upos.bilivideo.com/b.mp4' }] } }),
        };
      return { statusCode: 200, buffer: mp4 };
    },
  });
  assert.equal(bili.platform, 'bilibili');
  assert.equal(bili.title, 'B站短链');

  const tw = await media.extractVideoFromSocialUrl('https://x.com/u/status/1870001112223334445', {
    ...baseOpts,
    fetchFn: async (u) =>
      u.startsWith('https://api.fxtwitter.com/')
        ? {
            statusCode: 200,
            body: JSON.stringify({
              tweet: {
                text: 'Tweet video',
                author: { name: 'User' },
                media: {
                  videos: [
                    {
                      duration: 6,
                      variants: [
                        { content_type: 'video/mp4', bitrate: 100, url: 'https://video.twimg.com/low.mp4' },
                        { content_type: 'video/mp4', bitrate: 500, url: 'https://video.twimg.com/high.mp4' },
                      ],
                    },
                  ],
                },
              },
            }),
          }
        : { statusCode: 200, buffer: mp4 },
  });
  assert.equal(tw.platform, 'twitter');
  assert.equal(tw.title, 'Tweet video');

  const wbTv = await media.extractVideoFromSocialUrl('https://t.cn/A6wbTvDemo', {
    ...baseOpts,
    maxVideoBytes: 4096,
    fetchFn: async (u, init) => {
      if (u === 'https://t.cn/A6wbTvDemo') {
        return {
          statusCode: 200,
          body: '<html><head><meta http-equiv="refresh" content="0;url=https://weibo.com/tv/show/1034:5119998887776665"></head></html>',
        };
      }
      if (u === 'https://passport.weibo.com/visitor/genvisitor') {
        return {
          statusCode: 200,
          body: 'window.gen_callback && gen_callback({"retcode":20000000,"data":{"tid":"tid_demo"}});',
        };
      }
      if (u.startsWith('https://passport.weibo.com/visitor/visitor?a=incarnate')) {
        return {
          statusCode: 200,
          headers: { 'set-cookie': ['SUB=_2AkDemoSub; Path=/; HttpOnly'] },
          body: 'window.cross_domain && cross_domain({"retcode":20000000,"data":{"sub":"_2AkDemoSub"}});',
        };
      }
      if (u.startsWith('https://weibo.com/tv/api/component?page=')) {
        const hdrs = init.headers as Record<string, string> | undefined;
        assert.match(String(hdrs?.Cookie || ''), /SUB=_2AkDemoSub/);
        return {
          statusCode: 200,
          body: JSON.stringify({
            code: '100000',
            data: {
              Component_Play_Playinfo: {
                title: '微博TV测试视频',
                author: '测试号',
                duration_time: 12,
                urls: {
                  '高清 720P': '//f.video.weibocdn.com/oversize.mp4',
                  '标清 480P': '//f.video.weibocdn.com/compact.mp4',
                },
              },
            },
          }),
        };
      }
      if (u === 'https://f.video.weibocdn.com/oversize.mp4') {
        return { statusCode: 200, buffer: Buffer.alloc(8192, 0x41) };
      }
      return { statusCode: 200, buffer: mp4 };
    },
  });
  assert.equal(wbTv.platform, 'weibo');
  assert.equal(wbTv.title, '微博TV测试视频');
  assert.ok(wbTv.sizeBytes < 4096);

  await assert.rejects(
    media.ssrfSafeRequest('https://public.example.org/watch', {
      lookupFn,
      fetchFn: async () => ({
        statusCode: 302,
        headers: { location: 'https://login.example.org/auth' },
      }),
    }),
    { code: 'SSRF_BLOCKED' },
  );
});
