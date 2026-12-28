import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createResourceScope } from '../core/bridge/v5-resource-scope.js';
import { createGracefulShutdownController } from '../core/bridge/v5-shutdown.js';
import { snapshot } from '../snapshot.js';

test('two startup processes restore one interrupted import before a consistent snapshot', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'v5-recover-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const data = join(root, 'data'),
    journal = join(data, '.hakimi-import-pending'),
    config = join(data, 'config.json');
  mkdirSync(journal, { recursive: true });
  writeFileSync(config, '{"rev":2}');
  writeFileSync(join(data, 'slang.json'), '[1]');
  writeFileSync(join(journal, '0.old'), '{"rev":1}');
  writeFileSync(join(journal, '1.old'), '[1]');
  writeFileSync(join(journal, '1.new'), '[2]');
  const run = promisify(execFile);
  const dead = await run(process.execPath, ['-p', 'process.pid'], { windowsHide: true });
  writeFileSync(
    join(journal, 'plan.json'),
    JSON.stringify({
      pid: Number(dead.stdout),
      config,
      entries: [
        { name: 'config', existed: true },
        { name: 'slang', existed: true },
      ],
    }),
  );
  const output = join(root, 'snapshot');
  assert.throws(() => snapshot(data, output), /未完成的迁移/);
  assert.equal(existsSync(output), false);
  const url = new URL('../core/v5/migration-files.js', import.meta.url).href;
  const lock = new DatabaseSync(join(data, '.hakimi-import.lock'));
  lock.exec('BEGIN IMMEDIATE');
  const start = () =>
    run(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        'import {recoverMigration} from ' + JSON.stringify(url) + ';recoverMigration(process.argv[1]);',
        data,
      ],
      { windowsHide: true, timeout: 15000 },
    );
  const both = Promise.all([start(), start()]);
  try {
    await new Promise((r) => setTimeout(r, 200));
    assert.equal(readFileSync(config, 'utf8'), '{"rev":2}');
  } finally {
    lock.close();
  }
  await both;
  assert.equal(existsSync(journal), false);
  snapshot(data, output);
  assert.equal(readFileSync(join(output, 'config.json'), 'utf8'), '{"rev":1}');
  assert.equal(readFileSync(join(output, 'slang.json'), 'utf8'), '[1]');
});

test('startup failure drains once despite a stalled hook and a failing worker', async () => {
  const scope = createResourceScope(),
    order: string[] = [];
  const worker = {};
  scope.register('storage', {}, () => {
    order.push('storage');
  });
  scope.register('workers', worker, () => {
    order.push('worker');
  });
  scope.register('workers', worker, () => {
    order.push('worker');
    throw Error('offline');
  });
  scope.register('timers', {}, () => {
    order.push('timers');
  });
  const ctrl = createGracefulShutdownController({
    getStopHooks: () => [scope.stopTimers, () => new Promise(() => {})],
    closeRuntimeDb: scope.close,
    timeoutMs: 30,
    saveState: () => {
      order.push('saved');
    },
    releaseLock: () => {
      order.push('lock');
    },
    exitFn: (code) => {
      order.push('exit' + code);
    },
  });
  await Promise.all([ctrl.exitBridgeGracefully('', 1), ctrl.exitBridgeGracefully()]);
  scope.close();
  assert.deepEqual(order, ['timers', 'worker', 'storage', 'saved', 'lock', 'exit1']);
});
