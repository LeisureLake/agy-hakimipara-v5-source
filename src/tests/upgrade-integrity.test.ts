import { pathToFileURL } from 'node:url';
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import {
  createConfigSnapshotManager as manager,
  MIGRATION_BUNDLE_FORMAT as format,
} from '../core/config-snapshots.js';
import { createBasicChat } from '../lite/chat.js';
import { parseOneBotMessage } from '../sidecars/wechat-bridge/bridge.mjs';
function fixture(t: TestContext) {
  const dataDir = fs.mkdtempSync(join(tmpdir(), 'hakimi-v5-'));
  t.after(() => fs.rmSync(dataDir, { recursive: true, force: true }));
  fs.mkdirSync(join(dataDir, 'roles'));
  const put = (name: string, text: string) => fs.writeFileSync(join(dataDir, name), text);
  const get = (name: string) => fs.readFileSync(join(dataDir, name), 'utf8');
  put('config.json', '{"old":true}');
  put('slang.json', '["old"]');
  put('roles/ok.md', 'old');
  return { dataDir, get, put, api: manager({ dataDir }) };
}
const bundle = {
  format,
  roles: { 'ok.md': 'replacement', 'new.md': 'new' },
  slang: ['new'],
  config: { old: false },
};
function restored(f: ReturnType<typeof fixture>) {
  assert.equal(f.get('config.json'), '{"old":true}');
  assert.equal(f.get('slang.json'), '["old"]');
  assert.equal(f.get('roles/ok.md'), 'old');
  assert.deepEqual(fs.readdirSync(join(f.dataDir, 'roles')), ['ok.md']);
  assert.ok(!fs.existsSync(join(f.dataDir, '.hakimi-import-pending')));
}
test('migration roundtrip and legacy warnings', (t) => {
  const a = fixture(t),
    b = fixture(t);
  a.put('roles/a..b.md', 'dot');
  a.put('roles/日本語カナ.md', 'かな');
  a.put('roles/big.md', '汉'.repeat(180000));
  const data = a.api.exportMigrationBundle();
  assert.deepEqual(data.legacyRoleWarnings?.sort(), ['a..b.md', 'big.md', '日本語カナ.md']);
  for (let i = 0; i < 2; i++) assert.equal(b.api.importMigrationBundle(data).appliedRoles, 4);
  assert.deepEqual(b.api.exportMigrationBundle().roles, data.roles);
});
test('invalid or conflicting names leave data untouched', (t) => {
  const f = fixture(t);
  for (const name of ['../file.md', 'a/b.md', 'con.md', 'OK.md']) {
    assert.throws(() =>
      f.api.importMigrationBundle({
        ...bundle,
        roles: { ...bundle.roles, [name]: 'x' },
      }),
    );
    restored(f);
  }
  fs.writeFileSync(join(f.dataDir, 'roles/bad.md'), Buffer.from([255]));
  assert.throws(() => f.api.exportMigrationBundle());
});

test('late write failure restores slang and both existing and new roles', (t) => {
  const f = fixture(t);
  const rename = fs.renameSync;
  t.mock.method(fs, 'renameSync', (from: fs.PathLike, to: fs.PathLike) => {
    if (String(from).endsWith('3.new')) throw Error('injected');
    return rename(from, to);
  });
  assert.throws(() => f.api.importMigrationBundle(bundle), /injected/);
  restored(f);
});
test('interrupted import recovers on next startup', (t) => {
  const f = fixture(t);
  const child = spawnSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `
 import fs from 'node:fs';
 import {createConfigSnapshotManager} from '${new URL('../core/config-snapshots.js', import.meta.url).href}';
 const rename=fs.renameSync;
 fs.renameSync=(a,b)=>{rename(a,b);if(a.endsWith('2.new'))process.exit(73)};
 createConfigSnapshotManager({dataDir:${JSON.stringify(f.dataDir)}}).importMigrationBundle(${JSON.stringify(bundle)});
 `,
    ],
    { encoding: 'utf8' },
  );
  assert.equal(child.status, 73, child.stderr);
  assert.equal(f.get('roles/ok.md'), 'replacement');
  manager({ dataDir: f.dataDir });
  restored(f);
});
for (const mode of ['--lite', '--standalone'])
  test(mode + ' clean startup without compat', (t) => {
    const { dataDir: cwd } = fixture(t);
    const root = join(cwd, 'custom');
    const resources = join(cwd, mode === '--lite' ? '.runtime-ts' : 'resources');
    fs.mkdirSync(resources);
    fs.writeFileSync(join(resources, 'config.example.json'), '{"probe":1}');
    const child = spawnSync(process.execPath, [resolve('dist/start.js'), mode, '--init-only'], {
      cwd,
      env: { ...process.env, QQ_CAT_DATA_DIR: root },
      encoding: 'utf8',
    });
    assert.equal(child.status, 0, child.stderr);
    assert.equal(JSON.parse(fs.readFileSync(join(root, 'config.json'), 'utf8')).probe, 1);
    assert.ok(!fs.existsSync(join(cwd, '.data')));
  });

test('lite counts overload separately from duplicates', async () => {
  let rejected = 0;
  const chat = createBasicChat(
    { allow: { private: ['1'] } },
    {
      async send() {},
      async reply() {
        return 'ok';
      },
      fault() {
        assert.fail();
      },
      overloaded() {
        rejected++;
      },
    },
  );
  const receive = (message_id: number) =>
    chat.receive({
      message_id,
      message: 'ok',
      message_type: 'private',
      post_type: 'message',
      self_id: 2,
      user_id: 1,
    });
  const pending = Array.from({ length: 128 }, (_, i) => receive(i + 1));
  pending.push(receive(1), receive(129));
  assert.equal(chat.pending(), 128);
  assert.equal(rejected, 1);
  chat.close();
  await Promise.all(pending);
  assert.equal(chat.pending(), 0);
});
test('WeChat normalizes temporary images and rejects bad refs', (t) => {
  const { dataDir } = fixture(t);
  const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
  const parse = (file: string) =>
    parseOneBotMessage([{ type: 'image', data: { file } }], join(dataDir, 'out')).images;
  for (const name of ['a.tmp', 'b', 'c.png', 'd.dat']) {
    const file = join(dataDir, name);
    fs.writeFileSync(file, png);
    const images = parse(file);
    if (name.endsWith('dat')) assert.equal(images.length, 0);
    else {
      assert.equal(images.length, 1);
      assert.deepEqual(fs.readFileSync(images[0]!), png);
    }
  }
  assert.deepEqual(parse('file://%'), []);
  assert.deepEqual(parse('https://example.invalid/image'), []);
});

test('busy wake queue deduplicates the same sequence and rolls back evicted cooldown once', async () => {
  const app = process.env.HAKIMIPARA_TEST_STANDALONE === '1' ? '.runtime-ts' : '.runtime';
  const schedulerUrl = pathToFileURL(resolve(app, 'src/bridge/wake-scheduler-runtime.js')).href;
  const { createWakeSchedulerRuntime }: typeof import('../core/bridge/wake-scheduler-runtime.js') =
    await import(schedulerUrl);
  const rolledBack: string[] = [];
  const scheduler = createWakeSchedulerRuntime({
    activeWaits: new Map(),
    pendingWakeKeys: new Set(['group:1']),
    rollbackFactCheckAutoCooldown: (key: string, reason: string) => rolledBack.push(key + '/' + reason),
    log: () => {},
  } as unknown as Parameters<typeof createWakeSchedulerRuntime>[0]);
  const st = { lastUnreadSeq: 1, pendingWakeReasons: [] as { reason: string; seq: number }[] };
  const queue = (reason: string) =>
    scheduler.queueBusyWakeV2('group:1', st as Parameters<typeof scheduler.queueBusyWakeV2>[1], reason);
  queue('fact_check_auto');
  queue('fact_check_auto');
  assert.equal(st.pendingWakeReasons.length, 1);
  for (let i = 2; i <= 22; i++) {
    st.lastUnreadSeq = i;
    queue('question');
  }
  assert.equal(st.pendingWakeReasons.length, 20);
  assert.equal(st.pendingWakeReasons[0]?.seq, 3);
  assert.deepEqual(rolledBack, ['group:1/fact_check_auto']);
});
test('unreadable JSON and corrupt configuration cannot silently replace existing data', (t) => {
  const f = fixture(t);
  f.put('slang.json', '{');
  assert.throws(() => f.api.exportMigrationBundle());
  f.put('config.json', '[broken');
  assert.throws(() => f.api.importMigrationBundle(bundle));
  assert.equal(f.get('roles/ok.md'), 'old');
  assert.equal(f.get('config.json'), '[broken');
});
test('zero files does not count as a successful isolated login', async (t) => {
  const { syncBotAgyHomeCredentials } = await import('../core/agy/bot-home-isolation.js');
  const { dataDir } = fixture(t);
  const sourceHomeDir = join(dataDir, 'empty');
  const targetHomeDir = join(dataDir, 'isolated');
  fs.mkdirSync(sourceHomeDir);
  const result = syncBotAgyHomeCredentials({ sourceHomeDir, targetHomeDir });
  assert.equal(result.ok, false);
  assert.equal(result.syncedCount, 0);
  assert.match(result.error ?? '', /没有可同步/);
});

test('desktop preload exposes the expected IPC channels without CommonJS globals', async () => {
  const { runInNewContext } = await import('node:vm');
  const app = process.env.HAKIMIPARA_TEST_STANDALONE === '1' ? '.runtime-ts' : '.runtime';
  const source = fs.readFileSync(resolve(app, 'desktop/preload.cjs'), 'utf8');
  const calls: unknown[] = [];
  const api = runInNewContext(source, {
    require(name: string) {
      assert.equal(name, 'electron');
      return {
        contextBridge: {
          exposeInMainWorld(key: string, value: object) {
            assert.equal(key, 'hagemiDesktop');
            return value;
          },
        },
        ipcRenderer: {
          send(...args: unknown[]) {
            calls.push(args);
          },
          on(name: string, fn: (event: object, data: string) => void) {
            fn({}, name);
          },
        },
      };
    },
  });
  assert.equal(Object.keys(api).length, 9);
  api.setInteractive(1);
  api.onCommand((value: string) => calls.push(value));
  assert.deepEqual(calls, [['hagemi:interactive', true], 'hagemi:command']);
});

test('operation telemetry excludes error messages and paths', async () => {
  const telemetry = await import('../core/runtime-error-telemetry.js');
  telemetry.resetSoftErrorTelemetry();
  telemetry.recordOperationFailure(
    'test',
    'write',
    Object.assign(new Error('private message'), { code: 'ENOSPC' }),
  );
  telemetry.recordOperationFailure('test', 'read', { code: 'private value' });
  const snapshot = telemetry.getSoftErrorSnapshot();
  assert.equal(snapshot.totalCount, 2);
  assert.deepEqual(
    snapshot.recent.map((r) => r.message),
    ['ENOSPC', 'failed'],
  );
  assert.ok(!JSON.stringify(snapshot).includes('private'));
});
test('tool log clear reports an IO error instead of acknowledging success', async (t) => {
  const app = process.env.HAKIMIPARA_TEST_STANDALONE === '1' ? '.runtime-ts' : '.runtime';
  const url = pathToFileURL(resolve(app, 'src/routes/social-v2-wait-and-inspect.js')).href;
  const { createWaitAndInspectRoutes }: typeof import('../core/routes/social-v2-wait-and-inspect.js') =
    await import(url);
  const handler = createWaitAndInspectRoutes({
    TOOL_LOG_FILE: fixture(t).dataDir,
    log() {
      assert.fail();
    },
  } as unknown as Parameters<typeof createWaitAndInspectRoutes>[0]);
  const responses: unknown[] = [];
  const args = [
    { method: 'POST', headers: {} },
    {},
    new URL('http://localhost/api/socialV2/tool-log/clear'),
    {
      sendJson(data: unknown, status: number) {
        responses.push({ data, status });
      },
    },
  ] as unknown as Parameters<typeof handler>;
  assert.equal(await handler(...args), true);
  assert.deepEqual(responses, [
    { data: { ok: false, error: '工具调用日志清空失败，请检查文件权限' }, status: 500 },
  ]);
});

test(
  'lite recall releases a conversation even if the model ignores cancellation',
  { timeout: 3000 },
  async () => {
    const started = Promise.withResolvers<void>();
    const sent: string[] = [];
    const chat = createBasicChat(
      { allow: { private: ['1'] } },
      {
        async reply(lines) {
          if (lines.at(-1)?.content === 'first') {
            started.resolve();
            return new Promise<string>(() => {});
          }
          return 'second';
        },
        async send(_, text) {
          sent.push(text);
        },
        fault() {
          assert.fail();
        },
      },
    );
    const event = {
      post_type: 'message',
      message_type: 'private',
      self_id: 2,
      user_id: 1,
      message_id: 1,
      message: 'first',
    };
    const first = chat.receive(event);
    await started.promise;
    const next = chat.receive({ ...event, message: 'second', message_id: 2 });
    await chat.receive({ ...event, post_type: 'notice', notice_type: 'friend_recall' });
    await Promise.all([first, next]);
    assert.deepEqual(sent, ['second']);
    assert.equal(chat.pending(), 0);
    chat.close();
  },
);
