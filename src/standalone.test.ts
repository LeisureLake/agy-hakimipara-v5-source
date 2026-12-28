import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve, dirname, join, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const root = resolve('.runtime-ts');
const dir = mkdtempSync(join(tmpdir(), 'standalone-'));
after(() => rmSync(dir, { recursive: true, force: true }));
process.env.QQ_CAT_DATA_DIR = dir;
delete process.env.AZURE_SPEECH_KEY;
delete process.env.AZURE_SPEECH_REGION;
delete process.env.ANTIGRAVITY_LS_ADDRESS;
delete process.env.ANTIGRAVITY_CSRF_TOKEN;
const load = (file: string) => import(pathToFileURL(resolve(root, file)).href);
const report: {
  rewritten: string[];
  additions: string[];
  omitted: string[];
  auxiliaryScripts: string[];
  migratedEntries: string[];
} = JSON.parse(readFileSync('dist/standalone.json', 'utf8'));

test('standalone has no legacy entries or unresolved static module imports', () => {
  assert.deepEqual(report.omitted, []);
  assert.equal(report.rewritten.length, 420);
  assert.equal(report.migratedEntries.length, 6);
  for (const file of report.migratedEntries) assert.ok(report.rewritten.includes(file), file);
  assert.equal(report.auxiliaryScripts.length, 51);
  const missing: string[] = [];
  for (const file of [...report.rewritten, ...report.additions, ...report.auxiliaryScripts]) {
    const source = ts.createSourceFile(
      file,
      readFileSync(resolve(root, file), 'utf8'),
      ts.ScriptTarget.Latest,
      false,
      ts.ScriptKind.JS,
    );
    for (const stmt of source.statements) {
      if (!ts.isImportDeclaration(stmt) && !ts.isExportDeclaration(stmt)) continue;
      const spec = stmt.moduleSpecifier;
      if (!spec || !ts.isStringLiteral(spec) || !spec.text.startsWith('.')) continue;
      const target = resolve(root, dirname(file), spec.text.split(/[?#]/)[0]!);
      if (!target.startsWith(root + sep) || !existsSync(target))
        missing.push(file + ' -> ' + spec.text);
    }
  }
  assert.deepEqual(missing, []);
});

test('standalone bridge links before data initialization and transport startup', () => {
  const scratch = mkdtempSync(join(dir, 'bridge-'));
  const out = execFileSync(process.execPath, ['src/bridge.js', '--check-imports'], {
    cwd: root,
    env: { ...process.env, QQ_CAT_DATA_DIR: scratch },
    encoding: 'utf8',
    timeout: 15000,
  });
  assert.match(out, /Bridge imports OK/);
  assert.equal(existsSync(join(scratch, 'config.json')), false);
});

test('isolated AGY inspects historical metadata and syncs allowlisted credentials safely', async () => {
  const api: typeof import('./core/agy-client.js') = await load('src/agy-client.js');
  const isoHome = mkdtempSync(join(dir, 'iso-home-'));
  const srcHome = mkdtempSync(join(dir, 'src-home-'));
  mkdirSync(join(isoHome, '.gemini'), { recursive: true });
  const metadata = join(isoHome, '.gemini', '.hakimi-isolation-sync.json');
  const old = '{"syncedAt":1712345678123,"unknown":true}';
  writeFileSync(metadata, old);
  const info = api.inspectBotAgyHomeCredentials(isoHome);
  assert.equal(info.requiresInteractiveLogin, true);
  assert.equal(info.hasCredentials, false);
  assert.equal(info.lastSyncedAt, 1712345678123);
  assert.equal(readFileSync(metadata, 'utf8'), old);
  assert.equal(api.syncBotAgyHomeCredentials({ sourceHomeDir: srcHome, targetHomeDir: srcHome }).ok, false);
  mkdirSync(join(srcHome, '.gemini'), { recursive: true });
  writeFileSync(join(srcHome, '.gemini', 'oauth_creds.json'), '{"scope":"openid"}');
  const synced = api.syncBotAgyHomeCredentials({
    sourceHomeDir: srcHome,
    targetHomeDir: isoHome,
    dataDir: dir,
  });
  assert.equal(synced.ok, true);
  assert.equal(synced.hasCredentials, true);
  assert.equal(typeof api.buildIsolatedAgyLoginCommand, 'function');
});

test('desktop client and pet load offline without implicit discovery', async () => {
  const client: typeof import('./core/client-ls-runner.js') = await load('src/client-ls-runner.js');
  client.setClientLsHost(null);
  assert.equal(await client.discoverClientLanguageServer({}), null);
  const pet: typeof import('./sidecars/pet/lib/host-client.mjs') = await load(
    'sidecars/pet/lib/host-client.mjs',
  );
  assert.equal(pet.fromHost({}), null);
});

test('wechat mock driver launches from standalone package', () => {
  const out = execFileSync(
    process.execPath,
    ['sidecars/wechat-bridge/bridge.mjs', '--mode', 'mock', '--check-env'],
    { cwd: root, encoding: 'utf8', timeout: 10000 },
  );
  assert.equal(JSON.parse(out).nativeReady, true);
  for (const name of ['win-uia.ps1', 'mac-ax.applescript'])
    assert.ok(existsSync(join(root, 'sidecars/wechat-bridge', name)));
});

test('public video metadata and speech callback work without legacy engines', async () => {
  const video: typeof import('./core/v5/public-video.js') = await load('src/v5/public-video.js');
  assert.deepEqual(
    video.parsePublicMediaHtml('<video src="/a.mp4">', 'https://example.org/')?.urls,
    ['https://example.org/a.mp4'],
  );
  const speech: typeof import('./core/v5/tts-core.js') = await load('src/v5/tts-core.js');
  const audio = Buffer.from('RIFF\x04\x00\x00\x00WAVE');
  const request = {
    text: '你好',
    cacheDir: join(dir, 'voice'),
    config: { engine: 'edge', fallbackToSystem: false },
  };
  await assert.rejects(speech.synthesizeSpeech(request), /edgeProvider/);
  const result = await speech.synthesizeSpeech({
    ...request,
    edgeProvider: async () => audio,
  });
  assert.deepEqual(readFileSync(result.filePath), audio);
});

test('SQLite WAL backup survives a standalone upgrade and restores the 4.9.10 search index', async () => {
  const { DatabaseSync, backup } = await import('node:sqlite');
  const file = 'src/memory/schema-and-migrations.js';
  type Schema = typeof import('./core/memory/schema-and-migrations.js');
  const old: Schema = await import(pathToFileURL(resolve('compat', file)).href);
  const next: Schema = await load(file);
  const live = join(dir, 'memory.sqlite');
  const snapshot = join(dir, 'before-upgrade.sqlite');

  async function reopen(path: string, version: Schema, check: (db: InstanceType<typeof DatabaseSync>) => void | Promise<void>) {
    const db = new DatabaseSync(path);
    try {
      version.initSqliteMemorySchema(db);
      await check(db);
      assert.equal(db.prepare('PRAGMA integrity_check').get()?.integrity_check, 'ok');
      assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
    } finally {
      db.close();
    }
  }

  function verify(db: InstanceType<typeof DatabaseSync>, expected: string[]) {
    const events = db.prepare('SELECT text FROM raw_events ORDER BY id').all();
    const hits = db.prepare("SELECT text FROM raw_events_fts WHERE raw_events_fts MATCH 'trip' ORDER BY rowid").all();
    assert.deepEqual(events.map(row => row.text), expected);
    assert.deepEqual(hits.map(row => row.text), expected);
  }

  await reopen(live, old, async db => {
    db.exec(`
      PRAGMA wal_autocheckpoint = 0;
      PRAGMA wal_checkpoint(TRUNCATE);
      INSERT INTO raw_events(scope, text, created_at) VALUES ('group:123', 'trip 北京', 1);
    `);
    assert.ok(readFileSync(live + '-wal').length > 0);
    await backup(db, snapshot);
  });
  await reopen(live, next, db => {
    verify(db, ['trip 北京']);
    db.exec("INSERT INTO raw_events(scope, text, created_at) VALUES ('qq:group:123', 'trip 上海', 2)");
  });
  await reopen(live, old, db => verify(db, ['trip 北京', 'trip 上海']));
  await reopen(snapshot, old, db => verify(db, ['trip 北京']));
});

test('4.9.10 and standalone can restore each other’s configuration and slang', async () => {
  const v5: typeof import('./core/config-snapshots.js') = await load('src/config-snapshots.js');
  const v4: typeof v5 = await import(pathToFileURL(resolve('compat/src/config-snapshots.js')).href);
  const dataDir = mkdtempSync(join(dir, 'data-'));
  const config = join(dataDir, 'config.json'),
    slang = join(dataDir, 'slang.json');
  const sample = {
    agy: { model: 'm' },
    unknown: { preserve: [true, 0, null, '猫'] },
  };
  writeFileSync(config, JSON.stringify(sample));
  writeFileSync(slang, '[{"word":"旧词"}]');
  const a = v4.createConfigSnapshotManager({ dataDir }),
    b = v5.createConfigSnapshotManager({ dataDir });
  for (const [from, to] of [
    [a, b],
    [b, a],
  ] as const) {
    const bundle = from.exportMigrationBundle();
    writeFileSync(config, '{}');
    writeFileSync(slang, '[]');
    to.importMigrationBundle(bundle);
    assert.deepEqual(JSON.parse(readFileSync(config, 'utf8')), sample);
    assert.deepEqual(JSON.parse(readFileSync(slang, 'utf8')), [{ word: '旧词' }]);
  }
});

test('installed helper scripts preserve view order and read split bridge modules', async () => {
  const views: typeof import('./scripts/helpers/console-view-vm.mjs') = await load(
    'scripts/helpers/console-view-vm.mjs',
  );
  const bridge: typeof import('./scripts/helpers/read-bridge-source.mjs') = await load(
    'scripts/helpers/read-bridge-source.mjs',
  );
  const view = views.readConsoleViewSource('onboarding');
  assert.equal(
    view,
    ['onboarding', 'onboarding-presets-and-doctor', 'onboarding-wechat']
      .map((name) => readFileSync(join(root, 'public/views', name + '.js'), 'utf8'))
      .join('\n'),
  );
  assert.throws(() => views.readConsoleViewSource('../../config'));
  const all = bridge.readBridgeSourceTree(root);
  for (const path of [
    'src/bridge.js',
    'src/bridge/aux-runtime-wiring.js',
    'src/bridge/bootstrap-fs-and-lock.js',
  ])
    assert.ok(all.includes(readFileSync(join(root, path), 'utf8')), path);
});

test('independent runner reports failures, deduplicates paths and continues all parallel suites', async () => {
  const runner: typeof import('./scripts/run-tests.mjs') = await load('scripts/run-tests.mjs');
  const rootDir = mkdtempSync(join(dir, 'runner-'));
  writeFileSync(join(rootDir, 'ok.mjs'), 'process.exitCode=0');
  writeFileSync(join(rootDir, 'bad.mjs'), 'process.exitCode=9');
  writeFileSync(join(rootDir, 'later.mjs'), 'process.exitCode=0');
  const inputs = runner.parseTestSuiteList(
    'node scripts/run-tests.mjs bad.mjs ok.mjs && node later.mjs ok.mjs',
  );
  assert.deepEqual(inputs, ['bad.mjs', 'ok.mjs', 'later.mjs']);
  const outcome = await runner.runTestSuitePool(inputs, {
    rootDir,
    concurrency: 2,
    logPrefix: '[intentional test fixture]',
  });
  assert.equal(outcome.ok, false);
  assert.equal(outcome.results.length, 3);
  assert.deepEqual(outcome.failedFiles, ['bad.mjs']);
  assert.equal(outcome.results.find((r) => r.file === 'bad.mjs')?.code, 9);
});

test('standalone media and chat tooling runs offline with only synthetic fixtures', () => {
  for (const name of [
    'social-conversation-replay',
    'prompt-replay-eval',
    'proactive-topic-preview',
  ]) {
    const output = execFileSync(process.execPath, ['scripts/' + name + '.mjs'], {
      cwd: root,
      timeout: 30000,
      encoding: 'utf8',
    });
    assert.ok(output.trim().length > 0, name);
  }
});

test('standalone refuses invalid repo or non-5.x destination before backup or config changes', async () => {
  const { createUsageAndSystemRoutes } = await load('src/routes/usage-and-system.js');
  const { requireUpdateChannel } = await load('src/self-updater.js');
  const { createDomainContextFacade } = await load('src/bridge/domain-context-facade.js');
  const legacyInstall = mkdtempSync(join(dir, 'legacy-installed-'));
  writeFileSync(join(legacyInstall, 'package.json'), JSON.stringify({ name: 'agy-hakimipara', version: '4.9.10' }));
  const effects: string[] = [];
  const ctx = createDomainContextFacade({
    CODE_ROOT: root,
    ROOT: dir,
    STATE_DIR: dir,
    getCfg: () => ({}),
    getInstalledPluginDir: () => legacyInstall,
    requireUpdateChannel,
    readConfigObject: () => ({}),
    atomicWriteJson: () => effects.push('config'),
    backupUserDataBeforeUpdate: () => effects.push('backup'),
    performOnlineUpdate: () => effects.push('install'),
    log: () => {},
  });
  const route = createUsageAndSystemRoutes(ctx);
  for (const async of [true, false]) {
    for (const body of [{ async, channel: 'beta', repo: 'invalid' }, { async, channel: 'beta' }]) {
      const responses: number[] = [];
      await route({ method: 'POST', headers: {} }, {}, new URL('http://localhost/api/system/update-apply'), {
        readBody: async () => body,
        sendJson: (data: { error: string }, status: number) => {
          responses.push(status);
          assert.match(data.error, /无效的更新仓库地址|目标目录不是 5\.0 独立版/);
        },
      });
      assert.deepEqual(responses, [409]);
    }
  }
  assert.deepEqual(effects, []);
});
