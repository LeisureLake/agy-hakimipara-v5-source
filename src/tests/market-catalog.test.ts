import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { tmpdir } from 'node:os';
import { mkdtempSync, rmSync, readdirSync } from 'node:fs';

type Watch = typeof import('../market-catalog/src/live-keyword-watch/index.mjs').default;
type Doctor = typeof import('../market-catalog/src/ops-ping-doctor/index.mjs').default;
type Notes = typeof import('../market-catalog/src/overview-quick-notes/index.mjs').default;
type Fortune = typeof import('../market-catalog/src/persona-fortune/index.mjs').default;
type Composer = typeof import('../market-catalog/src/fluidsynth-composer/index.mjs').default;
type Archive = typeof import('../market-catalog/src/fluidsynth-composer/unzip.mjs');
type Renderer = typeof import('../market-catalog/src/fluidsynth-composer/renderer.mjs');
type Engine = typeof import('../market-catalog/src/fluidsynth-composer/midi-engine.mjs');
function catalog(old: boolean, relative: string) {
  const src = old
    ? pathToFileURL(join('compat', 'market-catalog', 'src', relative))
    : new URL('../market-catalog/src/' + relative, import.meta.url);
  return src.href;
}
test('Catalog commands retain per-session memory, limits, aliases and preview settings', async () => {
  async function snapshot(old: boolean) {
    const watch: Watch = (await import(catalog(old, 'live-keyword-watch/index.mjs'))).default;
    const doctor: Doctor = (await import(catalog(old, 'ops-ping-doctor/index.mjs'))).default;
    const notes: Notes = (await import(catalog(old, 'overview-quick-notes/index.mjs'))).default;
    const fortune: Fortune = (await import(catalog(old, 'persona-fortune/index.mjs'))).default;
    const sessionKey = 'qq:group:12345';
    const memo = (args: string, key = sessionKey) =>
      notes.commands['/memo']({ sessionKey: key, args, config: { maxNotes: 2, prefix: 'note' } });
    for (let n = 0; n < 8; n++)
      await watch.hooks.onMessage({
        sessionKey,
        text: 'TeSt ' + n,
        config: { keywords: 'Hello, Test', maxRecords: 5 },
      });
    const args = { sessionKey, userId: 10, config: { tone: 'tsundere' } };
    return [
      await watch.commands['/watchhits'](),
      await doctor.commands['/ping']({ sessionKey, config: { showSession: false, prefix: '诊断' } }),
      await doctor.actions.preview.run({ config: { prefix: '预览' } }),
      await memo('one'),
      await memo('two'),
      await memo('three'),
      await memo('查看'),
      await memo('list', 'qq:private:98765'),
      await memo('clear'),
      await memo('list'),
      await notes.actions.summary.run({ config: { maxNotes: 2 } }),
      await fortune.commands['/fortune'](args),
      await fortune.commands['/今日运势'](args),
    ];
  }
  assert.deepEqual(await snapshot(false), await snapshot(true));
});
test('Composer preserves owner gates and validates metadata and invalid archives offline', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'catalog-guards-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  async function snapshot(old: boolean) {
    const composer: Composer = (await import(catalog(old, 'fluidsynth-composer/index.mjs'))).default;
    const renderer: Renderer = await import(catalog(old, 'fluidsynth-composer/renderer.mjs'));
    const engine: Engine = await import(catalog(old, 'fluidsynth-composer/midi-engine.mjs'));
    const archive: Archive = await import(catalog(old, 'fluidsynth-composer/unzip.mjs'));
    const config = { runtimeDir: dir, ownerOnly: true, ownerQQ: '11111' };
    const sessionKey = 'qq:group:12345';
    const submit = (owner: boolean) =>
      composer.actions.composeScore.run({ config, payload: { sessionKey, isOwner: owner, score: '{}' } });
    await composer.hooks.onMessage({ config, sessionKey, userId: '22222', text: '编曲', isOwner: false });
    const denied = await submit(false);
    assert.equal(denied.code, 'forbidden_not_owner');
    assert.throws(() => archive.extractZipBuffer(Buffer.alloc(1), dir), /ZIP/);
    assert.throws(() => engine.parseScorePayload('[]'), /JSON/);
    return [
      denied,
      await submit(true),
      engine.sanitizeTrackSlug('  test / 轨道   '),
      engine.resolveInstrumentProgram('unknown'),
      renderer.parseSessionTarget(sessionKey),
      renderer.parseSessionTarget('other:key'),
      renderer.isAllowedOneBotUrl('https://example.org/'),
      renderer.isAllowedOneBotUrl('http://localhost:3000/'),
    ];
  }
  assert.deepEqual(await snapshot(false), await snapshot(true));
  assert.deepEqual(readdirSync(dir), []);
});
