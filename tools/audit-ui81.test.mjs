import test from 'node:test';
import { readFileSync } from 'node:fs';
import { runInContext, runInNewContext } from 'node:vm';
import assert from 'node:assert/strict';

function view(name, globals) {
  const url = new URL(`../.runtime-ts/public/views/${name}.js`, import.meta.url);
  const context = { window: {}, ...globals };
  runInNewContext(readFileSync(url, 'utf8'), context, { filename: url.href });
  return context;
}

test('star collisions preserve the original index angle, invisible nodes and pinned position', () => {
  const nodes = ['member', 'fact', 'member'].map(type => ({ type, x: 0, y: 0, radius: 6 }));
  let visits = 0;
  const ui = view('memory-avatars', {
    memStarmapState: { dragNode: nodes[0] },
    isStarmapNodeVisible: node => { visits++; return node.type !== 'fact'; },
  });
  ui.separateStarNodes(nodes, nodes.length);
  assert.equal(visits, nodes.length);
  assert.equal(nodes[0].x, 0);
  assert.equal(nodes[0].y, 0);
  assert.equal(nodes[1].x, 0);
  assert.equal(nodes[1].y, 0);
  const firstPass = (28 - 1) * 0.85;
  const distance = firstPass + (28 - firstPass) * 0.85;
  assert.ok(Math.abs(nodes[2].x - Math.cos(2 * 2.39996) * distance) < 1e-10);
  assert.ok(Math.abs(nodes[2].y - Math.sin(2 * 2.39996) * distance) < 1e-10);
});

test('a superseded star map rejection cannot overwrite a new load or schedule retry', async () => {
  const pending = [];
  const meta = {};
  const ui = view('memory-starmap', {
    document: { getElementById: id => id === 'memStarmapCanvas' ? {} : id === 'memStarmapMetaText' ? meta : null },
    URLSearchParams,
    api: () => new Promise((resolve, reject) => pending.push({ resolve, reject })),
  });
  const map = runInContext('memStarmapState', ui);
  let retries = 0;
  ui.bindMemStarmapCanvasEvents = () => {};
  ui.retryStarLoad = () => retries++;
  const first = ui.loadMemStarmapTab();
  const second = ui.loadMemStarmapTab();
  const loading = meta.textContent;
  pending[0].reject(new Error('stale'));
  await first;
  assert.equal(meta.textContent, loading);
  assert.equal(retries, 0);
  assert.equal(map.inFlight, true);
  pending[1].resolve({ ok: false, error: 'latest' });
  await second;
  assert.match(meta.textContent, /latest/);
  assert.equal(retries, 1);
  assert.equal(map.inFlight, false);
});

test('page transitions stop reading layout after two eligible cards', () => {
  const a = { offsetWidth: 200, offsetHeight: 100 };
  const b = { ...a };
  const panels = [
    { ...a, offsetHeight: 561 },
    { ...a, querySelectorAll: () => ({ length: 111 }) },
    a, b,
    { get offsetWidth() { assert.fail('extra layout read'); } },
  ];
  const ui = view('navigation-motion', { document: { querySelectorAll: () => panels } });
  assert.deepEqual(Array.from(ui.selectOutgoingPanels('overview')), [a, b]);
});
