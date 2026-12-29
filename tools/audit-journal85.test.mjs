import assert from 'node:assert/strict';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { commitMigration } from '../.runtime-ts/src/v5/migration-files.js';

for (const persistent of [false, true]) {
  test('journal publication handles ' + (persistent ? 'persistent denial' : 'a transient directory lock'), t => {
    const root = fs.mkdtempSync(path.join(tmpdir(), 'journal85-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const config = path.join(root, 'config.json');
    fs.writeFileSync(config, '1');
    const rename = fs.renameSync;
    let attempts = 0;
    t.mock.method(fs, 'renameSync', (from, to) => {
      if (path.basename(to) === '.hakimi-import-pending') {
        attempts++;
        if (persistent || attempts === 1) throw Object.assign(Error('denied'), { code: 'EPERM' });
      }
      return rename(from, to);
    });
    const run = () => commitMigration(root, config, [{ target: 'config', text: '2' }]);
    if (persistent) assert.throws(run, { code: 'EPERM' });
    else run();
    assert.ok(attempts >= 2 && attempts <= 3);
    assert.equal(fs.readFileSync(config, 'utf8'), persistent ? '1' : '2');
    assert.equal(fs.readdirSync(root).some(f => f.startsWith('.hakimi-import-')), false);
  });
}
