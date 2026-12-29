"""Synthetic console, point to Chromium using CHROMIUM_PATH if needed."""
from playwright.sync_api import sync_playwright
from pathlib import Path
import os
p=Path('.runtime-ts/public/views')
raw=Path('resources/public/partials/08-access-ops-market.html').read_text(encoding='utf8')
card=raw.split('<section id="section-maintenance"')[1].split('>',1)[1].split('<div class="card-head-unified">')[0]
with sync_playwright() as pp:
 binary=os.getenv('CHROMIUM_PATH') or next((Path(os.getenv('LOCALAPPDATA','~')).expanduser()/'ms-playwright').rglob('chrome-headless-shell.exe'),None)
 b=pp.chromium.launch(executable_path=str(binary) if binary else None)
 page=b.new_page(has_touch=True)
 page.set_default_timeout(4000)
 page.on("pageerror",lambda err:print(str(err)))
 page.set_content(card)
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
 page.add_script_tag(content=(p/'ops-hub.js').read_text(encoding='utf8'))
 page.click('#liteRuntime')
 page.click('#liteRuntimeSave')
 assert '重启后' in page.inner_text('#liteRuntimeState')
 for wanted in ['轻量','完整']:
  if wanted=='完整':page.click('#liteRuntime')
  page.click('#liteRuntimeRestart')
  page.wait_for_selector('#liteRuntime:enabled')
  assert '当前为'+wanted in page.inner_text('#liteRuntimeState')
 page.evaluate('fail=true')
 page.click('#liteRuntimeSave')
 assert 'offline' in page.inner_text('#liteRuntimeState')
 page.evaluate('fail=false')
 page.click('#liteRuntimeReload')
 page.wait_for_selector('#liteRuntime:enabled')
 page.evaluate("""()=>{
 const src='data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==';
 const html=new OpsMarketDetails(createOpsServices()).renderMarketPreview({id:'fixture',name:'Fixture',screenshots:[src],previewChat:[{role:'user',image:src}]},{tags:[],commands:[],tone:'dark'});
 document.body.insertAdjacentHTML('beforeend',html);
 }""")
 page.wait_for_function("document.querySelectorAll('img[data-mkt-expand], [data-mkt-expand] img').length===2 && [...document.querySelectorAll('img[data-mkt-expand], [data-mkt-expand] img')].every(i=>i.naturalWidth>0)")
 for n,mode in enumerate(['key','touch']):
  btn=page.locator('[data-mkt-expand]').nth(n)
  if mode=='key':btn.focus();btn.press('Enter')
  else:btn.tap()
  page.wait_for_selector('dialog[open]')
  if mode=='key':page.keyboard.press('Escape')
  else:page.tap('dialog button')
  page.wait_for_selector('dialog',state='detached')
  assert btn.evaluate('(e)=>e===document.activeElement')
 print('PASS',b.version,'save/reboot/restore/error/reload/chat/shot/Esc/touch/focus')
 b.close()
