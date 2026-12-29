import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import { createWallpaperStore, readWallpaperChunk } from '../.runtime-ts/src/v5/routes-wallpaper-routes-services.js';
import { decodePngToRgba } from '../.runtime-ts/src/v5/wallpaper-textures.js';
import { QRUtil } from '../.runtime-ts/src/v5/qr-encoding.js';
import { synthesizeGeminiTts } from '../.runtime-ts/src/v5/tts-platforms.js';

test('concurrent wallpaper chunk reads close on EOF and never return partial content', async t => {
  const root = await mkdtemp(join(tmpdir(), 'wallpaper81-'));
  t.after(() => rm(root, { force: true, recursive: true }));
  const file = join(root, 'fixture.bin');
  await writeFile(file, '0123456789');
  const pieces = await Promise.all([7, 3, 0].map(i => readWallpaperChunk(file, i, 3)));
  assert.deepEqual(pieces.map(v => v.toString()), ['789', '345', '012']);
  await assert.rejects(readWallpaperChunk(file, 7, 4), /截短/);
  await rm(file);
  await assert.rejects(readWallpaperChunk(file, 0, 1), { code: 'ENOENT' });
});

test('wallpaper HTTP adapter preserves partial content, suffix, HEAD, 304 and 416', async t => {
  const root = await mkdtemp(join(tmpdir(), 'range81-'));
  t.after(() => rm(root, { force: true, recursive: true }));
  const file = join(root, 'fixture.bin');
  await writeFile(file, 'abcdefgh');
  const { streamFileWithRange } = createWallpaperStore({ STATE_DIR: root });
  async function receive(headers, method = 'GET') {
    const result = {};
    const served = await streamFileWithRange({ headers, method }, {
      writeHead(status, fields) { Object.assign(result, { status, fields }); },
      end(data) { result.body = data?.toString(); },
    }, file);
    assert.equal(served, true);
    return result;
  }
  const partial = await receive({ range: 'bytes=2-4' });
  assert.equal(partial.status, 206);
  assert.equal(partial.fields['Content-Range'], 'bytes 2-4/8');
  assert.equal(partial.body, 'cde');
  assert.equal((await receive({ range: 'bytes=-3' })).body, 'fgh');
  assert.equal((await receive({ range: 'bytes=8-' })).status, 416);
  assert.equal((await receive({ 'if-none-match': partial.fields.ETag })).status, 304);
  assert.equal((await receive({}, 'HEAD')).body, undefined);
  assert.equal((await receive({})).body, 'abcdefgh');
});

test('16-bit PNG transparency compares the full sample before reducing to the high byte', () => {
  function chunk(tag, data) {
    const buf = Buffer.alloc(12 + data.length);
    buf.writeUInt32BE(data.length);
    buf.write(tag, 4, 'ascii');
    data.copy(buf, 8);
    buf.writeUInt32BE(crc32(buf.subarray(4, -4)), buf.length - 4);
    return buf;
  }
  for (const colorType of [0, 2]) {
    const sample = Buffer.from(colorType === 0 ? 'ab01' : 'ab01cd01ef01', 'hex');
    const ihdr = Buffer.from('00000002000000011000000000', 'hex');
    ihdr[9] = colorType;
    const pixels = Buffer.concat([Buffer.of(0), sample, sample]);
    pixels[pixels.length - 1] = 2;
    const png = Buffer.concat([
      Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', ihdr), chunk('tRNS', sample),
      chunk('IDAT', deflateSync(pixels)), chunk('IEND', Buffer.alloc(0)),
    ]);
    const { rgba } = decodePngToRgba(png);
    assert.equal(rgba[3], 0);
    assert.equal(rgba[7], 255);
    assert.deepEqual(rgba.subarray(0, 3), rgba.subarray(4, 7));
  }
});

test('QR mask score counts dark modules with the first scan', () => {
  let reads = 0;
  const score = QRUtil.getLostPoint({ getModuleCount: () => 2, isDark() { reads++; return true; } });
  assert.equal(score, 103);
  assert.equal(reads, 20);
});

test('Gemini speech preserves last valid step preference over outputs', async () => {
  const audio = n => ({ data: Buffer.alloc(320, n).toString('base64'), type: 'audio' });
  const response = { steps: [{ content: [audio(1)] }, { content: [audio(2), { type: 'text' }] }], outputs: [audio(3)] };
  const result = await synthesizeGeminiTts('测试', { geminiApiKey: 'test-only' }, async () => Response.json(response));
  assert.deepEqual(result.buffer, Buffer.alloc(320, 2));
});
