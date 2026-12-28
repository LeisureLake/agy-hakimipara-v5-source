import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import * as ui from '../core/routes/console-admin-ui-prefs.js';
import * as guard from '../core/routes/route-guards.js';
const legacy = <T,>(name: string): Promise<T> =>
  import(pathToFileURL(resolve('compat/src/routes', name + '.js')).href);

test('Console settings survive 4.9.10 → 5.0 → 4.9.10 with order, disabled features and drawer defaults', async () => {
  const old = await legacy<typeof ui>('console-admin-ui-prefs');
  const base = old.normalizeUiSidebar({
    mode: 'drawer',
    orderByModule: { daily: ['alpha', 'beta'] },
    expandedByModule: { ops: true, channels: false, behavior: true },
  });
  for (const patch of [
    null,
    {},
    [],
    true,
    {
      activeDrawerModule: 'channels',
      orderByModule: { ops: ['a', 'b', 'a', ' bad/id ', 'd:1'], daily: [] },
      expandedByModule: { ops: null, channels: true, behavior: 7 },
      disabledFeatures: ['qq', 'qq', '  abc ', 'bili'],
      hiddenPlugins: ['a:b', 'new-view'],
    },
    { hiddenViews: Array.from({ length: 75 }, (_, i) => 'v' + i) },
  ]) {
    const actual = ui.normalizeUiSidebar(patch, base);
    assert.deepEqual(actual, old.normalizeUiSidebar(patch, base));
    assert.deepEqual(old.normalizeUiSidebar(JSON.parse(JSON.stringify(actual))), actual);
  }
  for (const patch of [
    { themeVariant: 'google-frosted-dark', theme: 'google-dark' },
    { fileName: ' x\0foo ', cardOpacity: 51.1, refract: 1.65, frost: 1000 },
    null,
  ]) {
    assert.deepEqual(ui.normalizeUiPrefs(patch), old.normalizeUiPrefs(patch));
    assert.deepEqual(ui.normalizeUiOptics(patch), old.normalizeUiOptics(patch));
  }
});

test('Custom console wallpaper can be replaced and read back in both versions', async (t) => {
  const old = await legacy<typeof ui>('console-admin-ui-prefs');
  const dir = mkdtempSync(join(tmpdir(), 'ui-compat-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const [index, api] of [old, ui].entries()) {
    const data = Buffer.from('GIF89a' + index);
    const filename = join(dir, 'ui-custom-bg.gif');
    api.atomicWriteBinaryFile(filename, data);
    assert.deepEqual(ui.findPersistedUiBgFile(dir), old.findPersistedUiBgFile(dir));
    assert.deepEqual(readFileSync(filename), data);
    assert.deepEqual(ui.sniffUiBgMagic(data), old.sniffUiBgMagic(data));
  }
});

test('Extension voice delivery tickets are compatible and expire on the same boundary', async () => {
  const old = await legacy<typeof guard>('route-guards');
  const opts = {
    hmacKey: Buffer.alloc(32, 4),
    nowMs: 9000,
    sessionKey: 'group:42',
    extensionId: 'example',
    ttlMs: 15000,
  };
  for (const api of [old, guard]) {
    const { ticket, expiresAt } = api.createExtensionVoiceDeliveryTicket(opts);
    for (const nowMs of [expiresAt - 1, expiresAt]) {
      const input = { ...opts, nowMs, consume: false, requestedKey: opts.sessionKey };
      const check = guard.verifyExtensionVoiceDeliveryTicket(ticket, input);
      assert.deepEqual(check, old.verifyExtensionVoiceDeliveryTicket(ticket, input));
      assert.equal(check.ok, nowMs < expiresAt);
    }
  }
  for (const prefix of [
    'OggS',
    'RIFF1234WAVE',
    'fLaC',
    '#!SILK_V3',
    'ID3',
    '#!AMR',
    'abcdftyp',
    'not audio',
  ]) {
    const bytes = Buffer.from(prefix + '0'.repeat(24));
    assert.equal(guard.detectSafeAudioExtension(bytes), old.detectSafeAudioExtension(bytes));
  }
});
