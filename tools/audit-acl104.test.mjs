import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,mkdir,rm,symlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {hardenDir,hardenFile,isHardened} from '../.runtime-ts/src/state-acl.mjs';

async function fixture(t){
 const base=await mkdtemp(join(tmpdir(),'acl104-'));
 t.after(()=>rm(base,{recursive:true,force:true,maxRetries:3}));
 return base;
}

test('state ACL protects directory, children and new files; standalone file can be hardened',async t=>{
 const dir=join(await fixture(t),"state [1] ' test");
 await mkdir(join(dir,'nested'),{recursive:true});
 const file=join(dir,'nested','test');
 await writeFile(file,'sample');
 const res=hardenDir(dir);
 t.diagnostic(res.detail);
 assert.equal(res.ok,true);
 assert.equal(isHardened(dir),true);
 assert.equal(await readFile(file,'utf8'),'sample');
 const fresh=join(dir,'new');
 await writeFile(fresh,'new');
 if(process.platform==='win32'){
  const check=execFileSync(join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe'),
   ['-NoProfile','-NonInteractive','-Command',String.raw`
    $ErrorActionPreference='Stop'
    $PSModuleAutoLoadingPreference='None'
    [Console]::Error.WriteLine('ACL probe: started')
    $owners=@([Security.Principal.WindowsIdentity]::GetCurrent().User.Value,'S-1-5-18','S-1-5-32-544')
    foreach($name in @($env:OLD,$env:FRESH)){
      $acl=[IO.File]::GetAccessControl($name)
      $rules=$acl.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])
      if($rules.Count -eq 0){throw 'no grants'}
      foreach($r in $rules){if($owners -notcontains $r.IdentityReference.Value){throw 'unexpected grant'}}
      foreach($id in $owners){
        if(!($rules.Where({$_.IdentityReference.Value -eq $id -and $_.AccessControlType -eq 'Allow' -and $_.FileSystemRights -eq 'FullControl'}))){throw 'missing grant'}
      }
    }
    [Console]::Error.WriteLine('ACL probe: checked')
    [Console]::Write('verified')
   `],{encoding:'utf8',windowsHide:true,timeout:20000,env:{SystemRoot:process.env.SystemRoot,windir:process.env.SystemRoot,OLD:file,FRESH:fresh}});
  assert.equal(check,'verified');
 }
 assert.equal(hardenFile(file).ok,true);
 assert.equal(isHardened(file),true);
 assert.equal(await readFile(file,'utf8'),'sample');
 assert.equal(isHardened(join(dir,'absent')),false);
 if(res.detail==='Windows .NET ACL'){
  const external=await fixture(t);
  const marker=join(external,'marker');
  await writeFile(marker,'untouched');
  await symlink(external,join(dir,'linked'),'junction');
  assert.equal(hardenDir(dir).ok,false);
  assert.equal(await readFile(marker,'utf8'),'untouched');
 }

});

test('invalid target remains absent and cannot be reported as protected',async t=>{
 const base=await fixture(t);
 const missing=join(base,'absent');
 assert.equal(hardenDir(missing).ok,false);
 assert.equal(hardenFile(missing).ok,false);
 await assert.rejects(readFile(missing),{code:'ENOENT'});
});
