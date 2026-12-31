import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {check,command,git,hash,json,lines,nul,releaseTag,rev,singer} from './release-control.mjs';

const runtimePlugin='cat-workspace/.agents/plugins/qq-cat-runtime/';
const pluginFiles=['guard-hook.mjs','hooks.json','mcp_config.json','plugin.json'].map(file=>runtimePlugin+file);
const roots=new Set(['.github','assets','cat-workspace','desktop','docs','extensions','hooks','market-catalog','mods','public','roles','scripts','sidecars','skills','src']);
const top=new Set(['.coderabbit.yaml','.gitattributes','.gitignore','.npmrc','CHANGELOG.md','LICENSE','NOTICE.md','README.md','RULES.md','SECURITY.md','config.example.json','hooks.json','mcp_config.json','package-lock.json','package.json','plugin.json','一键停止猫猫.bat','一键启动猫猫.bat','打开猫猫控制台.bat']);
export function validArtifactPath(name) {
  if(typeof name!=='string'||!name||/[\x00-\x1f\\:]/.test(name)||path.isAbsolute(name)) return false;
  const parts=name.split('/');
  if(parts.some(seg=>!seg||/[. ]$/.test(seg)||/^(?:\.git|\.data|\.env.*|config\.json|\.local-build\.json|node_modules|audio|state|logs|\.cache|.*\.(?:log|sqlite|pem|key|bak))$/i.test(seg))) return false;
  if(name.startsWith(runtimePlugin))return pluginFiles.includes(name);
  if(name.startsWith('docs/')&&/architecture\d+|audit|astra-/i.test(name))return false;
  return parts.length>1?roots.has(parts[0]):top.has(name);
}
function exactList(a,b) {
  return new Set(a).size===a.length&&a.length===b.length&&[...a].sort().every((name,i)=>name===b[i]);
}
function readObject(repo,refs) {
  const raw=command(repo,'git',['--no-replace-objects','cat-file','--batch'],{input:refs.join('\n')+'\n'});
  let offset=0;
  const data=refs.map(()=>{
    const index=raw.indexOf(10,offset);
    const info=/^([a-f0-9]{40}) blob (\d+)$/.exec(raw.toString('ascii',offset,index));
    check(info,'invalid-blob');
    const length=Number(info[2]);
    const bytes=raw.subarray(index+1,index+1+length);
    offset=index+length+2;
    check(raw[offset-1]===10&&createHash('sha1').update('blob '+length+'\0').update(bytes).digest('hex')===info[1],'incomplete-blob');
    return bytes;
  });
  check(offset===raw.length,'trailing-blob-data');
  return data;
}
export function pinned(repo){
  check(rev(repo,'v4.9.10^{commit}')===releaseTag&&rev(repo,singer+'^{commit}')===singer,'tag-mismatch');
  const suites=JSON.parse(git(repo,'show',releaseTag+':package.json')).scripts.test.trim().split(/\s+/).slice(2);
  const fixtures=nul(git(repo,'ls-tree','-rz','--name-only',releaseTag,'--','scripts/helpers','scripts/fixtures'));
  check(suites.length===196&&new Set(suites).size===196&&suites.includes('src/core/session-router.test.mjs')&&fixtures.length===8,'tag-inventory');
  const files=[...suites,...fixtures];
  const blobs=readObject(repo,files.map(name=>releaseTag+':'+name));
  const originals=new Map(files.map((file,i)=>[file,blobs[i]]));
  return {suites,fixtures,originals};
}
export const fixedSuite='scripts/test-second-batch.mjs';
const fixedHash='f770db3acf6309a62ca4493a23bb1a66c5694778e7c6e732e4c9db484f163402';

export function mainEdits(repo,base) {
  const fork=git(repo,'merge-base',base,'refs/remotes/origin/beta').toString().trim();
  const names=nul(git(repo,'diff','--no-renames','--name-only','-z',fork,base));
  // Retain #374 even after the two branches share the fix.
  if(!names.includes(fixedSuite))names.push(fixedSuite);
  const blobs=readObject(repo,names.map(name=>base+':'+name));
  return new Map(names.map((name,i)=>[name,blobs[i]]));
}

export function preserveMain(files,edits) {
  for(const [name,bytes] of edits) {
    if(name===fixedSuite && files.has(name) && hash(bytes)===fixedHash) files.set(name,bytes);
    check(files.get(name)?.equals(bytes),'main-conflict-'+name);
  }
  return [...edits.keys()];
}

export function validateRegression(report,pin){
  check(report.commit===releaseTag&&report.registry===singer&&exactList(report.results.map(r=>r.file),[...pin.suites].sort()),'wrong-suite-inventory');
  for(const row of report.results) {
    const c=row.counts;
    check(row.code===0&&row.timedOut===false&&row.signal===null&&c&&c.tests===c.pass,'suite-failure');
    for(const key of ['fail','skipped','cancelled','todo']) check((c[key]??0)===0,'incomplete-suite');
  }
  if(report.hashes) for(const [file,bytes] of pin.originals)check(hash(bytes)===report.hashes[file],'tag-bytes');
  if(report.fixtureHashes) for(const file of pin.fixtures)check(hash(pin.originals.get(file))===report.fixtureHashes[file],'fixture-mismatch');
}
function safeFile(root,name){
  check(validArtifactPath(name),'unsafe-package-file');
  const file=path.join(root,name);
  check(fs.realpathSync(file)===path.join(fs.realpathSync(root),name)&&fs.lstatSync(file).isFile(),'linked-package-file');
  return fs.readFileSync(file);
}
export function fingerprint(files) {
  const digest=createHash('sha256');
  for(const [name,bytes] of [...files].sort(([a],[b])=>a<b?-1:a>b?1:0))digest.update(name+'\0'+hash(bytes)+'\n');
  return digest.digest('hex');
}
export function assembleFiles(source,pin) {
  const app=path.join(source,'.runtime-ts');
  const manifest=json(path.join(source,'dist/standalone.json'));
  check(!manifest.omitted.length,'missing-runtime');
  const names=[...lines(fs.readFileSync(path.join(source,'baseline.txt'))),...manifest.additions,...manifest.generatedAssets];
  check(new Set(names).size===names.length,'duplicate-build-entry');
  const files=new Map();
  for(const name of names){
    if(pin.originals.has(name))continue;
    check(!name.startsWith('scripts/test-'),'unexpected-test');
    files.set(name,safeFile(app,name));
  }
  const pkg=JSON.parse(files.get('package.json'));
  check(pkg.version.startsWith('5.')&&exactList(pkg.scripts.test.trim().split(/\s+/).slice(2),[...pin.suites].sort()),'test-command');
  check(files.has('.github/workflows/ci.yml')&&files.has('scripts/run-tests.mjs')&&pluginFiles.every(file=>files.has(file)),'missing-package-entry');
  for(const [file,content] of pin.originals)files.set(file,content);
  return files;
}
export async function verifyInstall(root,oldFile,includeDeps) {
  for(const file of [oldFile,path.join(root,'src/install-manifest.js')]){
    const mod=await import(pathToFileURL(file));
    mod.verifyPluginRuntimeFiles(root,{requireFull:true,includeDeps});
  }
  const consolePage=safeFile(root,'public/console.html').toString();
  const paths=[...consolePage.matchAll(/(?:src|href)=["']\/(views|styles|partials)\/([^"'?#]+)["'?#]/g)].map(m=>'public/'+m[1]+'/'+m[2]);
  check(paths.includes('public/views/ops-hub.js')&&paths.every(name=>safeFile(root,name).length>0),'console-assets');
  return {old:true,current:true,includeDeps,consoleAssets:paths.length};
}
export function createStage({scratch,repo,base,files,pin}){
  const bare=path.join(scratch,'release.git');
  const work=path.join(scratch,'app');
  git(scratch,'clone','--bare','--local','--no-hardlinks','--no-checkout',repo,bare);
  git(bare,'worktree','add','--detach','--no-checkout',work,base);
  check(rev(work,'HEAD')===base&&fs.realpathSync(work)===work&&fs.readdirSync(work).join()==='.git','invalid-worktree');
  git(work,'config','core.quotePath','false');
  git(work,'config','core.autocrlf','false');
  git(work,'config','core.excludesFile',path.join(scratch,'no-ignore'));
  // Keep the base index, including the repository's tracked built-in roles.
  git(work,'read-tree','--reset',base);
  const old=nul(git(work,'ls-tree','-rz','--name-only',base));
  const removed=old.filter(name=>!files.has(name));
  check(!removed.length,'unexpected-public-deletions');
  for(const [name,bytes] of files) {
    check(validArtifactPath(name),'unsafe-stage-path');
    const dest=path.join(work,name);
    fs.mkdirSync(path.dirname(dest),{recursive:true});
    fs.writeFileSync(dest,bytes,{flag:'wx'});
  }
  git(work,'add','--all','--','.');
  git(work,'add','-f','--',...pluginFiles);
  const names=nul(git(work,'ls-files','-z'));
  check(exactList(names,[...files.keys()].sort()),'stage-inventory');
  const staged=readObject(work,names.map(file=>':'+file));
  let normalized=0;
  for(const [i,name] of names.entries()){
    const expected=files.get(name);
    if(expected.equals(staged[i]))continue;
    check(!pin.originals.has(name)&&/\.(?:m?js|sh|md|json|toml|py)$/.test(name)&&Buffer.from(expected.toString().replaceAll('\r\n','\n')).equals(staged[i]),'stage-bytes');
    normalized++;
  }
  const changes=lines(git(work,'diff','--cached','--name-status','--no-renames',base)).map(s=>s[0]);
  check(changes.every(c=>c==='A'||c==='M'),'unexpected-public-diff');
  const tree=rev(work,git(work,'write-tree').toString().trim());
  const clean=path.join(scratch,'staged');
  fs.mkdirSync(clean);
  git(work,'checkout-index','--all','--prefix='+clean.replaceAll('\\','/')+'/');
  for(const [i,file] of names.entries())check(safeFile(clean,file).equals(staged[i]),'checkout-mismatch');
  const summary={tree,normalized,tracked:names.length,added:changes.filter(c=>c==='A').length,modified:changes.filter(c=>c==='M').length,deleted:0,
    fingerprint:fingerprint(new Map(names.map((name,i)=>[name,staged[i]]))),originalTests:pin.suites.filter(name=>files.get(name).equals(pin.originals.get(name))).length,fixtures:pin.fixtures.length};
  return {work,clean,summary};
}
