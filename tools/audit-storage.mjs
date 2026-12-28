// Offline, disposable fault injection for the standalone storage modules.
// Run after npm run build:standalone with node --test tools/audit-storage.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { commitMigration, recoverMigration } from '../.runtime-ts/src/v5/migration-files.js';
import { createConfigSnapshotManager } from '../.runtime-ts/src/config-snapshots.js';

const targets = ['小猫.md', 'slang', 'config'];
const names = ['roles/小猫.md', 'slang.json', 'config.json'];
const old = ['\uFEFF旧\r\n', '["旧"]', '{ "rev": 1 }\r\n'];
const next = ['新', '["新"]', '{"rev":2}'];
const journal = '.hakimi-import-pending';

function fixture(mask, run) {
  const root = fs.mkdtempSync(join(tmpdir(), 'hakimi-storage-check-'));
  try {
    fs.mkdirSync(join(root, 'roles'));
    const paths = names.map(name => join(root, name));
    const expected = old.map((value, i) => mask & (1 << i) ? value : null);
    expected.forEach((v, i) => { if (v !== null) fs.writeFileSync(paths[i], v); });
    const read = () => paths.map(p => fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null);
    run({ root, paths, config:paths[2], expected, read });
  } finally {
    fs.rmSync(root, {recursive:true, force:true, maxRetries:3, retryDelay:50});
  }
}

function transaction(root, config) {
  commitMigration(root, config, targets.map((target,i) => ({target,text:next[i]})));
}

// One fault per transaction. The original method is in place for rollback and retry.
function inject(method, index, code, run) {
  const original = fs[method];
  const fault = Object.assign(new Error(method + ' #' + index + ' ' + code), {code});
  let hits = 0;
  fs[method] = function (...args) {
    const stageWrite = method === 'openSync' ? args[1] === 'wx' : true;
    if (stageWrite && ++hits === index) {
      fs[method] = original;
      throw fault;
    }
    return original.apply(fs, args);
  };
  try {
    assert.throws(run, error => error === fault);
    assert.equal(hits,index);
  } finally {
    fs[method] = original;
  }
}

// All 8 initial presence masks for the 3 files. Each file has a .new write,
// each existing target also has a .old write, followed by the plan write.
// Rename points are journal publication, the three target swaps and retirement.
const errorFamilies = ['ENOSPC', 'EIO', 'EBUSY'];
for (let mask=0;mask<8;mask++) {
  const writes = 4 + targets.filter((_,i) => mask & (1<<i)).length;
  const counts = {openSync:writes,writeFileSync:writes,fsyncSync:writes,renameSync:5};
  for (const code of errorFamilies) {
    test('migration rollback and retry, mask=' + mask + ', ' + code, t => {
      let cases = 0;
      fixture(mask, ({root,config,expected,read}) => {
        for (const [method,count] of Object.entries(counts)) {
          for (let index=1;index<=count;index++) {
            inject(method,index,code,() => transaction(root,config));
            assert.deepEqual(read(),expected,method + ' #' + index);
            assert.deepEqual(fs.readdirSync(root).filter(n=>n.startsWith('.hakimi-import-')),[]);
            cases++;
          }
        }
        transaction(root,config);
        assert.deepEqual(read(),next);
      });
      t.diagnostic(cases + ' distinct injected fault positions');
    });
  }
}

test('preflight every required recovery backup before changing any file', () => {
  const pid = Number(execFileSync(process.execPath,['-p','process.pid'],{windowsHide:true}));
  fixture(7, ({root,config,paths,read}) => {
    const pending=join(root,journal);
    fs.mkdirSync(pending);
    const entries=targets.map(name=>({name,existed:true}));
    fs.writeFileSync(join(pending,'plan.json'),JSON.stringify({pid,config,entries}));
    for (const [i,file] of paths.entries()) {
      fs.writeFileSync(file,next[i]);
      if(i!==0) fs.writeFileSync(join(pending,i+'.old'),old[i]);
    }
    assert.throws(()=>recoverMigration(root));
    assert.deepEqual(read(),next);
    fs.writeFileSync(join(pending,'0.old'),old[0]);
    recoverMigration(root);
    assert.deepEqual(read(),old);
    assert.ok(!fs.existsSync(pending));
  });
});

test('a snapshot whose payload changed must not be reused as the only backup', () => {
  fixture(7, ({root,config}) => {
    const api=createConfigSnapshotManager({dataDir:root});
    const first=api.captureBeforeWrite();
    const snap=join(root,'state','config-snapshots','snap-'+first.id+'.json');
    const row=JSON.parse(fs.readFileSync(snap,'utf8'));
    row.config={rev:99};
    fs.writeFileSync(snap,JSON.stringify(row));
    const valid=api.captureBeforeWrite();
    assert.notEqual(valid.id,first.id);
    fs.writeFileSync(config,next[2]);
    assert.deepEqual(api.restoreSnapshot(valid.id).config,{rev:1});
  });
});
