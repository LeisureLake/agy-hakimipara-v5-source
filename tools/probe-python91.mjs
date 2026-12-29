// Read-only interpreter checks. No extension code, pip, audio devices or real calls.
import {mkdtempSync,rmSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {stripSensitiveEnv} from '../.runtime-ts/src/plugin-host.js';
const dir=mkdtempSync(path.join(os.tmpdir(),'call91-'));
const program=`import sys,struct,json,importlib
out={'version':list(sys.version_info[:3]),'bits':struct.calcsize('P')*8}
for name in ['tkinter','venv','ssl']:
 try: importlib.import_module(name);out[name]=True
 except Exception: out[name]=False
print(json.dumps(out))`;
try {
 const variants=[['legacy313','py.exe',['-3.13']],['legacy312','py.exe',['-3.12']]];
 for(const [index,file] of process.argv.slice(2).entries()){
  if(!path.isAbsolute(file))throw Error('Provide absolute interpreter or launcher path');
  variants.push(['explicit'+index,file,path.basename(file).toLowerCase()==='py.exe'?['-3.13']:[]]);
 }
 for(const [name,exe,args] of variants){
  for(const sandbox of [false,true]){
   const opts={cwd:dir,windowsHide:true,timeout:10000,encoding:'utf8',
    env:sandbox?stripSensitiveEnv(process.env,{sandboxHomeDir:dir}):undefined};
   const version=spawnSync(exe,[...args,'-V'],opts);
   const r=spawnSync(exe,[...args,'-I','-c',program],opts);
   const result=r.status===0?JSON.parse(r.stdout):{};
   const ready=result.version?.slice(0,2).join('.')==='3.13'&&result.bits===64&&result.tkinter&&result.venv&&result.ssl;
   console.log(JSON.stringify({name,sandbox,versionExit:version.status,exit:r.status,error:r.error?.code,...result,ready}));
  }
 }
}finally{rmSync(dir,{recursive:true,force:true})}
