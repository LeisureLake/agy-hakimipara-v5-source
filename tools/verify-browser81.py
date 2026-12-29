"""Run the packaged console against local fixtures with Python Playwright and Chrome."""
import json
import re
import sys
import tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright

root = Path(".runtime-ts/public").resolve()
html = (root / "console.html").read_text(encoding="utf8")
html = re.sub(r"<!-- @include (partials/[\w-]+\.html) -->",
              lambda m: (root / m[1]).read_text(encoding="utf8"), html)
html = re.sub(r'(src|href)="/((?:views|styles)/[\w.-]+)"',
              lambda m: f'{m[1]}="{(root / m[2]).as_uri()}"', html)
html = html.replace("<head>", """<head>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' file:; style-src 'unsafe-inline' file:; img-src data: file:; font-src file:; connect-src 'none'; form-action 'none'">
<script>
window.savedLists = [];
window.fetch = async (url, options={}) => {
  const mock = {ok:true,data:{},config:{},items:[],messages:[],sessions:[],roles:[],groups:[],friends:[]};
  if (String(url).includes('api/whitelist') && options.body) savedLists.push(JSON.parse(options.body));
  if (String(url).includes('api/system/update-progress')) mock.progress = {stage:'error', error:'校验失败-fixture'};
  return Response.json(mock);
};
</script>""")

with tempfile.TemporaryDirectory() as work, sync_playwright() as pw:
    page_file = Path(work) / "index.html"
    page_file.write_text(html, encoding="utf8")
    browser = pw.chromium.launch(channel="chrome", headless=True, args=["--allow-file-access-from-files"])
    page = browser.new_page(offline=True)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    cdp = page.context.new_cdp_session(page)
    cdp.send("Profiler.enable")
    cdp.send("Profiler.startPreciseCoverage", {"callCount": True, "detailed": True})
    page.goto(page_file.as_uri())
    page.wait_for_timeout(500)
    page.evaluate("""async () => {
      const el = id => document.getElementById(id);
      const check = (ok, name) => { if (!ok) throw Error(name); };
      check(isPermActionDisabledInSocialV2('sendPoke', {tools: {sendPoke:false}}), 'poke denied');
      check(!isPermActionDisabledInSocialV2('sendPoke', {}), 'poke default');
      renderOwnerRhythm({circadian: {phase:'waking',wakeProgress:0.42}});
      check(el('v2OpCircadianBar').style.width === '42%', 'circadian');
      renderRefImages([{id:'fixture', name:'demo', isSelf:true, tags:[]}], {enabledCount:1});
      check(el('refImageStats').textContent.includes('demo'), 'reference summary');
      const overlay = document.querySelector('.modal-overlay.lg-modal-bound');
      overlay.classList.add('open');
      await new Promise(r => setTimeout(r, 40));
      check(overlay.classList.contains('open'), 'modal');
      overlay.classList.remove('open');
      el('obAllowGroups').value = '10001，10002';
      await saveWhitelistChanges();
      check(savedLists.at(-1)?.allow?.groups.join(',') === '10001,10002', 'whitelist');
      const failure = await Promise.race([
        UpdateDialog.prototype.waitForUpdate.call({}, {}).then(() => '', e => e.message),
        new Promise(r => setTimeout(() => r('timeout'), 5000))
      ]);
      check(failure === '校验失败-fixture', failure);
    }""")
    if errors:
        raise RuntimeError(errors)
    data = cdp.send("Profiler.takePreciseCoverage")
    results = [s for s in data["result"] if s["url"].startswith(root.as_uri() + "/views/")]
    browser.close()
    if len(sys.argv) > 1:
        dest = Path(sys.argv[1])
        dest.mkdir(parents=True, exist_ok=True)
        (dest / "coverage-browser81.json").write_text(json.dumps({"result": results}), encoding="utf8")
    print(json.dumps({"checks": 7, "scripts": len(results), "errors": errors}))
