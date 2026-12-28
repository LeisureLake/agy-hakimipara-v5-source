import test from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import * as current from '../core/vendor/qrcode.js';

type Vendor = typeof current;
const legacy: Vendor = await import(pathToFileURL(resolve('compat/src/vendor/qrcode.js')).href);
type Code = ReturnType<Vendor['qrcode']>;
function matrix(code: Code) {
  const size = code.getModuleCount();
  return Array.from({ length: size }, (_, y) =>
    Array.from({ length: size }, (_, x) => Number(code.isDark(y, x))).join(''),
  );
}
function rendered(code: Code) {
  const draw: (string | number)[][] = [];
  const canvas = {
    fillStyle: '',
    fillRect(x: number, y: number, w: number, h: number) {
      draw.push([canvas.fillStyle, x, y, w, h]);
    },
  };
  code.renderTo2dContext(canvas, 3);
  const gif = code.createDataURL(2, 3);
  assert.equal(Buffer.from(gif.split(',')[1]!, 'base64').subarray(0, 6).toString('ascii'), 'GIF87a');
  return {
    grid: matrix(code),
    gif,
    svg: code.createSvgTag(2, 0, '<&>', '"title"'),
    responsive: code.createSvgTag({
      title: { text: 'display', id: 'title' },
      alt: 'description',
      scalable: true,
    }),
    image: code.createImgTag(1, 2, 'alt'),
    table: code.createTableTag(1, 0),
    ascii: code.createASCII(1, 0),
    asciiLarge: code.createASCII(2),
    draw,
  };
}
test('vendored QR matrix, GIF, SVG, table, text and canvas match 4.9.10 across modes', () => {
  for (const api of [legacy, current]) {
    assert.equal(api.default, api.qrcode);
    assert.equal(api.qrcode.stringToBytes, api.stringToBytes);
  }
  for (const [version, level, mode, input] of [
    [1, 'L', 'Numeric', '12345678901234567890'],
    [0, 'M', 'Alphanumeric', 'ABC-123:DEF+.$%*/'],
    [0, 'Q', 'Byte', 'http://localhost/demo?q=1&v=2'],
    [7, 'H', 'Byte', '\u4e2d\u6587+\u00ff'],
  ] as const) {
    const sample = (api: Vendor) => {
      const code = api.qrcode(version, level);
      code.addData(input, mode);
      code.make();
      return rendered(code);
    };
    assert.deepEqual(sample(current), sample(legacy));
  }
});
test('vendored QR keeps mixed segments, mutable SJIS encoder and validation errors compatible', () => {
  const mapping = Buffer.from([0x53, 0xcb, 0x97, 0x46]).toString('base64');
  const sample = (api: Vendor) => {
    const qr = api.qrcode;
    const encode = qr.createStringToBytes(mapping, 1);
    assert.deepEqual(encode('x\u53cb\u4e00'), [120, 0x97, 0x46, 63]);
    try {
      qr.stringToBytes = encode;
      const code = qr(4, 'H');
      code.addData('123', 'Numeric');
      code.addData('\u53cb\u53cb', 'Kanji');
      code.addData('XYZ', 'Alphanumeric');
      code.addData('!');
      code.make();
      const first = rendered(code);
      code.addData('more');
      code.make();
      return { first, repeated: matrix(code) };
    } finally {
      qr.stringToBytes = api.stringToBytes;
    }
  };
  assert.deepEqual(sample(current), sample(legacy));
  const failures = (api: Vendor) =>
    [
      () => api.qrcode.createStringToBytes(mapping, 2),
      () => api.qrcode(0, 'L').addData('!', 'Unknown'),
      () => api.qrcode(0, 'M').addData('\u53cb', 'Kanji'),
      () => api.qrcode(1, 'M').isDark(-1, 0),
      () => {
        const qr = api.qrcode(1, 'H');
        qr.addData('a'.repeat(100));
        qr.make();
      },
      () => {
        const qr = api.qrcode(0, 'M');
        qr.addData('x', 'Numeric');
        qr.make();
      },
    ].map((fn) => {
      try {
        fn();
      } catch (e) {
        return String(e);
      }
      throw new Error('unexpected QR input acceptance');
    });
  assert.deepEqual(failures(current), failures(legacy));
});
test('vendored QR preserves high version Reed-Solomon block interleaving', () => {
  for (const [version, level] of [
    [10, 'H'],
    [27, 'Q'],
    [40, 'M'],
  ] as const) {
    const sample = (api: Vendor) => {
      const qr = api.default(version, level);
      qr.addData('AB'.repeat(version));
      qr.make();
      return matrix(qr);
    };
    assert.deepEqual(sample(current), sample(legacy));
  }
});
