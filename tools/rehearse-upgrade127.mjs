// Local only. Inputs are existing manifest-backed backups. Never launch an archived plugin.
import fs from 'node:fs';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {serialize} from 'node:v8';
import {spawnSync} from 'node:child_process';
import {isDeepStrictEqual as equal} from 'node:util';
import {createProtectedStage} from '../.runtime-ts/src/state-acl.mjs';
import {digest} from './restore-verified-archive.mjs';
import {prepareUpgrade,recoverUpgrade,verifyUpgrade,upgradePreflight} from '../.runtime-ts/src/v5/upgrade-assistant.js';

const {join}=path;
const report={stage:'inputs'};
const check=b=>{if(!b)throw Error('verification');};
const hash=b=>createHash('sha256').update(b).digest('hex');
function safe(file,dir=false){
  const stat=fs.lstatSync(file);
  check(!stat.isSymbolicLink() && (dir?stat.isDirectory():stat.isFile()&&stat.nlink===1));
}
function resolveDir(input){
  const root=path.resolve(input);
  check(!root.startsWith('\\\\'));
  for(let p=root;path.dirname(p)!==p;p=path.dirname(p))safe(p,true);
  check(!path.relative(root,fs.realpathSync.native(root)));
  return root;
}
function json(file){
  safe(file);
  return JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''));
}
function index(root,dest){
  const files=Object.create(null),dirs=[];
  function walk(rel){
    safe(join(root,rel),true);
    if(dest)fs.mkdirSync(join(dest,rel));
    for(const item of fs.readdirSync(join(root,rel),{withFileTypes:true})){
      const key=path.posix.join(rel,item.name);
      check(!item.isSymbolicLink());
      if(item.isDirectory()){dirs.push(key);walk(key);continue;}
      const file=join(root,key);
      safe(file);
      files[key]=digest(file);
      if(dest)fs.copyFileSync(file,join(dest,key),fs.constants.COPYFILE_EXCL);
    }
  }
  walk('');
  return {files,dirs:dirs.sort()};
}
function database(file){
  const db=new DatabaseSync(file,{readOnly:true,allowExtension:false});
  try{
    db.exec('PRAGMA trusted_schema=OFF;PRAGMA query_only=ON');
    const checks=db.prepare('PRAGMA integrity_check').all();
    check(checks.length===1 && checks[0].integrity_check==='ok');
    const rows=new Map();
    for(const {name} of db.prepare("SELECT name FROM sqlite_schema WHERE type='table'").all()){
      const q=db.prepare('SELECT * FROM "'+name.replaceAll('"','""')+'"');
      q.setReadBigInts(true);
      q.setReturnArrays(true);
      const items=[];
      for(const row of q.iterate())items.push(hash(serialize(row)));
      rows.set(name,{n:items.length,digest:hash(items.sort().join(''))});
    }
    return rows;
  }finally{db.close();}
}
function inspectDbs(root,files,scratch){
  const stats=new Map();
  for(const key of Object.keys(files).filter(n=>/\.(sqlite3?|db)$/i.test(n))){
    const file=join(root,key);
    const buf=Buffer.alloc(16),fd=fs.openSync(file,'r');
    try{fs.readSync(fd,buf);}finally{fs.closeSync(fd);}
    if(buf.toString()!=='SQLite format 3\0')continue;
    const copy=join(scratch,'db'+stats.size);
    fs.copyFileSync(file,copy,fs.constants.COPYFILE_EXCL);
    if(files[key+'-wal'])fs.copyFileSync(file+'-wal',copy+'-wal',fs.constants.COPYFILE_EXCL);
    stats.set(key,database(copy));
  }
  return stats;
}
function interrupt(root){
  // The child owns only this isolated copy. Exit at the first completed role replacement.
  const js=`
    import fs from 'node:fs';
    import {createConfigSnapshotManager} from './.runtime-ts/src/config-snapshots.js';
    const manager=createConfigSnapshotManager({dataDir:process.env.QQ_CAT_DATA_DIR});
    const bundle=manager.exportMigrationBundle();
    for(const key of Object.keys(bundle.roles))bundle.roles[key]='interrupted';
    const rename=fs.renameSync;
    fs.renameSync=(a,b)=>{rename(a,b);if(a.endsWith('.new')&&b.endsWith('.md'))process.exit(79);};
    manager.importMigrationBundle(bundle);
  `;
  const run=spawnSync(process.execPath,['--input-type=module','-e',js],{stdio:'ignore',timeout:30000,
    env:{SystemRoot:process.env.SystemRoot,HOME:root,USERPROFILE:root,QQ_CAT_DATA_DIR:root}});
  check(run.status===79 && fs.existsSync(join(root,'.hakimi-import-pending')));
}
async function inPlace(root,files,sql){
  report.stage='interruption';
  const roles=Object.keys(files).filter(n=>/^roles\/[^/]+\.md$/i.test(n));
  const cfg=join(root,'config.json'),initial=json(cfg);
  const unchanged=()=>roles.every(n=>digest(join(root,n))===files[n]);
  check(roles.length>0);
  interrupt(root);
  check(!unchanged());
  const {recoverMigration}=await import('../.runtime-ts/src/v5/migration-files.js');
  recoverMigration(root,cfg);
  check(unchanged()&&digest(cfg)===files['config.json']&&!fs.existsSync(join(root,'.hakimi-import-pending')));
  report.interruptedAndRecovered=true;
  report.stage='config';
  const {createConfigSnapshotManager}=await import('../.runtime-ts/src/config-snapshots.js');
  const manager=createConfigSnapshotManager({dataDir:root});
  const bundle=manager.exportMigrationBundle();
  const contents=fs.readFileSync(cfg);
  fs.writeFileSync(cfg,'{');
  let blocked=false;
  try{manager.importMigrationBundle(bundle);}catch{blocked=true;}
  check(blocked&&fs.readFileSync(cfg,'utf8')==='{'&&unchanged());
  fs.writeFileSync(cfg,contents);
  report.corruptBlocked=true;
  for(let i=0;i<2;i++){
    const result=manager.importMigrationBundle(bundle);
    check(result.ok && result.backupId && equal(initial,json(cfg)) && unchanged());
    check(manager.listSnapshots().some(x=>x.id===result.backupId));
    report.configPasses=i+1;
  }
  report.roles=roles.length;
  report.stage='engines';
  const {createRuntimeDb}=await import('../.runtime-ts/src/runtime-db.js');
  const {createSqliteMemoryEngine}=await import('../.runtime-ts/src/memory-sqlite.js');
  for(const [key,open] of [['state/runtime.db',createRuntimeDb],['state/memory-v2.sqlite',createSqliteMemoryEngine]]){
    const file=join(root,key);
    let last=sql.get(key);
    for(let i=0;i<2;i++){
      const engine=open({stateDir:join(root,'state')});
      try{
        check(path.resolve(engine.dbPath)===file);
        if(key.endsWith('.db'))engine.getQueueStats();else engine.getSchemaVersion();
      }finally{engine.close();}
      const current=database(file);
      for(const [table,value] of last)check(equal(current.get(table),value));
      const added=[...current].filter(([table])=>!last.has(table));
      check(added.every(([,value])=>value.n===0) && (!i||!added.length));
      report.emptyTablesAdded=(report.emptyTablesAdded??0)+added.length;
      last=current;
    }
  }
  report.enginePasses=2;
  report.stage='opaque';
  const opaque=Object.keys(files).filter(n=>!/^config\.json$|^state\/(runtime\.db|memory-v2\.sqlite)(-wal|-shm)?$/.test(n));
  report.unrelatedChanged=opaque.filter(n=>!fs.existsSync(join(root,n))||digest(join(root,n))!==files[n]).length;
  check(report.unrelatedChanged===0);
}
async function run(stage){
  const dataBackup=resolveDir(process.argv[2]),codeBackup=resolveDir(process.argv[3]);
  const early=process.argv[4]==='4.9.10';
  check(early||/^5\.0\.0-[a-z0-9.]+$/.test(process.argv[4]));
  const src=resolveDir(join(dataBackup,early?'backup':'data'));
  const code=resolveDir(join(codeBackup,early?'agy-hakimipara':'plugin'));
  const codeManifest=json(join(codeBackup,early?'sha256.json':'plugin-sha256.json'));
  const dataManifest=json(join(dataBackup,early?'sha256.json':'data-sha256.json'));
  const pkg=join(code,'package.json');
  check(json(pkg).version===process.argv[4] && digest(pkg)===(early?codeManifest:codeManifest.files)['package.json']);
  const detached=join(stage,'version');
  fs.mkdirSync(detached);
  fs.copyFileSync(pkg,join(detached,'package.json'));
  report.source=process.argv[4];
  report.stage='clone';
  const root=join(stage,'working');
  process.env.HOME=process.env.USERPROFILE=stage;
  process.env.QQ_CAT_DATA_DIR=root;
  const source=index(src,root);
  check(equal({...source.files},early?dataManifest:dataManifest.files));
  if(!early)check(equal(source.dirs,dataManifest.dirs.slice().sort()));
  check(equal(source,index(root)));
  report.files=Object.keys(source.files).length;
  report.dirs=source.dirs.length;
  report.stage='sqlite';
  const sql=inspectDbs(root,source.files,stage);
  report.databases=sql.size;
  report.tables=[...sql.values()].reduce((n,m)=>n+m.size,0);
  report.rows=[...sql.values()].flatMap(m=>[...m.values()]).reduce((n,v)=>n+v.n,0);
  const files={...source.files};
  if(files['state/bridge.lock']){
    check((await upgradePreflight(root,detached)).reason==='locked');
    fs.renameSync(join(root,'state/bridge.lock'),join(stage,'held-lock'));
    delete files['state/bridge.lock'];
    report.isolatedLock=true;
  }
  report.stage='upgrade';
  const r=await prepareUpgrade(root,detached);
  check(!r.switched&&r.source===report.source);
  report.target=r.target;
  report.migrated=r.migrated;
  report.rollbackOnly=r.rollbackOnly;
  report.unlisted=Object.keys(files).length-r.rollbackOnly-r.migrated;
  report.stage='candidate';
  check((await verifyUpgrade(root,r.receipt)).verified===r.migrated);
  for(const k of ['state/runtime.db','state/memory-v2.sqlite'])check(equal(sql.get(k),database(join(stage,r.candidate,k))));
  fs.writeFileSync(join(stage,r.candidate,'config.json'),'{');
  let rejected=false;
  try{await verifyUpgrade(root,r.receipt);}catch{rejected=true;}
  check(rejected);
  report.corruptCandidateRejected=true;
  report.stage='rollback';
  const original=await recoverUpgrade(root,r.receipt);
  const restored=index(join(stage,original.recovered));
  check(Object.entries(restored.files).every(([k,h])=>files[k]===h)&&original.files===r.rollbackOnly+r.migrated);
  report.recovered=original.files;
  check(Object.keys(files).filter(k=>!Object.hasOwn(restored.files,k))
    .every(k=>k==='state/memory-v2.sqlite-shm'||k==='state/runtime.db-shm'));
  report.stage='in-place';
  await inPlace(root,files,sql);
  report.stage='full-restore';
  const fresh=join(stage,'full');
  check(equal(source,index(src,fresh))&&equal(source,index(fresh)));
  report.fullRestore=true;
  report.stage='passed';
}
let stage;
try{
  stage=await createProtectedStage(resolveDir(tmpdir()),'.hakimi-upgrade-');
  check(stage);
  await run(stage);
}catch{process.exitCode=1;}
finally{
  if(stage)try{await fs.promises.rm(stage,{recursive:true,force:true,maxRetries:4});report.cleaned=true;}
  catch{report.cleaned=false;process.exitCode=1;}
  console.log(JSON.stringify(report));
}
