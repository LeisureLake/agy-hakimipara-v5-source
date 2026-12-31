import test from 'node:test';
import assert from 'node:assert/strict';
import { createGraphCardSelector } from '../.runtime-ts/src/v5/memory-graph-cards.js';

test('card cooldown expires on turn eight and is evicted with its session clock', () => {
  const selector = createGraphCardSelector();
  const select = (scope, content = 'mountain trip') =>
    selector.select({ scope, query: 'mountain trip', facts: [{ id: 'a', content }] }).ids;
  for (let i = 0; i < 100; i++) select('original', 'zzz');
  const ids = select('original');
  assert.deepEqual(ids, ['a']);
  selector.markDelivered('original', ids);
  for (let i = 1; i < 8; i++) assert.deepEqual(select('original'), []);
  assert.deepEqual(select('original'), ids);
  selector.markDelivered('original', ids);
  for (let i = 0; i < 1023; i++) select('other' + i, 'zzz');
  assert.deepEqual(select('original'), []);
  for (let i = 0; i < 1024; i++) select('new' + i, 'zzz');
  assert.deepEqual(select('original'), ids);
});
