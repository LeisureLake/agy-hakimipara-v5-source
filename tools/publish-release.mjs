#!/usr/bin/env node
// Only --publish with an explicit verified dry-run id can reach the two remote writes.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {
  check,checkOrigin,checkPublicRepos,childEnvironment,command,deliverPair,git,json,parseOptions,
  projects,releaseTag,ReleaseError,remoteHead,rev,singer,sourceLock,sourcePrivacy,workspace,
} from './release-control.mjs';
import {assembleFiles,createStage,fingerprint,pinned,mainEdits,preserveMain} from './release-artifact.mjs';
import {recorder,sourceGates,stageGates} from './release-gates.mjs';

const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const repo=path.resolve(root,'../agyhakimipara');
const branches=target=>({source:'main',public:target});
const remote=(kind,target)=>remoteHead(root,projects[kind],branches(target)[kind]);
const remoteUrl=kind=>'https://github.com/'+projects[kind]+'.git';
const approvalPath=(id)=>{
  check(/^release-[\w-]{6}$/.test(id??''),'missing-approved-report');
  return path.join(root,'.data',id,'report.json');
};

function preflight(report,publish) {
  check(process.cwd()===root,'wrong-source-workdir');
  checkOrigin(root,projects.source);
  checkOrigin(repo,projects.public);
  report.source=sourceLock(root);
  report.privateBase=rev(root,'refs/remotes/origin/main');
  report.publicBase=rev(repo,'refs/remotes/origin/'+report.target);
  report.sourcePrivacy=sourcePrivacy(root);
  if(report.sourcePrivacy.personalPaths||report.sourcePrivacy.credentialFiles)report.blockers.push('source-privacy');
  // A detached local history prevents publication. Still collect every independent rehearsal gate.
  try { git(root,'merge-base','--is-ancestor',report.privateBase,report.source.commit); }
  catch { report.blockers.push('source-fast-forward-unverified'); }
  const pin=pinned(repo);
  report.original={tag:releaseTag,singer,suites:pin.suites.length,fixtures:pin.fixtures.length};
  try {
    checkPublicRepos(root);
    report.bothPublic=true;
  } catch {report.blockers.push('public-visibility-unverified');}
  report.remote={};
  for(const kind of ['source','public']) {
    try {
      report.remote[kind]=remote(kind,report.target);
      const expected=kind==='source'?report.privateBase:report.publicBase;
      if(report.remote[kind]!==expected&&!(report.resume&&kind==='source'&&report.remote.source===report.source.commit))
        report.blockers.push(kind+'-remote-base-changed');
    } catch {report.blockers.push(kind+'-remote-unverified');}
  }
  if(publish)check(!report.blockers.length,'publish-preflight');
  return pin;
}

function candidateWorkspace(report,temp,env) {
  const source=path.join(temp,'candidate');
  git(root,'clone','--local','--no-hardlinks','--no-checkout',root,source);
  git(source,'checkout','--detach',report.source.commit);
  check(rev(source,'HEAD')===report.source.commit&&!git(source,'status','--porcelain').length,'isolated-source-mismatch');
  if(process.platform==='win32'){
    const bin=process.env.HAKIMI_POSIX_BIN||path.join(root,'.data/posix-py/usr/bin');
    check(fs.existsSync(path.join(bin,'python3.exe')),'missing-posix-python');
    const link=path.join(source,'.data/posix-py/usr/bin');
    fs.mkdirSync(path.dirname(link),{recursive:true});
    fs.symlinkSync(fs.realpathSync(bin),link,'junction');
    env.HAKIMI_POSIX_BIN=fs.realpathSync(bin);
  }
  return source;
}

function makeCommit(work,report) {
  const date=git(root,'log','-1','--format=%cI',report.source.commit).toString().trim();
  return command(work,'git',['-c','user.name=Hakimi Release','-c','user.email=release@localhost',
    'commit-tree',report.stage.tree,'-p',report.publicBase,'-m','Build '+report.version+' from '+report.source.commit],
    {env:{GIT_AUTHOR_DATE:date,GIT_COMMITTER_DATE:date}}).toString().trim();
}

function verifyLocal(report) {
  checkOrigin(root,projects.source);
  checkOrigin(repo,projects.public);
  check(JSON.stringify(sourceLock(root))===JSON.stringify(report.source),'source-changed');
  check(rev(repo,'refs/remotes/origin/'+report.target)===report.publicBase,'public-reference-changed');
  check(rev(root,'refs/remotes/origin/main')===report.privateBase,'source-reference-changed');
}

async function publishPair(report,approved,work,save) {
  const readHead=kind=>remote(kind,report.target);
  const write=kind=>{
    const cwd=kind==='source'?root:work;
    const object=kind==='source'?report.source.commit:report.proposal.artifact;
    const ref='refs/heads/'+branches(report.target)[kind];
    check(rev(cwd,object+'^{commit}')===object,'invalid-publication-object');
    git(cwd,'push','--porcelain',remoteUrl(kind),object+':'+ref);
  };
  await deliverPair({
    proposal:report.proposal,approved:approved.proposal,readHead,write,completed:report.resume,
    verify(){verifyLocal(report);checkPublicRepos(root);},
    record(which){report.writes.push(which);save();},
  });
}

function approvedReport(){
  const initial=json(approvalPath(process.env.HAKIMI_APPROVED_RELEASE));
  check(initial.bothPublic===true&&initial.mode==='dry-run'&&initial.status==='passed'&&initial.proposal,'invalid-approval');
  const id=process.env.HAKIMI_RESUME_RELEASE;
  if(!id)return {initial,resume:false};
  const previous=json(approvalPath(id));
  check(previous.mode==='publish'&&previous.writes.join()==='source'&&
    JSON.stringify(previous.proposal)===JSON.stringify(initial.proposal),'invalid-resume');
  return {initial,resume:true};
}

export async function main(argv) {
  const {target,publish}=parseOptions(argv);
  const approval=publish?approvedReport():null;
  const report={mode:publish?'publish':'dry-run',target,status:'running',resume:approval?.resume??false,
    started:new Date().toISOString(),platform:process.platform,versions:{},gates:[],writes:[],blockers:[],destinations:projects};
  const data=path.join(root,'.data');
  fs.mkdirSync(data,{recursive:true});
  check(fs.realpathSync(data)===data,'unsafe-report-directory');
  const dir=fs.mkdtempSync(path.join(data,'release-'));
  const {gate,save}=recorder(report,dir);
  console.log('Evidence .data/'+path.basename(dir)+'/report.json');
  let temp;
  try{
    const pin=preflight(report,publish);
    save();
    temp=workspace(path.dirname(root));
    const scratch=temp.dir;
    const env=childEnvironment(path.join(scratch,'profile'));
    if(process.platform==='win32'){
      env.npm_config_cache=process.env.npm_config_cache||path.join(process.env.LOCALAPPDATA,'npm-cache');
      env.HAKIMI_TEST_SYSTEM_SPEECH='1';
    }
    const source=candidateWorkspace(report,scratch,env);
    // The isolated clone must sit next to the read-only historical repository.
    check(!fs.existsSync(path.join(scratch,'agyhakimipara')),'occupied-fixture-path');
    git(scratch,'clone','--local','--no-hardlinks','--no-checkout',repo,path.join(scratch,'agyhakimipara'));
    const oldFile=path.join(scratch,'legacy-manifest.mjs');
    fs.writeFileSync(oldFile,git(repo,'show',releaseTag+':src/install-manifest.js'),{flag:'wx'});
    const context={source,scratch,env,report,dir,gate,repo,pin,oldFile};
    report.runtimeInstall=await sourceGates(context);
    const files=assembleFiles(source,pin);
    if(target==='main') report.preserved=preserveMain(files,mainEdits(repo,report.publicBase));
    report.fingerprint=fingerprint(files);
    report.version=JSON.parse(files.get('package.json')).version;
    check(report.version===JSON.parse(files.get('plugin.json')).version&&report.version===JSON.parse(files.get('package-lock.json')).version,'version-mismatch');
    const stage=createStage({scratch,repo,base:report.publicBase,files,pin});
    report.stage=stage.summary;
    if(report.preserved?.length)git(stage.work,'diff','--cached','--exit-code',report.publicBase,'--',...report.preserved);
    await stageGates({...context,...stage});
    verifyLocal(report);
    report.proposal={source:report.source.commit,target,privateBase:report.privateBase,publicBase:report.publicBase,
      tree:stage.summary.tree,artifact:makeCommit(stage.work,report)};
    report.localChecks='passed';
    save();
    if(publish)await publishPair(report,approval.initial,stage.work,save);
    else for(const kind of ['source','public']){
      if(report.remote[kind])check(remote(kind,target)===report.remote[kind],'remote-changed-during-checks');
    }
    report.status=report.blockers.length?'blocked':'passed';
  } catch(error){
    report.status='failed';
    report.blockers.push(error instanceof ReleaseError?error.message:'unexpected-'+(error.code??error.name));
  } finally {
    try{temp?.cleanup();}catch{report.status='failed';report.blockers.push('cleanup-failed');}
    report.finished=new Date().toISOString();
    save();
    console.log(JSON.stringify({status:report.status,blockers:report.blockers,writes:report.writes,tree:report.stage?.tree}));
  }
  return report.status==='passed'?0:1;
}

if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url) {
  try{process.exitCode=await main(process.argv.slice(2));}
  catch(error){console.error(error instanceof ReleaseError?error.message:'invalid-release-environment');process.exitCode=1;}
}
