import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

// Exercise the compiled renderer without launching an interactive Electron window.
const source = readFileSync('.runtime-ts/sidecars/pet/renderer/pet.js', 'utf8');
const createCache = runInNewContext(source + '\ncreatePetArtCache', { HAGEMI: {}, Blob, atob }) as
  (send: (message: { name: string }) => void) => {
    requestArt: (name: string) => Promise<Blob | null>;
    receiveArt: (name: string, data: string | null) => void;
    disposeArt: () => void;
  };
const sent: string[] = [];
const cache = createCache(({ name }) => sent.push(name));
const first = cache.requestArt('idle');
assert.equal(first, cache.requestArt('idle'));
cache.receiveArt('idle', btoa('fixture'));
assert.equal(await (await first)?.text(), 'fixture');
assert.equal(await cache.requestArt('idle'), await first);
const missing = cache.requestArt('missing');
cache.receiveArt('missing', null);
assert.equal(await missing, null);
const invalid = cache.requestArt('invalid');
assert.throws(() => cache.receiveArt('invalid', '!!!'));
assert.equal(await invalid, null);
const pending = cache.requestArt('waiting');
cache.disposeArt();
cache.disposeArt();
assert.equal(await pending, null);
cache.receiveArt('waiting', btoa('late'));
assert.equal(await cache.requestArt('waiting'), null);
assert.equal(await cache.requestArt('idle'), null);
assert.deepEqual(sent, ['idle', 'missing', 'invalid', 'waiting']);
let sends = 0;
const retry = createCache(() => {
  if (++sends === 1) throw new Error('offline');
});
assert.throws(() => retry.requestArt('idle'), /offline/);
const second = retry.requestArt('idle');
retry.receiveArt('idle', btoa('ok'));
assert.equal(await (await second)?.text(), 'ok');
console.log('Pet art cache checks passed');
