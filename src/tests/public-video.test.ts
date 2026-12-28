import test from 'node:test';
import assert from 'node:assert/strict';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  readFileSync,
  writeFileSync,
  readdirSync,
  utimesSync,
} from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import {
  extractPublicVideo,
  extractVideoFromSocialUrl,
  ssrfSafeRequest,
  pruneExtractedVideoCache,
  type PublicVideoOptions,
} from '../core/v5/public-video.js';
const lookupFn = async () => [{ address: '93.184.216.34', family: 4 }];
const direct = 'https://media.example.org/clip.mp4';
const page = 'https://public.example.org/watch?p=2';
const clip = Buffer.concat([Buffer.from('0000ftypisom0000'), Buffer.alloc(560, 6)]);
function sample(t: import('node:test').TestContext) {
  const stateDir = mkdtempSync(join(tmpdir(), 'public-videos-'));
  t.after(() => rmSync(stateDir, { recursive: true, force: true }));
  return { stateDir, lookupFn, ffmpegPath: join(stateDir, 'missing', 'ffmpeg') };
}
test('Public media reads 4.9.10 caches in both directions and honors the page key', async (t) => {
  const legacy: { extractVideoFromSocialUrl: typeof extractPublicVideo } = await import(
    pathToFileURL(join('compat', 'src', 'social-video-extractor.js')).href
  );
  const opts = sample(t);
  const calls: string[] = [];
  const input = {
    ...opts,
    fetchFn: async (url: string) => {
      calls.push(url);
      if (url === page)
        return {
          statusCode: 200,
          body:
            '<meta property="og:title" content="A &amp; B"><meta property="og:video" content="' + direct + '">',
        };
      assert.equal(url, direct);
      return { statusCode: 200, buffer: clip };
    },
  };
  const prev = await legacy.extractVideoFromSocialUrl(page, input);
  assert.equal(prev.cached, false);
  assert.deepEqual(await extractPublicVideo(page, input), { ...prev, cached: true });
  const next = await extractPublicVideo(page, { ...input, page: 3 });
  assert.notEqual(next.filePath, prev.filePath);
  assert.equal(next.title, 'A & B');
  assert.deepEqual(await legacy.extractVideoFromSocialUrl(page, { ...input, page: 3 }), { ...next, cached: true });
  assert.deepEqual(calls, [page, direct, page, direct]);
  assert.deepEqual(readFileSync(next.filePath), clip);
});
test('Public link extraction follows page redirects once and stores one copy on simultaneous requests', async (t) => {
  const opts = sample(t);
  const calls: string[] = [];
  const input = {
    ...opts,
    fetchFn: async (raw: RequestInfo | URL, init?: RequestInit) => {
      const url = String(raw);
      assert.equal(init?.redirect, 'manual');
      assert.equal(init?.credentials, 'omit');
      calls.push(url);
      if (url === page) return new Response(null, { status: 302, headers: { location: '/v/landing' } });
      if (url.endsWith('landing'))
        return new Response(
          '<title>Fallback</title><meta content="Video &amp; Audio" property="og:title"><video><source src="../item.webm" type="video/webm"></video>',
        );
      return new Response(new Uint8Array(clip));
    },
    probeDurationFn: async () => 23,
  };
  const [a, b] = await Promise.all([
    extractVideoFromSocialUrl(page, input),
    extractVideoFromSocialUrl(page, input),
  ]);
  assert.deepEqual(calls, [page, 'https://public.example.org/v/landing', 'https://public.example.org/item.webm']);
  assert.equal(a.filePath, b.filePath);
  assert.notEqual(a.cached, b.cached);
  assert.equal(a.title, 'Video & Audio');
});
test('Media size, explicit public resolvers and duration gates retain legacy error codes', async (t) => {
  const opts = sample(t);
  const calls: string[] = [];
  const input: PublicVideoOptions = {
    ...opts,
    maxDurationSec: 25,
    maxVideoBytes: 650,
    resolver: async (_url, p) => {
      assert.equal(p, 2);
      return { title: 'sample', author: 'test', urls: [direct, direct, direct + '?lower=1'] };
    },
    fetchFn: async (url) => {
      calls.push(url);
      return { statusCode: 200, buffer: url === direct ? Buffer.alloc(700) : clip };
    },
    probeDurationFn: async (file) => {
      assert.deepEqual(readFileSync(file), clip);
      return 15;
    },
  };
  const data = await extractPublicVideo(page, input);
  assert.equal(data.durationSec, 15);
  assert.deepEqual(calls, [direct, direct + '?lower=1']);
  await assert.rejects(extractPublicVideo(page, { ...input, maxDurationSec: 12 }), {
    code: 'VIDEO_TOO_LONG',
    title: 'sample',
    author: 'test',
    durationSec: 15,
  });
  assert.equal(calls.length, 2);
  await assert.rejects(extractPublicVideo(page + 'a', { ...input, page: 2, probeDurationFn: async () => 0 }), {
    code: 'VIDEO_DURATION_UNVERIFIED',
  });
  await assert.rejects(extractPublicVideo(page + 'b', { ...input, page: 2, maxVideoBytes: 10 }), {
    code: 'VIDEO_TOO_LARGE',
  });
  const dir = join(opts.stateDir, 'media-cache', 'extracted-videos');
  assert.equal(readdirSync(dir).length, 2);
});
test('Public transport revalidates each redirect before reading bytes and propagates cancellation', async () => {
  let called = 0;
  const fetchFn = async () => {
    called++;
    return { statusCode: 302, headers: { location: 'https://localhost/clip.mp4' } };
  };
  await assert.rejects(ssrfSafeRequest(direct, { fetchFn, lookupFn }), { code: 'SSRF_BLOCKED' });
  assert.equal(called, 1);
  await assert.rejects(ssrfSafeRequest(direct, { fetchFn, lookupFn, signal: AbortSignal.abort() }), {
    name: 'AbortError',
  });
  assert.equal(called, 1);
  await assert.rejects(
    ssrfSafeRequest(direct, { maxBytes: 10, lookupFn, fetchFn: async () => new Response(new Uint8Array(clip)) }),
    { code: 'VIDEO_TOO_LARGE' },
  );
});
test('WebM remains playable when ffmpeg is absent and cache cleanup only removes managed files', async (t) => {
  const opts = sample(t);
  const webm = Buffer.concat([Buffer.from('1a45dfa3', 'hex'), Buffer.alloc(310)]);
  const out = await extractPublicVideo(direct, {
    ...opts,
    fetchFn: async () => ({ statusCode: 200, buffer: webm }),
  });
  assert.equal(out.ext, '.webm');
  assert.deepEqual(readFileSync(out.filePath), webm);
  const dir = join(opts.stateDir, 'media-cache', 'extracted-videos');
  const unrelated = join(dir, 'my-recording.webm');
  writeFileSync(unrelated, 'untouched');
  utimesSync(unrelated, 100, 100);
  const now = Date.now();
  pruneExtractedVideoCache(dir, now + 7 * 3600_000);
  assert.deepEqual(readdirSync(dir), ['my-recording.webm']);
  for (let i = 0; i < 14; i++) {
    const file = join(dir, 'ext_' + String(i).padStart(20, '0') + '.mp4');
    writeFileSync(file, clip);
    utimesSync(file, (now - 15000) / 1000 + i, (now - 15000) / 1000 + i);
  }
  pruneExtractedVideoCache(dir, now);
  assert.equal(readdirSync(dir).length, 13);
  assert.equal(readFileSync(unrelated, 'utf8'), 'untouched');
});

test('The bridge can select a supplied public resolver without loading a site-specific module', async (t) => {
  const opts = sample(t);
  const found: string[] = [];
  const result = await extractVideoFromSocialUrl('https://www.bilibili.com/video/sample?p=4', {
    ...opts,
    resolver: async (url, p) => {
      assert.equal(url.pathname, '/video/sample');
      assert.equal(p, 4);
      return { platform: 'example', urls: [direct], title: 'user supplied' };
    },
    fetchFn: async (raw) => {
      found.push(String(raw));
      return new Response(new Uint8Array(clip));
    },
    probeDurationFn: async () => 10,
  });
  assert.equal(result.platform, 'example');
  assert.equal(result.title, 'user supplied');
  assert.deepEqual(found, [direct]);
});

test('Standalone and full installations select a single video implementation before downloading', async (t) => {
  const opts = sample(t);
  const fixture = join(opts.stateDir, 'isolated-runtime');
  const site = 'https://www.bilibili.com/video/sample';
  mkdirSync(join(fixture, 'v5'), { recursive: true });
  writeFileSync(join(fixture, 'package.json'), JSON.stringify({ type: 'module' }));
  for (const rel of [
    'v5/public-video.js',
    'v5/public-video-request.js',
    'v5/social-video-format.js',
    'safe-fetch.js',
    'system-proxy.js',
    'voice-core.js',
  ]) {
    copyFileSync(new URL('../core/' + rel, import.meta.url), join(fixture, rel));
  }
  const entry = pathToFileURL(join(fixture, 'v5', 'public-video.js')).href;
  const standalone: typeof import('../core/v5/public-video.js') = await import(entry);
  const requests: string[] = [];
  const options = {
    ...opts,
    fetchFn: async (raw: RequestInfo | URL) => {
      const url = String(raw);
      requests.push(url);
      if (url === site)
        return new Response('<meta property="og:video" content="' + direct + '"><title>Open video</title>');
      assert.equal(url, direct);
      return new Response(new Uint8Array(clip));
    },
    probeDurationFn: async () => 10,
  };
  const open = await standalone.extractVideoFromSocialUrl(site, options);
  assert.equal(open.platform, 'web');
  assert.equal(open.title, 'Open video');
  assert.deepEqual(requests, [site, direct]);
  requests.length = 0;

  // A stub in the same relative position as the full installation records dispatch without network access.
  writeFileSync(
    join(fixture, 'social-video-extractor.js'),
    [
      'let calls=0;',
      'export async function extractVideoFromSocialUrl(input){',
      ' if(input.endsWith("/failure"))throw new Error("adapter failure");',
      ' return {platform:"legacy",title:input,cacheKey:String(++calls)};',
      '}',
    ].join('\n'),
  );
  const full: typeof import('../core/v5/public-video.js') = await import(entry + '?full');
  const delegated = await full.extractVideoFromSocialUrl(site, options);
  assert.equal(delegated.platform, 'legacy');
  assert.equal(delegated.title, site);
  assert.equal(delegated.cacheKey, '1');
  await assert.rejects(full.extractVideoFromSocialUrl(site + '/failure', options), /adapter failure/);
  assert.deepEqual(requests, []);
  const explicit = await full.extractVideoFromSocialUrl(site + '/open', {
    ...options,
    resolver: async () => ({ platform: 'supplied', urls: [direct] }),
  });
  assert.equal(explicit.platform, 'supplied');
  assert.deepEqual(requests, [direct]);
});
