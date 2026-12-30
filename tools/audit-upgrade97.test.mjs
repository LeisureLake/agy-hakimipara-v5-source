import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { prepareUpgrade, verifyUpgrade, recoverUpgrade } from '../.runtime-ts/src/v5/upgrade-assistant.js';

test('offline WAL databases survive upgrade and rollback without accepting unrelated sidecars', async t => {
  const parent = await fs.mkdtemp(join(tmpdir(), 'offline-wal-'));
  t.after(() => fs.rm(parent, { recursive: true, force: true, maxRetries: 3 }));
  const root = join(parent, 'data');
  await fs.mkdir(join(root, 'state'), { recursive: true });
  await fs.writeFile(join(root, 'package.json'), JSON.stringify({name:'agy-hakimipara',version:'4.9.10'}));
  await fs.writeFile(join(root, 'config.json'), '{}');
  const originals = new Map();
  for (const file of ['state/runtime.db', 'state/memory-v2.sqlite']) {
    const db = new DatabaseSync(join(root, file));
    try {
      db.exec("PRAGMA journal_mode=WAL; CREATE TABLE task_queue(status); INSERT INTO task_queue VALUES ('done')");
    } finally { db.close(); }
    originals.set(file, await fs.readFile(join(root, file)));
  }
  const result = await prepareUpgrade(root);
  const target = join(parent, result.candidate);
  assert.equal((await verifyUpgrade(root, result.receipt)).verified, result.migrated);
  const recovery = await recoverUpgrade(root, result.receipt);
  for (const [file, bytes] of originals) {
    for (const dir of [root, join(parent, recovery.recovered)]) {
      assert.deepEqual(await fs.readFile(join(dir, file)), bytes);
    }
    await assert.rejects(fs.stat(join(target, file + '-wal')), {code:'ENOENT'});
    const db = new DatabaseSync(join(target, file));
    try {
      assert.equal(db.prepare('PRAGMA journal_mode').get().journal_mode, 'wal');
      assert.equal(db.prepare('SELECT status FROM task_queue').get().status, 'done');
    } finally { db.close(); }
  }
  await fs.writeFile(join(target, 'state/runtime.db-wal'), 'unexpected');
  await assert.rejects(verifyUpgrade(root, result.receipt), { reason: 'changed' });
});
