// Load the packaged console in a temporary Chrome profile. No bridge, live state or network.
import fs from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';

const chrome=process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const base=resolve('.runtime-ts/public');
const read=p=>fs.readFileSync(join(base,p),'utf8');
const names=[];
const prepare=`<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' file:; style-src 'unsafe-inline' file:; img-src data: file:; font-src file:; connect-src 'none'; form-action 'none'">
<script>
(() => {
  const loaded=[],errors=[];
  document.addEventListener('load',e=>{
    if(e.target.tagName==='SCRIPT' && e.target.src) loaded.push(e.target.src.split('/').pop());
  },true);
  window.addEventListener('error',e=>{ if(e.message)errors.push([e.filename.split('/').pop(),e.lineno,e.error?.name||'Error']); });
  window.addEventListener('unhandledrejection',e=>errors.push(['promise',0,e.reason?.name||'Error']));
  window.fetch=async()=>Response.json({ok:true,data:{},config:{},items:[],messages:[],sessions:[]});
  window.addEventListener('load',()=>setTimeout(()=>{
    const output=document.createElement('output');
    output.id='offlineAudit';
    output.textContent=JSON.stringify({loaded,errors,sections:document.querySelectorAll('[id^="section-"]').length});
    document.body.append(output);
  },500));
})();
</script>`;
const html=read('console.html').replace(/<!-- @include (partials\/[\w-]+\.html) -->/g,(_,file)=>read(file))
  .replace(/<script src="\/(views\/[\w.-]+\.js)"/g,(_,file)=>{
    names.push(file.split('/').pop());
    return '<script src="'+pathToFileURL(join(base,file)).href+'"';
  }).replace(/href="\/(styles\/[\w.-]+\.css)"/g,(_,file)=>'href="'+pathToFileURL(join(base,file)).href+'"')
  .replace('<head>','<head>'+prepare);
const temp=fs.mkdtempSync(join(tmpdir(),'hakimi-console-offline-'));
try {
  const file=join(temp,'index.html');
  fs.writeFileSync(file,html);
  const reports=[];
  for(const width of [390,1440]){
    const dom=execFileSync(chrome,['--headless=new','--no-first-run','--disable-background-networking',
      '--disable-extensions','--disable-gpu','--user-data-dir='+join(temp,'profile-'+width),
      '--window-size='+width+',900','--virtual-time-budget=1400','--dump-dom',pathToFileURL(file).href],
      {windowsHide:true,encoding:'utf8',timeout:30000,maxBuffer:8e6,stdio:['ignore','pipe','pipe']});
    const out=dom.match(/<output id="offlineAudit">([^<]*)<\/output>/)?.[1];
    assert.ok(out,'console did not finish loading');
    const result=JSON.parse(out);
    console.log(JSON.stringify({width,scripts:result.loaded.length,sections:result.sections,errors:result.errors.slice(0,6)}));
    assert.ok(names.length>100 && result.sections>0);
    assert.deepEqual([...result.loaded].sort(),[...names].sort());
    assert.deepEqual(result.errors,[]);
    reports.push({width,...result});
  }
  fs.writeFileSync('docs/audit68-browser.json',JSON.stringify(reports,null,2)+'\n');
} finally {
  fs.rmSync(temp,{recursive:true,force:true,maxRetries:5,retryDelay:200});
}
