// Uses only a fresh, independently verified restore. No bot startup, hooks or network.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { isDeepStrictEqual } from 'node:util';
import { serialize as encode } from 'node:v8';
import { execFileSync } from 'node:child_process';
import { restoreVerifiedArchive } from './restore-verified-archive.mjs';

const report = { stage: 'restore', passed: false };
const hash = buf => createHash('sha256').update(buf).digest('hex');
function inspect(file) {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    db.exec('PRAGMA trusted_schema=OFF');
    const check = db.prepare('PRAGMA integrity_check').all();
    if (check.length !== 1 || check[0].integrity_check !== 'ok') throw Error();
    const tables = db.prepare("SELECT name FROM sqlite_schema WHERE type='table' ORDER BY name").all();
    const result = new Map();
    for (const { name } of tables) {
      const stmt = db.prepare('SELECT * FROM "' + name.replaceAll('"', '""') + '"');
      stmt.setReadBigInts(true);
      stmt.setReturnArrays(true);
      const hashes = [];
      for (const row of stmt.iterate()) hashes.push(hash(encode(row)));
      result.set(name, { count: hashes.length, digest: hash(hashes.sort().join('')) });
    }
    return result;
  } finally {
    db.close();
  }
}

async function rehearse() {
  const {target,files,directories} = restoreVerifiedArchive(process.argv[2],process.argv[3]);
  Object.assign(report, {files,directories});
  const stage = fs.mkdtempSync(path.join(process.argv[2], 'offline-'));
  process.env.QQ_CAT_DATA_DIR = target;
  process.env.HOME = process.env.USERPROFILE = stage;
  const stateDir = path.join(target,'state');
  const data = name => JSON.parse(fs.readFileSync(path.join(target,name),'utf8').replace(/^\uFEFF/,''));
  const config = data('config.json');
  const hasSlang = fs.existsSync(path.join(target,'slang.json'));
  const slang = hasSlang ? data('slang.json') : undefined;
  const roleFiles = fs.readdirSync(path.join(target,'roles')).filter(n=>/\.md$/i.test(n));
  const roles = () => roleFiles.map(n=>hash(fs.readFileSync(path.join(target,'roles',n))));
  const beforeRoles = roles();
  report.stage='tag-export';
  const commit='8b8878eab1ced5b8e4d557e9f41afa59c7604b84';
  const moduleFile=path.join(stage,'original.mjs');
  fs.writeFileSync(moduleFile,execFileSync('git',['-C','../agyhakimipara','show',commit+':src/config-snapshots.js']));
  const original=await import(pathToFileURL(moduleFile).href);
  const bundle=original.createConfigSnapshotManager({dataDir:target}).exportMigrationBundle();
  report.stage='import';
  const {createConfigSnapshotManager}=await import('../.runtime-ts/src/config-snapshots.js');
  const engine=createConfigSnapshotManager({dataDir:target});
  const result=engine.importMigrationBundle(JSON.parse(JSON.stringify(bundle)));
  const again=engine.exportMigrationBundle();
  Object.assign(report,{
    imported:result.ok,configEqual:isDeepStrictEqual(config,data('config.json')),
    slangPresent:hasSlang,slangEqual:hasSlang?isDeepStrictEqual(slang,data('slang.json')):null,
    rolesOnDisk:roleFiles.length,exportedByTag:Object.keys(bundle.roles??{}).length,
    importedRoles:result.appliedRoles,exportedByV5:Object.keys(again.roles??{}).length,
    rolesByteEqual:isDeepStrictEqual(beforeRoles,roles()),
    protectedSnapshot:Boolean(result.backupId),
  });
  report.stage='databases';
  const {createRuntimeDb}=await import('../.runtime-ts/src/runtime-db.js');
  const {createSqliteMemoryEngine}=await import('../.runtime-ts/src/memory-sqlite.js');
  report.databases=[];
  for(const [name,open] of [['runtime.db',createRuntimeDb],['memory-v2.sqlite',createSqliteMemoryEngine]]){
    const file=path.join(stateDir,name);
    const before=inspect(file);
    const instance=open({stateDir});
    try {
      if(path.resolve(instance.dbPath)!==file) throw Error();
      if(name==='runtime.db') instance.getQueueStats();
      else instance.getSchemaVersion();
    } finally { instance.close(); }
    const after=inspect(file);
    const changed=[...before].filter(([table,value])=>!isDeepStrictEqual(after.get(table),value)).length;
    report.databases.push({name,integrity:'ok',tables:before.size,rows:[...before.values()].reduce((sum,t)=>sum+t.count,0),
      changed,added:after.size-before.size});
  }
  report.stage='compare';
  if(!report.imported||!report.configEqual||report.slangEqual===false||!report.rolesByteEqual||
    !report.protectedSnapshot||report.exportedByTag!==report.importedRoles||
    report.exportedByV5!==report.rolesOnDisk||report.databases.some(d=>d.changed||d.added))throw Error();
  report.passed=true;
  report.stage='passed';
}

try { await rehearse(); } catch { process.exitCode=1; }
console.log(JSON.stringify(report,null,2));
