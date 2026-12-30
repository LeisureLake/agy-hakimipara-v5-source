import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';

// Offline component check. Use a fresh profile and only synthetic memory records.
const chrome = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const assets = resolve('.runtime-ts/public');
const read = (name) => readFileSync(join(assets, name), 'utf8');
const asset = (name) => pathToFileURL(join(assets, name)).href;
const styles = [...read('console.html').matchAll(/<link rel="stylesheet" href="\/(styles\/[^"]+)">/g)].slice(
  0,
  8,
);
const views = ['memory-formatters', 'memory-avatars', 'memory', 'v5-memory-groups', 'memory-audit-wiki'];
const scripts = [...read('console.html').matchAll(/<script src="\/views\/([\w-]+)\.js" defer><\/script>/g)]
  .map(match => match[1]).filter(name => views.includes(name));
assert.deepEqual(scripts, views, 'Memory scripts must be present once in console loading order');
const core = read('views/core.js');
const patch = core.match(/function patchHtmlIfChanged\([\s\S]*?\n\}/)?.[0];
assert.ok(patch);
const preserve = core.match(/function withPreservedScroll\([\s\S]*?\n\}/)?.[0];
assert.ok(preserve);
const page = `<!doctype html><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src file: 'unsafe-inline'; style-src file: 'unsafe-inline'; img-src data:; font-src file:">
${styles.map(([, name]) => '<link rel="stylesheet" href="' + asset(name) + '">').join('\n')}
<div id="episodeRows" class="mem-fact-list" style="max-height:370px;margin-top:10px"></div>
<div id="affTableWrap" style="margin-top:12px;max-height:460px;overflow:auto"></div>
<div id="memGroupScopeList"></div>
<textarea id="memGroupSummaryInput"></textarea>
<button id="memSaveGroupSumBtn">Save</button>
<output id="result">pending</output>
<script>
const esc=String,showConsoleToast=()=>{};
const requests=[];
const api=(url,method,body)=>new Promise(resolve=>requests.push({url,body,resolve}));
${patch}
${preserve}
</script>
${views.map((name) => '<script src="' + asset('views/' + name + '.js') + '"></script>').join('\n')}
<script>
(async()=>{
const output=document.getElementById('result');
function check(ok,name){if(!ok)throw Error(name);}
try{
const card=createEpisodeCard({id:2,start:'10:00',end:'10:10',note:'example',count:4},'group:10',episodeReq,async()=>{});
document.getElementById('episodeRows').append(card);
const edit=card.querySelectorAll('button')[1];
edit.click();
const input=card.querySelector('textarea'),save=input.nextElementSibling;
input.value='draft';
save.click();save.click();
check(requests.length===1 && save.disabled && requests[0].body.note==='draft','double submit');
requests[0].resolve({ok:false,error:'offline'});
await new Promise(resolve=>setTimeout(resolve,0));
check(input.isConnected && input.value==='draft' && !save.disabled,'retain draft');
check(save.offsetWidth>0 && save.nextElementSibling.offsetWidth>0,'visible controls');
for(const node of [input,save,save.nextElementSibling]){
 const rect=node.getBoundingClientRect();
 check(rect.width>0 && rect.height>0 && rect.left>=0 && rect.right<=innerWidth,'editor overflow');
}
save.nextElementSibling.click();
check(!edit.disabled && !input.isConnected,'cancel');
const table=document.getElementById('affTableWrap');
const data={profiles:[{userId:'123',groupId:'wechat:private',nickname:'Demo',affinity:12}]};
renderAffectionTable(table,data,collectMemScopes(data));
const slider=table.querySelector('[data-aff-slider]');
slider.value='42';
slider.dispatchEvent(new Event('input'));
check(table.querySelector('[data-aff-num]').value==='42','slider');
check(document.documentElement.scrollWidth<=innerWidth,'page overflow');
check(table.clientWidth>0 && table.querySelector('tr[data-aff-uid]').dataset.affGid==='wechat:private','scope');
memUiState.overview={groups:['qq:group:17','wechat:group:17','wechat:private']};
const first=loadMemGroupTab();
requests[1].resolve({ok:true,scope:'global',summary:'previous'});
await first;
const field=document.getElementById('memGroupSummaryInput');
const submit=document.getElementById('memSaveGroupSumBtn');
check(field.value==='previous' && !submit.disabled,'initial group detail');
const groups=document.querySelectorAll('[data-gscope-select]');
check(groups.length===3,'private groups excluded');
groups[1].click();
groups[2].click();
submit.click();
check(!field.value && submit.disabled && requests.length===4,'switch lock');
requests[3].resolve({ok:true,scope:'wechat:group:17',summary:'current'});
requests[2].resolve({ok:true,scope:'group:17',summary:'stale'});
await new Promise(resolve=>setTimeout(resolve,0));
check(field.value==='current' && !submit.disabled,'late reply');
field.value='x'.repeat(401);
submit.click();
check(requests.length===4,'oversized summary');
field.value='edited';
submit.click();submit.click();
check(requests.length===5 && requests[4].body.scope==='wechat:group:17','save target');
requests[4].resolve({ok:true});
await new Promise(resolve=>setTimeout(resolve,0));
check(field.defaultValue==='edited' && !submit.disabled,'saved summary');
const lists=['memV2FactList','memGroupArchivedList'].map(id=>{
 const list=document.createElement('div');
 list.id=id;
 list.className='mem-fact-list';
 list.style.cssText='height:120px;overflow:auto';
 document.body.append(list);
 return list;
});
const rows=Array.from({length:12},(_,i)=>({id:i+1,content:'Test row '+i,updated_at:1000,category:'demo'}));
Object.assign(memUiState.groupDetail,{facts:rows,archivedFacts:rows.map(row=>({...row,id:row.id+20}))});
renderMemFactsList();
lists[0].scrollTop=60;
lists[1].scrollTop=90;
renderMemFactsList();
check(lists[0].scrollTop===60 && lists[1].scrollTop===90,'fact and archive scroll positions');
output.textContent='passed '+innerWidth;
}catch(e){output.textContent=String(e.stack||e)}
parent.postMessage(output.textContent,'*');
})();
</script>`;
const dir = mkdtempSync(join(tmpdir(), 'memory-ui-'));
try {
  const file = join(dir, 'fixture.html');
  const child = join(dir, 'component.html');
  writeFileSync(child, page);
  // Chrome windows have a platform-specific minimum width. Size the component viewport directly.
  for (const width of [390, 1280]) {
    writeFileSync(
      file,
      `<!doctype html><output id="result">pending</output>
<script>addEventListener('message',e=>{if(e.source===frames[0])document.getElementById('result').textContent=e.data})</script>
<iframe width="${width}" height="800" src="component.html"></iframe>`,
    );
    const html = execFileSync(
      chrome,
      [
        '--headless',
        '--no-first-run',
        '--disable-background-networking',
        '--disable-extensions',
        '--disable-gpu',
        '--user-data-dir=' + join(dir, 'profile'),
        '--window-size=' + width + ',840',
        '--virtual-time-budget=1000',
        '--dump-dom',
        pathToFileURL(file).href,
      ],
      { windowsHide: true, encoding: 'utf8', timeout: 30000, stdio: ['ignore', 'pipe', 'pipe'] },
    );
    const result = html.match(/<output id="result">([^<]*)<\/output>/)?.[1];
    console.log(result);
    assert.equal(result, 'passed ' + width);
  }
} finally {
  rmSync(dir, { force: true, recursive: true, maxRetries: 5, retryDelay: 200 });
}
