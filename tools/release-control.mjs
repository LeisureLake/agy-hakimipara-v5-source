import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';

export const releaseTag='8b8878eab1ced5b8e4d557e9f41afa59c7604b84';
export const singer='0169d308a15d46ef653d45cd5d1766f4657e8663';
export const projects={source:'LeisureLake/agy-hakimipara-v5-source',public:'LeisureLake/agy-hakimipara'};
export const hash=content=>createHash('sha256').update(content).digest('hex');
export const json=file=>JSON.parse(fs.readFileSync(file,'utf8'));
export const lines=data=>data.toString().trim().split(/\r?\n/).filter(Boolean);
export const nul=data=>data.toString().split('\0').filter(Boolean);
export function check(value,message) {
  if(!value) throw new ReleaseError(message);
}
export class ReleaseError extends Error {}
export function parseOptions(args) {
  let target,mode;
  const options=[...args];
  while(options.length){
    const key=options.shift();
    if(key==='--target' && target===undefined){
      target=options.shift();
      check(['main','beta'].includes(target),'invalid-target');
    } else if(['--dry-run','--publish'].includes(key)&&!mode) mode=key;
    else throw new ReleaseError('invalid-options');
  }
  check(target,'target-required');
  return {target,publish:mode==='--publish'};
}
export function command(cwd,file,args,{input,env={},timeout=120000}={}) {
  const result=spawnSync(file,args,{
    cwd,env:{...process.env,GIT_NO_LAZY_FETCH:'1',GIT_TERMINAL_PROMPT:'0',GCM_INTERACTIVE:'never',GH_PROMPT_DISABLED:'1',...env},
    input,windowsHide:true,timeout,maxBuffer:128*1024*1024,
  });
  check(!result.error&&!result.signal&&result.status===0,'command-failed');
  return result.stdout;
}
export function git(repo,...args){
  return command(repo,'git',['--no-replace-objects','-c','core.quotePath=false','-c','core.autocrlf=false',...args]);
}
export const rev=(repo,ref)=>git(repo,'rev-parse','--verify',ref).toString().trim();
export function checkOrigin(repo,project) {
  const urls=new Set(['https://github.com/'+project,'git@github.com:'+project,'ssh://git@github.com/'+project]);
  for (const flags of [[],['--push']]){
    const list=lines(git(repo,'remote','get-url',...flags,'--all','origin'));
    check(list.length===1&&urls.has(list[0].replace(/\.git$/,'')),'unexpected-origin');
  }
}
export function remoteHead(cwd,project,branch) {
  const ref='refs/heads/'+branch;
  const out=command(cwd,'git',['ls-remote','--exit-code','--refs','https://github.com/'+project+'.git',ref],{timeout:20000});
  const [oid,name]=out.toString().trim().split(/\s+/);
  check(name===ref&&/^[a-f0-9]{40}$/.test(oid),'remote-head');
  return oid;
}
function visibility(cwd,project) {
  return command(cwd,'gh',['api','--hostname','github.com','repos/'+project,'--jq','.visibility'],{timeout:20000}).toString().trim();
}
export function checkPublicRepos(cwd,read=visibility) {
  for(const project of Object.values(projects)) check(read(cwd,project)==='public','not-public');
}
const handover=new Set(['docs/ASTRA-OWNER-GROUP-BRIDGE.md','docs/ASTRA-V5-RELEASE-PLAN.md','docs/GITHUB-ISSUES-PR-V5-AUDIT.md','docs/V5-SYNC-IO-BASELINE85.csv']);
export function sourceLock(repo){
  check(lines(git(repo,'branch','--show-current'))[0]==='main','source-not-main');
  const untracked=nul(git(repo,'status','--porcelain=v1','-z','--untracked-files=all'));
  check(untracked.every(row=>row.startsWith('?? ')&&handover.has(row.slice(3))),'dirty-source');
  const outside=Object.fromEntries(untracked.map(row=>[row.slice(3),hash(fs.readFileSync(path.join(repo,row.slice(3))))]));
  return {commit:rev(repo,'HEAD'),outside};
}
export function sourcePrivacy(repo){
  const stats={tracked:0,personalPaths:0,credentialFiles:0};
  const local=/(?:[a-z]:[\\/](?:users|documents and settings)[\\/](?!public[\\/]|default[\\/]|[<$])[^\s\\/]+|\/(?:Users|home)\/(?!runner\/|[<$])[^\s/]+)\//i;
  const sensitive=/(?:^-----BEGIN (?:RSA |OPENSSH |EC )?PRIVATE KEY-----$|\bgh[pousr]_[A-Za-z0-9]{36,}\b|\bAKIA[A-Z0-9]{16}\b|\bsk-(?:proj-)?[A-Za-z0-9_-]{40,}\b|https?:\/\/[^/\s:@]+:[^/\s:@]+@)/m;
  for(const name of nul(git(repo,'ls-files','-z'))){
    const p=path.join(repo,name);
    check(fs.lstatSync(p).isFile(),'linked-source-file');
    const bytes=fs.readFileSync(p);
    stats.tracked++;
    if(bytes.subarray(0,8192).includes(0)) continue;
    const value=bytes.toString('utf8');
    if(name.startsWith('docs/')&&local.test(value.replaceAll('\\','/'))) stats.personalPaths++;
    // Known synthetic fixture from the immutable v4.9.10 tree. Any byte change invalidates the classification.
    const fixture=name==='compat/scripts/test-slang-v2.mjs'&&hash(bytes)==='f61daa141d7477f27b756ef207d2fbd5303b9837d9aa7ad5b99c0cd69c392397';
    const text=name.endsWith('/docs/guides/PRIVACY.md')?value.replace('https://' + 'user:pass@host',''):value;
    if(!fixture&&sensitive.test(text)) stats.credentialFiles++;
  }
  return stats;
}
export function childEnvironment(dir) {
  const env={...process.env,HAKIMI_STRICT_NO_SKIP:'1',QQ_CAT_SIDECAR_MODE:'0'};
  for(const k of Object.keys(env)){
    if(/^(?:HAKIMI_(?!STRICT_NO_SKIP$)|AGY_|BOT_AGY_|ANTIGRAVITY_|NODE_OPTIONS|NODE_TEST_CONTEXT|GH_|GITHUB_)|_(?:API_KEY|TOKEN|SECRET|PASSWORD)$/i.test(k))delete env[k];
  }
  for(const key of ['HOME','USERPROFILE','LOCALAPPDATA','APPDATA','XDG_CONFIG_HOME','QQ_CAT_DATA_DIR']){
    env[key]=path.join(dir,key==='USERPROFILE'?'HOME':key);
    fs.mkdirSync(env[key],{recursive:true});
  }
  return env;
}
export function workspace(parent=tmpdir()){
  const dir=fs.mkdtempSync(path.join(fs.realpathSync(parent),'qa86-'));
  return {dir,cleanup(){
    check(fs.realpathSync(dir)===dir&&path.dirname(dir)===fs.realpathSync(parent)&&/^qa86-[\w-]{6}$/.test(path.basename(dir)),'unsafe-cleanup');
    fs.rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:200});
  }};
}

// The writer callback is never reachable in a dry run. A resumed operation must
// still match its prior approval and both remote heads before every write.
export async function deliverPair({proposal,approved,readHead,write,record,verify,completed=false}) {
  for(const field of ['target','source','publicBase','privateBase','tree','artifact']) {
    check(proposal[field]&&proposal[field]===approved[field],'approval-mismatch');
  }
  function validateHeads(source) {
    verify();
    check(readHead('source')===source&&readHead('public')===proposal.publicBase,'branch-changed');
  }
  if(!completed){
    validateHeads(proposal.privateBase);
    write('source');
    check(readHead('source')===proposal.source,'source-write-unconfirmed');
    record('source');
  }
  validateHeads(proposal.source);
  write('public');
  check(readHead('public')===proposal.artifact,'public-write-unconfirmed');
  record('public');
}
