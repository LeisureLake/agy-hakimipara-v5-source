import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createOfflineArchive} from './create-offline-archive.mjs';
import {restoreVerifiedArchive} from './restore-verified-archive.mjs';

function setup(t) {
  const parent=fs.mkdtempSync(path.join(os.tmpdir(),'hakimi-offline-test-'));
  t.after(()=>fs.rmSync(parent,{recursive:true,force:true}));
  const source=path.join(parent,'source');
  fs.mkdirSync(path.join(source,'roles'),{recursive:true});
  fs.mkdirSync(path.join(source,'state','empty'),{recursive:true});
  fs.writeFileSync(path.join(source,'config.json'),'{}');
  fs.writeFileSync(path.join(source,'slang.json'),'[]');
  for(const name of ['a..b.md','日本語カナ.md','big.md','ok.md'])
    fs.writeFileSync(path.join(source,'roles',name),name==='big.md'?'字'.repeat(180000):name);
  return {source,parent};
}
test('full restore retains all four role files outside legacy bundle limits',t=>{
  const {source,parent}=setup(t);
  const {archive,checksum}=createOfflineArchive(source,parent);
  const {target,files}=restoreVerifiedArchive(archive,checksum);
  assert.equal(files,6);
  assert.ok(fs.statSync(path.join(target,'state','empty')).isDirectory());
  for(const name of fs.readdirSync(path.join(source,'roles')))
    assert.deepEqual(fs.readFileSync(path.join(target,'roles',name)),fs.readFileSync(path.join(source,'roles',name)));
  assert.notEqual(target,restoreVerifiedArchive(archive,checksum).target);
});
test('mismatched manifest and modified content stop restoration before creating a target',t=>{
  const {source,parent}=setup(t);
  const {archive,checksum}=createOfflineArchive(source,parent);
  assert.throws(()=>restoreVerifiedArchive(archive,'bad'),/Manifest/);
  fs.writeFileSync(path.join(archive,'backup','config.json'),'changed');
  assert.throws(()=>restoreVerifiedArchive(archive,checksum),/mismatch/);
  assert.equal(fs.readdirSync(archive).length,2);
});
test('refuses recursive destination and unlisted entries',t=>{
  const {source,parent}=setup(t);
  assert.throws(()=>createOfflineArchive(source,source),/separate/);
  const {archive,checksum}=createOfflineArchive(source,parent);
  fs.writeFileSync(path.join(archive,'backup','extra'),'');
  assert.throws(()=>restoreVerifiedArchive(archive,checksum),/mismatch/);
});
