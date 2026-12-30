import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import { extractVideoFromSocialUrl as current } from '../.runtime-ts/src/social-video-extractor.js';
import { evaluateCachedEntryHit } from '../.runtime-ts/src/v5/video-cache.js';

const oldFile = path.resolve('compat/src/social-video-extractor.js');
const bytes = fs.readFileSync(oldFile);
const hash = createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex');
assert.equal(hash, 'c0d3d40db270436fca6959689e6b2d00c618d3ec', 'v4.9.10 public media implementation');
const { extractVideoFromSocialUrl: original } = await import(pathToFileURL(oldFile).href);
const page = 'https://example.org/watch';
const post = 'https://weibo.com/123456/Public42';
const stream = 'https://cdn.example.org/clip.mp4';
const video = Buffer.concat([Buffer.from('0000ftypisom0000'), Buffer.alloc(560, 6)]);
const html = '<html><title>sample</title><body>public clip</body></html>';
const status = { text: 'public', page_info: { media_info: { duration: 4, mp4_720p_mp4: stream } } };
function fixture(t) {
  const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'media-behavior-'));
  t.after(() => fs.rmSync(stateDir, { recursive: true, force: true }));
  return {
    stateDir,
    lookupFn: async () => [{ address: '93.184.216.34', family: 4 }],
    fetchFn: async () => ({ statusCode: 200, buffer: Buffer.from(html) }),
    maxVideoBytes: 4096,
    maxDurationSec: 10,
    probeDurationFn: async () => 4,
  };
}

test('v4.9.10 and standalone share the public fallback callback contract and cache', async t => {
  for (const extract of [original, current]) {
    const opts = fixture(t);
    let calls = 0;
    opts.ytDlpFallbackFn = async (url, file, limit, cap) => {
      calls++;
      assert.deepEqual([url, limit, cap], [page, 4096, 10]);
      fs.writeFileSync(file, video);
      return true;
    };
    const record = await extract(page, opts);
    assert.equal(record.platform, 'yt-dlp');
    assert.deepEqual(fs.readFileSync(record.filePath), video);
    assert.equal(record.durationSec, 4);
    assert.equal((await extract(page, opts)).cached, true);
    assert.equal(calls, 1);
  }
});

test('v4.9.10 and standalone both parse a public Weibo detail page when mobile JSON lacks media', async t => {
  for (const extract of [original, current]) {
    const calls = [];
    const data = await extract(post, {
      ...fixture(t), allowYtDlpFallback: false,
      fetchFn: async url => {
        calls.push(url);
        if (url === stream) return { statusCode: 200, buffer: video };
        const body = url.includes('statuses/show')
          ? JSON.stringify({ ok: 1, data: { text: 'public' } })
          : '<script>$render_data = ' + JSON.stringify([{ status }]) + '[0] || {};</script>';
        return { statusCode: 200, buffer: Buffer.from(body) };
      },
    });
    assert.equal(data.platform, 'weibo');
    assert.deepEqual(calls, ['https://m.weibo.cn/statuses/show?id=Public42', 'https://m.weibo.cn/detail/Public42', stream]);
  }
});

test('public desktop metadata is tried only after both incomplete public mobile representations', async t => {
  const calls = [];
  const data = await current(post, {
    ...fixture(t), fetchFn: async url => {
      calls.push(url);
      if (url === stream) return { statusCode: 200, buffer: video };
      if (url.includes('/ajax/')) return { statusCode: 200, body: JSON.stringify(status) };
      if (url.includes('/detail/')) return { statusCode: 200, body: html };
      return { statusCode: 200, body: JSON.stringify({ ok: 1, data: { text: 'public' } }) };
    },
  });
  assert.equal(data.platform, 'weibo');
  assert.equal(calls.length, 4);
  assert.equal(calls[2], 'https://weibo.com/ajax/statuses/show?id=Public42');
});

test('denied or restricted content and opt-out never reach a fallback', async t => {
  for (const [url, statusCode, body] of [
    [post, 403, ''], [post, 200, '{"ok":0}'], [post, 200, '{"ok":1,"data":{"is_pay":1}}'],
    [post, 200, '{"ok":1,"data":{"page_info":{"media_info":{"is_drm":true}}}}'],
    [page, 401, ''], [page, 200, '<html>login required</html>'], [page, 200, html],
  ]) {
    let calls = 0;
    let fallback = 0;
    await assert.rejects(current(url, {
      ...fixture(t), allowYtDlpFallback: body !== html,
      fetchFn: async () => { calls++; return { statusCode, body }; },
      ytDlpFallbackFn: () => { fallback++; return false; },
    }));
    assert.deepEqual([calls, fallback], [1, 0]);
  }
});

test('fallback validates size, duration, file type and abort before publishing', async t => {
  for (const [expectation, data, duration] of [
    [{ code: 'VIDEO_TOO_LARGE' }, Buffer.alloc(4097), 4],
    [{ code: 'VIDEO_TOO_LONG' }, video, 11],
    [{ code: 'VIDEO_DURATION_UNVERIFIED' }, video, 0],
    [/未能从该链接/, Buffer.from(html), 4],
    [{ name: 'AbortError' }, video, -1],
  ]) {
    const ctrl = new AbortController();
    const opts = fixture(t);
    await assert.rejects(current(page, {
      ...opts, signal: ctrl.signal,
      probeDurationFn: async () => duration,
      ytDlpFallbackFn: async (_, file) => {
        fs.writeFileSync(file, data);
        if (duration < 0) ctrl.abort();
        return true;
      },
    }), expectation);
    assert.deepEqual(fs.readdirSync(path.join(opts.stateDir, 'media-cache/extracted-videos')), []);
  }
});

test('cache distinguishes watched notes, forced replay, staged forwards and expired files', t => {
  const filePath = path.join(fixture(t).stateDir, 'clip.mp4');
  fs.writeFileSync(filePath, video);
  const entry = { filePath, noteExpiresAt: 2000, fileExpiresAt: 1500, watchCount: 1, messageRefs: ['key#fwd_1'] };
  const opts = { entry, videoKey: 'clip', nowMs: 1000 };
  assert.equal(evaluateCachedEntryHit(opts).mode, 'cached-watched');
  assert.equal(evaluateCachedEntryHit({ ...opts, messageId: 'fwd_1' }).mode, 'native');
  assert.equal(evaluateCachedEntryHit({ ...opts, forceRewatch: true }).watchCount, 3);
  assert.equal(evaluateCachedEntryHit({ ...opts, nowMs: 1600 }).fileCached, false);
  assert.equal(evaluateCachedEntryHit({ ...opts, nowMs: 1600, forceRewatch: true }), null);
  assert.equal(evaluateCachedEntryHit({ ...opts, targetMaxBytes: 2, forceRewatch: true }), null);
});
