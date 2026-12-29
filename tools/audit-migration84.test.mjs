import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { commitMigration, runMigrationRequest } from '../.runtime-ts/src/v5/migration-files.js';

test('reusing a migration lock does not recreate root or recheck the role directory for every plan entry', async t => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'reuse84-'));
  t.after(() => fs.promises.rm(base, {recursive: true, force: true}));
  const root = path.join(base, 'data');
  const config = path.join(root, 'config.json');
  const roles = path.join(root, 'roles');
  const files = Array.from({length: 32}, (_, i) => ({ target: i + '.md', text: 'before' }));
  commitMigration(root, config, files);
  const other = path.join(roles, 'local.txt');
  fs.writeFileSync(other, 'preserve');
  const mkdir = t.mock.method(fs, 'mkdirSync');
  const stat = t.mock.method(fs, 'lstatSync');
  await runMigrationRequest(request => commitMigration(root, config,
    files.map(({target}) => ({target, text: 'after'})), request));
  assert.equal(mkdir.mock.calls.filter(c => c.arguments[0] === root).length, 0);
  // One directory check per planning pass, then a safety check at each replacement.
  assert.equal(stat.mock.calls.filter(c => c.arguments[0] === roles).length, files.length + 2);
  for (const file of files) assert.equal(fs.readFileSync(path.join(roles, file.target), 'utf8'), 'after');
  assert.equal(fs.readFileSync(other, 'utf8'), 'preserve');
});
