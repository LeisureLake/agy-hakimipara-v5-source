import assert from 'node:assert/strict';
import { test } from 'node:test';
import { searchGoogleWeb, GoogleWebDetectionError } from '../.runtime-ts/src/google-web-detection.js';

import { lensRequestPolicy, searchGoogleLens } from '../.runtime-ts/src/google-lens.js';

const apiKey = 'fixture-only-hidden';
const buffer = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const search = (fetchImpl, overrides) => searchGoogleWeb({ apiKey, buffer, fetchImpl, ...overrides });

test('blocked Google result encodings, private endpoints and credential echoes never reach QQ', async () => {
  let requests = 0;
  const denied = [
    'https://example.org/%2566ixture-only-hidden', 'https://example.org/%255bCQ%253aat%255d',
    'https://example.org/?access_token=private', 'https://@example.org/item',
    'https://example.org/%0d%0aX', 'https://example.org/%E2%80%AEabc',
    'http://0x7f.1/test', 'https://example.internal./x', 'https://example.org../x',
  ];
  const reply = await search(() => {
    requests++;
    return Response.json({ responses: [{ webDetection: {
      webEntities: [{ description: 'fixture-<b>only</b>-hidden' }, { description: '%66ixture-only-hidden' }],
      pagesWithMatchingImages: [...denied.map(url => ({url})), { url:'https://valid.example/test', pageTitle:'visible' }],
    } }] });
  }, {maxResults: 10});
  assert.equal(requests, 1);
  assert.match(reply, /visible/);
  assert.deepEqual(reply.split('\n').filter(x => x.startsWith('http')), ['https://valid.example/test']);
  assert.doesNotMatch(reply, /hidden|fixture|CQ:|private/);
});

test('caller cancellation blocks a pending upload and revokes a late response without exposing errors', async () => {
  const controller = new AbortController();
  let release, observed, cancelled = 0;
  const request = search((_, options) => {
    observed = options.signal;
    return new Promise(resolve => { release = resolve; });
  }, { signal: controller.signal });
  controller.abort(new Error(apiKey));
  await assert.rejects(request, error => error instanceof GoogleWebDetectionError && !error.message.includes(apiKey));
  assert.equal(observed.aborted, true);
  release(new Response(new ReadableStream({ cancel() { cancelled++; } })));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(cancelled, 1);
  let calls = 0;
  await assert.rejects(search(() => { calls++; }, { signal: controller.signal }), GoogleWebDetectionError);
  await assert.rejects(search(() => { calls++; }, { apiKey: 'unsafe\u0000value' }), GoogleWebDetectionError);
  assert.equal(calls, 0);
});

test('Google response byte limits and timeout close stalled streams even if the transport ignores abort', async () => {
  for (const overflow of [false, true]) {
    let cancelled = 0;
    const remote = new ReadableStream({
      start(controller) {
        if (overflow) {
          controller.enqueue(new Uint8Array(2 * 1024 * 1024));
          controller.enqueue(Uint8Array.of(1));
        }
      },
      cancel() { cancelled++; return Promise.reject(new Error(apiKey)); },
    });
    await assert.rejects(search(() => new Response(remote), {timeoutMs: overflow ? 5000 : 30}), overflow ? /过大/ : /超时/);
    assert.equal(cancelled, 1);
  }
});

test('untrusted injected transport errors cannot masquerade as safe Google errors', async () => {
  await assert.rejects(search(() => { throw new GoogleWebDetectionError(apiKey); }), error =>
    error instanceof GoogleWebDetectionError && !error.message.includes(apiKey));
});

test('Lens cancellation is silent, prevents launch and closes a late sandbox once', async () => {
  const controller = new AbortController();
  let launchCount = 0, closeCount = 0;
  const delayed = Promise.withResolvers();
  const options = {
    buffer, signal: controller.signal,
    launch() { launchCount++; return delayed.promise; },
  };
  const task = searchGoogleLens(options);
  controller.abort(new Error(apiKey));
  assert.equal(await task, null);
  assert.equal(await searchGoogleLens(options), null);
  delayed.resolve({ async close() { closeCount++; } });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual([launchCount, closeCount], [1, 1]);
});

test('Lens blocks malformed requests and hides launch exception text even for a provider error', async () => {
  const launch = async () => { throw new GoogleWebDetectionError(apiKey); };
  for (const url of ['malformed', 'https://user@lens.google.com/upload', 'https://lens.google.com/upload/abc']) {
    assert.equal(lensRequestPolicy({ url, method: 'POST' }, 'Document'), 'block');
  }
  await assert.rejects(searchGoogleLens({ buffer, launch }), error =>
    error instanceof GoogleWebDetectionError && !error.message.includes(apiKey));
});
