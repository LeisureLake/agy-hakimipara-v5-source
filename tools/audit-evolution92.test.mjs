import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {checkCompatibility} from './check-evolution92.mjs';

test('compatibility stays in readers, startup and migration adapters', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'compat92-'));
  t.after(() => fs.rmSync(root, {recursive:true, force:true, maxRetries:3}));
  const core = path.join(root, 'src/core');
  fs.mkdirSync(path.join(core,'v5'), {recursive:true});
  fs.writeFileSync(path.join(core,'bridge.ts'), "import { recoverMigration } from './v5/migration-files.js';");
  fs.writeFileSync(path.join(core,'v5/legacy-storage.ts'), 'export const read = raw => raw.qq ?? raw.qqUid;');
  const business = path.join(core,'v5/reply.ts');
  fs.writeFileSync(business, "import { read } from './legacy-storage.js'; const msg = 'qqUid';");
  assert.deepEqual(checkCompatibility(root), []);
  for (const example of [
    "export * from './migration-files.js'",
    "type M = import('./migration-plan.js').Plan",
    "import('../memory/schema-and-migrations.js')",
    "require('../bridge/v5-mux-legacy.js')",
    "import type {Handler} from '../bridge/admin-legacy-and-poke.js'",
    'const uid = row?.qqUid', "row['qzoneIndexVersion']", 'const {qqUid: alias} = row',
  ]) {
    fs.writeFileSync(business, example);
    const errors = checkCompatibility(root);
    assert.equal(errors.length, 1, example);
    assert.match(errors[0], /reply\.ts:1/);
  }
});

test('evolution guard and independent fixtures run on both source CI platforms', () => {
  const workflow = fs.readFileSync('.github/workflows/source-ci.yml','utf8');
  assert.match(workflow, /^      - run: node tools\/check-evolution92\.mjs\s*$/m);
  assert.match(workflow, /^      - run: node --test "tools\/audit-\*92\.test\.mjs"\s*$/m);
  for (const name of ['assembly', 'plugins', 'reuse']) {
    assert.ok(fs.existsSync('tools/audit-' + name + '92.test.mjs'), name);
  }
});
