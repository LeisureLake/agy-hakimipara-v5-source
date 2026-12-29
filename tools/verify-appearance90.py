from pathlib import Path
from playwright.sync_api import sync_playwright
import os,re
p=Path('.runtime-ts/public')
raw=(p/'partials/08-access-ops-market.html').read_text(encoding='utf8')
card=raw.split('<section id="section-maintenance"')[1].split('>',1)[1].split('<div class="card-head-unified">')[0]
html=(p/'console.html').read_text(encoding='utf8')
css=''.join((p/s).read_text(encoding='utf8') for s in re.findall('<link rel="stylesheet" href="/(styles/[^"]+)">',html.split('<body')[0]))
pop='<section id="bgSettingsPopover"'+html.split('<section id="bgSettingsPopover"')[1].split('</section>')[0]+'</section>'
with sync_playwright() as pw:
 exe=os.getenv('CHROMIUM_PATH') or next((Path(os.getenv('LOCALAPPDATA','~')).expanduser()/'ms-playwright').rglob('chrome-headless-shell.exe'),None)
 b=pw.chromium.launch(executable_path=str(exe) if exe else None)
 for w,theme in [(460,'light'),(360,'dark')]:
  page=b.new_page(viewport={'width':w,'height':800})
  page.set_default_timeout(3500)
  page.set_content(f'<html data-theme="{theme}" data-style-mode="liquid"><style>{css}</style><body><div hidden>{card}</div>{pop}</body></html>')
  page.add_script_tag(content="""let saved=false,active=false,bootId=1,fail=false;
 async function api(path,method,body){
 if(fail)return {ok:false,error:'offline'};
 if(path.startsWith('/api/restart')){active=saved;bootId++}
 else if(method==='POST') saved=body.liteRuntime;
 return {ok:true,bootId:String(bootId),active,saved,pending:saved!==active};
 }
 function isMarketPreviewImage(url){return !!url;}
 function marketImageAttribute(src){return 'src="'+src+'"';}
 """)
  page.add_script_tag(content=(p/'views/ops-hub.js').read_text(encoding='utf8'))
  page.evaluate("bgSettingsPopover.hidden=false")
  page.wait_for_selector('#ccLiteSlot #liteRuntime:enabled')
  assert page.locator('#liteRuntime').count()==1
  page.click('#ccLiteSlot #liteRuntime')
  page.wait_for_selector('#ccLiteSlot #liteRuntimeRestart')
  page.evaluate('bgSettingsPopover.hidden=true')
  page.wait_for_selector('#ccLiteSlot:empty',state='attached')
  page.evaluate("bgSettingsPopover.hidden=false")
  assert page.is_checked('#ccLiteSlot #liteRuntime')
  page.click('#liteRuntimeRestart')
  page.wait_for_selector('#liteRuntime:enabled')
  assert page.evaluate('active===true && bootId===2')
  print('PASS',w)
  page.close()
 b.close()
