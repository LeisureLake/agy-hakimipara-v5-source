import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, truncate, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32, deflateSync, inflateSync } from 'node:zlib';
import { normalizeLocalExtensionInput } from '../.runtime-ts/src/v5/extension-package.js';
import { handleExtensionMarket } from '../.runtime-ts/src/v5/extension-market-routes.js';
import { mimeFromBuffer, getImageDimensions } from '../.runtime-ts/src/v5/media-formats.js';
import { shrinkPngInPureNode } from '../.runtime-ts/src/v5/image-decode.js';
import { resolveTurnImageCallerContext } from '../.runtime-ts/src/v5/imagegen-policy.js';
import { extractSafeSentencePrefix } from '../.runtime-ts/src/v5/fast-envelope.js';
import { filterAndRankMusicCandidates, scoreMusicCandidateRelevance } from '../.runtime-ts/src/v5/ncm-library.js';

test('local extension limits reject sparse oversized files before package loading', async t => {
  const root = await mkdtemp(join(tmpdir(), 'market-v581-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  for (const [name, limit, error] of [['oversize.zip', 20, /20MB/], ['oversize.js', 50, /脚本文件体积超过上限/]]) {
    const localPath = join(root, name);
    await writeFile(localPath, '');
    await truncate(localPath, limit * 1024 * 1024 + 1);
    assert.throws(() => normalizeLocalExtensionInput({ localPath }), error);
  }
  assert.throws(() => normalizeLocalExtensionInput({ localPath: join(root, 'missing.js') }), /找不到本地路径/);
});

test('market dispatch matches full path and verb, checks availability first', async () => {
  const results = [];
  const request = {
    req: { method: 'GET' },
    url: { pathname: '/api/extensions/market/progress' },
    sendJson: (value, code = 200) => results.push([code, value.progress]),
    extensionMarket: { getProgress: () => 42 },
  };
  await handleExtensionMarket(request);
  await handleExtensionMarket({ ...request, req: { method: 'POST' } });
  await handleExtensionMarket({ ...request, url: { pathname: request.url.pathname + '/' } });
  await handleExtensionMarket({ ...request, extensionMarket: null });
  assert.deepEqual(results, [[200, 42], [404, undefined], [404, undefined], [503, undefined]]);
});

function chunk(type, bytes) {
  const packet = Buffer.alloc(bytes.length + 12);
  packet.writeUInt32BE(bytes.length);
  packet.write(type, 4);
  bytes.copy(packet, 8);
  packet.writeUInt32BE(crc32(packet.subarray(4, -4)), packet.length - 4);
  return packet;
}

test('RGBA crops retain exact pixel channels after None, Sub, Up and Paeth filters', () => {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(2);
  ihdr.writeUInt32BE(4, 4);
  ihdr.set([8, 6], 8);
  const rows = Buffer.from([
    0, 1, 2, 3, 4, 101, 102, 103, 104,
    1, 1, 2, 3, 4, 10, 10, 10, 10,
    2, 0, 0, 0, 0, 5, 5, 5, 5,
    4, 0, 0, 0, 0, 0, 0, 0, 0,
  ]);
  const png = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
  const result = shrinkPngInPureNode(png, { cropRect: { cropX: 1, cropY: 0, cropW: 1, cropH: 4 } });
  assert.deepEqual(getImageDimensions(result.buffer), { width: 1, height: 4 });
  const start = result.buffer.indexOf('IDAT');
  const length = result.buffer.readUInt32BE(start - 4);
  const rgba = inflateSync(result.buffer.subarray(start + 4, start + 4 + length));
  assert.deepEqual([...rgba], [0,101,102,103,104, 0,11,12,13,14, 0,16,17,18,19, 0,16,17,18,19]);
});

test('GIF versions agree in MIME and dimension readers', () => {
  for (const header of ['GIF87a', 'GIF89a']) {
    const buf = Buffer.alloc(24);
    buf.write(header);
    buf.writeUInt16LE(256, 6);
    buf.writeUInt16LE(19, 8);
    assert.equal(mimeFromBuffer(buf), 'image/gif');
    assert.deepEqual(getImageDimensions(buf), { width: 256, height: 19 });
  }
});

test('image reply picks last matching peer in recent, then unread', () => {
  const args = { sessionKey: 'group:123456', replyToMessageId: 13,
    st: { unread: [{ seq: 13, userId: '12' }], recentMessages: [
      { messageId: '13', userId: '23' }, { seq: 13, userId: '34' }, { seq: 13, userId: '45', isSelf: true },
    ] } };
  assert.equal(resolveTurnImageCallerContext(args).userId, '34');
  args.st.recentMessages = [];
  assert.equal(resolveTurnImageCallerContext(args).userId, '12');
});

test('stream boundaries preserve nested punctuation and numeric ranges', () => {
  const first = '今天的温度是12~18度（真的吗？）没错！';
  assert.equal(extractSafeSentencePrefix(first + '接下来是详细的天气情况'), first);
});

test('batch candidate matching preserves independent relevance and identity', () => {
  const a = { title: 'Blue Apple', artist: 'Test' };
  const b = { title: 'Unrelated', artist: 'Other' };
  assert.ok(scoreMusicCandidateRelevance(a, 'blue apple') > scoreMusicCandidateRelevance(b, 'blue apple'));
  assert.equal(filterAndRankMusicCandidates([b, a], 'blue apple', 1)[0], a);
});
