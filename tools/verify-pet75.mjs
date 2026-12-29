// Exercise the packaged pet renderer in Chrome, with a local fake desktop binding.
import { rendererSource } from '../.runtime-ts/sidecars/pet/lib/renderer-source.mjs';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';

const dir = mkdtempSync(join(tmpdir(), 'pet75-'));
const browser = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
try {
  const modes = [{}, { desktop: true }, { standalone: true }, { embedded: true }];
  const cases = modes.map(mode => rendererSource(mode).source);
  const test = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src file: 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:">
<body><output id="result"></output><script>
const fatal = [];
const hosts = [];
window.__hagemiCall = text => {
  const event = JSON.parse(text);
  if (event.type === 'error') fatal.push(event.message);
  if (event.type === 'ready') hosts.push(event.host);
};
window.onerror = message => fatal.push(message);
(async () => {
  for (const source of ${JSON.stringify(cases).replaceAll('<', '\\u003c')}) {
    const script = document.createElement('script');
    script.textContent = source;
    document.body.append(script);
    await new Promise(r=>setTimeout(r,60));
    const pet = window.__hagemiPet;
    if (!pet || document.querySelectorAll('#hagemi-pet-host').length!==1) throw Error('mount');
    pet.openPanel();
    pet.receive({t:'settings',settings:{size:'s'}});
    pet.openChat();
    pet.receive({t:'chat',chat:{messages:[],busy:false,model:'offline'}});
    pet.receive({t:'settings',settings:{hidden:true}});
    pet.dispose();
    pet.dispose();
    if (document.querySelector('#hagemi-pet-host')) throw Error('dispose');
  }
})().catch(e=>fatal.push(String(e))).finally(()=>{
  document.querySelector('#result').textContent=JSON.stringify({hosts,fatal});
});
</script>`;
  const file = join(dir, 'index.html');
  writeFileSync(file, test);
  const dom = execFileSync(browser, ['--headless=new','--no-first-run','--disable-background-networking',
    '--disable-extensions','--disable-gpu','--user-data-dir=' + join(dir, 'profile'),
    '--virtual-time-budget=2400','--dump-dom',pathToFileURL(file).href],
    { windowsHide:true, encoding:'utf8', timeout:30000, maxBuffer:8e6, stdio:['ignore','pipe','pipe'] });
  const result = JSON.parse(dom.match(/<output id="result">([^<]+)<\/output>/)?.[1] || '{}');
  assert.deepEqual(result.fatal, []);
  assert.deepEqual(result.hosts, ['window', 'desktop', 'preview', 'pane']);
  console.log(result);
} finally {
  rmSync(dir, {recursive:true, force:true, maxRetries:5});
}
