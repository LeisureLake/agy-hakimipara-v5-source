import assert from 'node:assert/strict';
import { test } from 'node:test';
import { crc32, deflateSync } from 'node:zlib';
import { request } from '../.runtime-ts/src/v5/onebot-requests.js';
import { encodeRgbaToPng, estimatePngOpaqueRatio } from '../.runtime-ts/src/v5/wallpaper-texture-codec.js';
import { decodePngToRgba } from '../.runtime-ts/src/v5/wallpaper-textures.js';

function fakeTransport(reconnect, error) {
  let connected = !reconnect;
  return {
    _connectionEpoch: 1,
    _httpEpoch: 1,
    httpUrl: 'http://example.invalid',
    transportPolicy: { SAFE_HTTP_FALLBACK_READ_ACTIONS: new Set(['get_status']) },
    _pickActionSocket: () => connected ? {} : null,
    async connect() { connected = true; },
    async requestViaWs() { throw error; },
    httpCalls: 0,
    async requestViaHttp() { this.httpCalls++; return 'fallback'; },
  };
}

for (const reconnect of [false, true]) {
  test('OneBot preserves read failover and never replays uncertain writes, reconnect=' + reconnect, async () => {
    const error = new Error('transport interrupted');
    const client = fakeTransport(reconnect, error);
    await assert.rejects(request.call(client, 'send_msg'), e => e === error);
    assert.equal(client.httpCalls, 0);
    assert.equal(await request.call(client, '/get_status'), 'fallback');
    assert.equal(client.httpCalls, 1);
  });

  test('OneBot cancels pending reads on lifecycle changes, reconnect=' + reconnect, async () => {
    for (const code of ['ONEBOT_RECONFIGURED', 'ONEBOT_CLOSED', 'ONEBOT_RESET']) {
      const error = Object.assign(new Error('interrupted'), {code});
      const client = fakeTransport(reconnect, error);
      await assert.rejects(request.call(client, 'get_status'), e => e === error);
      assert.equal(client.httpCalls, 0);
    }
    const client = fakeTransport(reconnect);
    const failure = new Error('late read');
    client.requestViaWs = async () => { client._httpEpoch++; throw failure; };
    await assert.rejects(request.call(client, 'get_status'), e => e === failure);
    assert.equal(client.httpCalls, 0);
  });
}

// Replace the scanline and rebuild IDAT, including its CRC. The first row has no upper neighbours.
function scanlinePng(filter, secondPixel) {
  const source = encodeRgbaToPng(Buffer.alloc(8), 2, 1);
  const compressed = deflateSync(Buffer.from([filter, 20, 30, 40, 80, ...secondPixel]));
  const idat = Buffer.concat([Buffer.from('IDAT'), compressed]);
  const length = Buffer.alloc(4);
  const crc = Buffer.alloc(4);
  length.writeUInt32BE(compressed.length);
  crc.writeUInt32BE(crc32(idat));
  return Buffer.concat([source.subarray(0, 33), length, idat, crc, source.subarray(-12)]);
}

test('all five PNG row filters agree on decoded pixels and alpha coverage', () => {
  const expected = Buffer.from([20, 30, 40, 80, 40, 60, 80, 160]);
  for (const [filter, pixel] of [[40,60,80,160], [20,30,40,80], [40,60,80,160], [30,45,60,120], [20,30,40,80]].entries()) {
    const png = scanlinePng(filter, pixel);
    assert.deepEqual(decodePngToRgba(png), {width: 2, height: 1, rgba: expected});
    assert.equal(estimatePngOpaqueRatio(png), 0.5);
  }
  const invalid = scanlinePng(5, [0,0,0,0]);
  assert.equal(decodePngToRgba(invalid), null);
  assert.equal(estimatePngOpaqueRatio(invalid), 1);
});
