import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { createProtectedStage } from '../.runtime-ts/src/state-acl.mjs';

async function temporary(t) {
  const base=await fs.mkdtemp(join(tmpdir(),'archive-stage101-'));
  t.after(()=>fs.rm(base,{recursive:true,force:true,maxRetries:5}));
  return base;
}

test('new backup directories start private and propagate protection to a child file',async t=>{
  const root=await temporary(t);
  assert.equal(await createProtectedStage(root,'../invalid-'),null);
  const stage=await createProtectedStage(root,'.hakimi-partial-');
  assert.ok(stage);
  assert.deepEqual(await fs.readdir(stage),[]);
  const file=join(stage,'fixture.txt');
  await fs.writeFile(file,'synthetic');
  if(process.platform!=='win32') {
    assert.equal((await fs.stat(stage)).mode & 0o777,0o700);
    return;
  }
  const ps=join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
  const result=execFileSync(ps,['-NoProfile','-NonInteractive','-Command',`
    $ErrorActionPreference='Stop'
    $PSModuleAutoLoadingPreference='None'
    [Console]::Error.WriteLine('ACL probe: started')
    $dir=[IO.Directory]::GetAccessControl($env:TEST_STAGE)
    $file=[IO.File]::GetAccessControl($env:TEST_CHILD)
    if(!$dir.AreAccessRulesProtected){throw 'directory still inherits'}
    $current=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
    $expected=@($current,'S-1-5-18','S-1-5-32-544')
    foreach($acl in @($dir,$file)){
      $rules=$acl.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])
      foreach($entry in $rules){
        if($entry.AccessControlType -eq 'Allow' -and $expected -notcontains $entry.IdentityReference.Value){throw 'unexpected access'}
      }
      foreach($id in $expected){
        $grants=@($rules.Where({$_.IdentityReference.Value -eq $id -and $_.AccessControlType -eq 'Allow' -and $_.FileSystemRights -eq 'FullControl'}))
        if(!$grants.Count){throw 'grant missing'}
      }
    }
    [Console]::Error.WriteLine('ACL probe: checked')
    [Console]::Write('verified')
  `],{windowsHide:true,encoding:'utf8',timeout:20000,env:{SystemRoot:process.env.SystemRoot,windir:process.env.SystemRoot,TEST_STAGE:stage,TEST_CHILD:file}});
  assert.equal(result,'verified');
});

test('an unexpected child blocks stage hardening and is not deleted by cleanup',async t=>{
  const root=await temporary(t);
  const make=fs.mkdtemp;
  let child;
  t.mock.method(fs,'mkdtemp',async name=>{
    const stage=await make(name);
    child=join(stage,'unexpected');
    await fs.writeFile(child,'keep');
    return stage;
  });
  await assert.rejects(createProtectedStage(root,'.hakimi-upgrade-'));
  assert.equal(await fs.readFile(child,'utf8'),'keep');
});

test('staging rejects link substitution and leaves its target untouched',async t=>{
  const root=await temporary(t);
  const target=join(root,'original');
  await fs.mkdir(target);
  await fs.writeFile(join(target,'fixture'),'keep');
  const make=fs.mkdtemp;
  t.mock.method(fs,'mkdtemp',async name=>{
    const stage=await make(name);
    await fs.rmdir(stage);
    await fs.symlink(target,stage,'junction');
    return stage;
  });
  const failure=await createProtectedStage(root,'.hakimi-upgrade-').catch(error=>{
    assert.ok(['ENOTDIR','EPERM','EINVAL'].includes(error.code));
    return null;
  });
  assert.equal(failure,null);
  assert.equal(await fs.readFile(join(target,'fixture'),'utf8'),'keep');
});
