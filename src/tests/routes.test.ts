import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import * as image from '../core/routes/image-response.js';
import {
  notifySessionUnreadAdvancement,
  waitForSessionActivityOrBudget,
} from '../core/routes/http-abort-and-error-helpers.js';

test('synchronous HTTP cancellation disposes the subscription and does not schedule a stale wake', async () => {
  const state = {};
  let disposed = 0,
    slept = 0;
  await waitForSessionActivityOrBudget(state, 500, {
    registerAbortWake(wake) {
      wake();
      return () => {
        disposed++;
      };
    },
    async sleepFn() {
      slept++;
    },
  });
  notifySessionUnreadAdvancement(state);
  assert.equal(disposed, 1);
  assert.equal(slept, 0);
  await assert.rejects(
    waitForSessionActivityOrBudget(state, 500, {
      registerAbortWake() {
        throw Error('gone');
      },
    }),
    /gone/,
  );
});
test('image JSON chunk and inline boundaries retain byte-for-byte responses', async () => {
  const old: typeof image = await import(
    pathToFileURL(resolve('compat/src/routes/image-response.js')).href
  );
  for (const size of [0, 192 * 1024, 192 * 1024 + 1, 255 * 1024, 255 * 1024 + 1]) {
    const buffer = Buffer.alloc(size, 97);
    for (const chunk of ['', '0', '1', '-1', '2']) {
      function run(api: typeof image) {
        const sent: unknown[] = [];
        api.sendChunkableImageJson({
          url: new URL('http://localhost/?chunk=' + chunk),
          mimeType: 'image/png',
          buffer,
          id: 'test',
          sendJson: (body, status) => sent.push([body, status]),
        });
        return sent;
      }
      assert.deepEqual(run(image), run(old));
    }
  }
});
