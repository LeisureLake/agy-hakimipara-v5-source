// Exercise the packaged settings form in a temporary, offline browser profile.
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';

const base = resolve('.runtime-ts/public');
const read = file => readFileSync(join(base, file), 'utf8');
const browser = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const setup = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' file:; style-src 'unsafe-inline' file:; img-src data: file:; font-src file:; connect-src 'none'; form-action 'none'">
<script>
window.fetch = async () => Response.json({ok:true,data:{},config:{},items:[],messages:[],sessions:[]});
window.addEventListener('load', () => setTimeout(() => {
  const result = [];
  const report = document.createElement('output');
  report.id = 'formAudit';
  try {
    const selector = document.getElementById('v2TtsEngine');
    for (const engine of Array.from(selector.options, item => item.value)) {
      for (const fallbackToSystem of [true, false]) {
        const expected = {engine, rate:'+17%', pitch:'-5Hz', fallbackToSystem, strictRoleVoice: !fallbackToSystem};
        fillTtsConfigForm(expected);
        syncTtsEnginePanels();
        const actual = collectTtsConfigFromForm();
        const mismatches = Object.keys(expected).filter(k=>actual[k]!==expected[k]);
        if (document.getElementById('v2TtsEdgePanel').hidden !== (engine!=='edge')) mismatches.push('edge panel');
        result.push({engine,mismatches});
      }
    }
    report.textContent = JSON.stringify(result);
  } catch (error) {report.textContent=JSON.stringify({error:error.message});}
  document.body.append(report);
},500));
</script>`;
const html = read('console.html')
  .replace(/<!-- @include (partials\/[\w-]+\.html) -->/g, (_, name) => read(name))
  .replace(/(src|href)="\/((?:views|styles)\/[\w.-]+)"/g, (_, key, name) => key + '="' + pathToFileURL(join(base, name)).href + '"')
  .replace('<head>', '<head>' + setup);
const dir = mkdtempSync(join(tmpdir(), 'forms75-'));
try {
  const file = join(dir, 'index.html');
  writeFileSync(file, html);
  for (const width of [390,1440]) {
    const output = execFileSync(browser, ['--headless=new','--no-first-run','--disable-background-networking',
      '--disable-extensions','--disable-gpu','--user-data-dir=' + join(dir, 'profile-' + width),
      '--window-size=' + width + ',900','--virtual-time-budget=1500','--dump-dom',pathToFileURL(file).href],
      { windowsHide:true, encoding:'utf8', timeout:30000, maxBuffer:8e6, stdio:['ignore','pipe','pipe'] });
    const rows = JSON.parse(output.match(/<output id="formAudit">([^<]*)<\/output>/)?.[1] || 'null');
    assert.ok(Array.isArray(rows) && rows.length >= 20, JSON.stringify(rows));
    assert.deepEqual(rows.filter(r=>r.mismatches.length), []);
    console.log({width, cases:rows.length});
  }
} finally {
  rmSync(dir, {recursive:true, force:true, maxRetries:5});
}
