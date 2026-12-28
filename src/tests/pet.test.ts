import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import * as settings from '../sidecars/pet/lib/settings.mjs';
import * as quota from '../sidecars/pet/lib/quota.mjs';
import * as paths from '../sidecars/pet/lib/paths.mjs';
import * as director from '../sidecars/pet/lib/director.mjs';
import * as fallback from '../sidecars/pet/lib/fallback.mjs';

const baseline = (name: string) =>
  import(pathToFileURL(resolve('compat/sidecars/pet/lib', name + '.mjs')).href);

test('pet settings V1, V2, V3 and BOM JSON produce identical snapshots and reopen in v4', async () => {
  const old: typeof settings = await baseline('settings');
  const dir = mkdtempSync(join(tmpdir(), 'pet-v5-'));
  for (const version of [undefined, 1, 2, 3]) {
    const file = join(dir, 'pet.json');
    const initial =
      '\uFEFF' +
      JSON.stringify({
        version,
        language: 'zhs',
        position: { x: 1.5, y: -1, dock: 'left' },
        desktopDisplay: 3,
        quota: { lowAt: 0.4 },
        ai: { model: 'custom', contextLevel: 'snippets', minIntervalMin: 10, maxPerDay: 24 },
      });
    writeFileSync(file, initial);
    const a = new old.SettingsStore(file),
      b = new settings.SettingsStore(file);
    assert.deepEqual(a.value, b.value);
    assert.equal(readFileSync(file, 'utf8'), initial);
    const patch = {
      muted: true,
      ai: { models: [' X ', 'X', 'Y'], maxPerDay: 201 },
      position: { x: 0.37, y: 0.8, dock: 'right' },
    };
    a.patch(patch);
    const saved = readFileSync(file, 'utf8');
    b.patch(patch);
    assert.equal(readFileSync(file, 'utf8'), saved);
    assert.deepEqual(new old.SettingsStore(file).value, b.value);
  }
});

test('desktop art paths use a redirected data root and retain strict lookup priority', async () => {
  const old: typeof paths = await baseline('paths');
  const home = mkdtempSync(join(tmpdir(), 'pet-redirect-')),
    gemini = join(home, '.gemini'),
    data = join(home, 'data');
  mkdirSync(gemini);
  writeFileSync(join(gemini, 'agy-hakimipara-datadir.json'), JSON.stringify({ dataDir: data }));
  const env = { QQ_CAT_SIDECAR_MODE: '1', QQ_CAT_DATA_DIR: join(gemini, 'agy-hakimipara') };
  const hp = paths.hagemiPaths(env, home);
  assert.equal(hp.qqCatDataDir, data);
  assert.equal(hp.artInstallDir, old.hagemiPaths(env, home).artInstallDir);
  mkdirSync(hp.artInstallDir, { recursive: true });
  writeFileSync(join(hp.artInstallDir, 'idle.webp'), 'fake');
  const options = { home, env, strictStateOnly: true };
  for (const file of ['idle.webp', 'missing.webp', 'winter/idle.webp']) {
    const before = old.resolveCrossPetArtFile(file, options);
    assert.deepEqual(paths.resolveCrossPetArtFile(file, options), before);
    assert.deepEqual(await paths.resolveCrossPetArtFileAsync(file, options), before);
  }
});

test('pet quota changes, model selection and exhausted state match v4', async () => {
  const q: typeof quota = await baseline('quota');
  const d: typeof director = await baseline('director');
  const f: typeof fallback = await baseline('fallback');
  const now = 1700000000000;
  let previous = null;
  for (const remainingFraction of [1, 0.25, 0.1, 0, 0.5, NaN]) {
    const response = {
      groups: [
        {
          displayName: 'Gemini',
          buckets: [
            { bucketId: 'x-5h', remainingFraction, resetTime: new Date(now + 60000).toISOString() },
          ],
        },
      ],
    };
    const buckets = quota.parseQuota(response, now);
    assert.deepEqual(buckets, q.parseQuota(response, now));
    const current = quota.summarize(buckets, 'Gemini', {}, now);
    assert.deepEqual(current, q.summarize(buckets, 'Gemini', {}, now));
    assert.deepEqual(quota.quotaEvents(previous, current), q.quotaEvents(previous, current));
    const facts = { waiting: false, running: 1, subagents: 0, idleMs: 0, quietMs: 40000 };
    assert.equal(director.chooseState(facts, current), d.chooseState(facts, current));
    previous = current;
  }
  const models = [
    { label: 'Gemini Flash', id: '1' },
    { label: 'Gemini Pro', id: '2' },
  ];
  const cooldowns = new Map([['1', { until: now + 500 }]]);
  assert.deepEqual(
    fallback.candidateModels(models, models, cooldowns, now),
    f.candidateModels(models, models, cooldowns, now),
  );
});
