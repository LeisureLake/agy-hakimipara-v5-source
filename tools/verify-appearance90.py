from pathlib import Path
from playwright.sync_api import sync_playwright
import os,re
p=Path('.runtime-ts/public')
raw=(p/'partials/08-access-ops-market.html').read_text(encoding='utf8')
card=raw.split('<section id="section-maintenance"')[1].split('>',1)[1].split('<div class="card-head-unified">')[0]
html=(p/'console.html').read_text(encoding='utf8')
css=''.join((p/s).read_text(encoding='utf8') for s in re.findall('<link rel="stylesheet" href="/(styles/[^"]+)">',html.split('<body')[0]))
pop='<section id="bgSettingsPopover"'+html.split('<section id="bgSettingsPopover"')[1].split('</section>')[0]+'</section>'
nav='<aside class="sidebar"'+html.split('<aside class="sidebar"')[1].split('</aside>')[0]+'</aside>'
with sync_playwright() as pw:
 exe=os.getenv('CHROMIUM_PATH') or next((Path(os.getenv('LOCALAPPDATA','~')).expanduser()/'ms-playwright').rglob('chrome-headless-shell.exe'),None)
 b=pw.chromium.launch(executable_path=str(exe) if exe else None)
 for w,theme in [(460,'light'),(360,'dark')]:
  page=b.new_page(viewport={'width':w,'height':800})
  page.set_default_timeout(3500)
  page.route('**/*',lambda route:route.fulfill(body='',content_type='text/html'))
  page.goto('http://sidebar.test/')
  page.set_content(f'<html data-theme="{theme}" data-style-mode="liquid"><style>{css}</style><body><div hidden>{nav}{card}</div>{pop}</body></html>')
  page.add_script_tag(content="""let saved=false,active=false,bootId=1,fail=false;
 async function api(path,method,body){
 if(path==='/api/ui-prefs'){window.writes.push(body);return {ok:true}}
 if(fail)return {ok:false,error:'offline'};
 if(path.startsWith('/api/restart')){active=saved;bootId++}
 else if(method==='POST') saved=body.liteRuntime;
 return {ok:true,bootId:String(bootId),active,saved,pending:saved!==active};
 }
 function isMarketPreviewImage(url){return !!url;}
 function marketImageAttribute(src){return 'src="'+src+'"';}
 """)
  page.evaluate('''localStorage.setItem("agy-hakimipara-hidden-plugins",'["sample"]')''')
  for script in ('sidebar-nav-logic','sidebar-nav','sidebar-customizer'):
   page.add_script_tag(content=(p/f'views/{script}.js').read_text(encoding='utf8'))
  page.evaluate('''() => {
   window.writes=[];
   window.visibleNav=()=>Array.from(mainNav.querySelectorAll('.nav-item[data-view]:not([hidden])'),b=>b.style.display==='none'?null:b.dataset.view).filter(Boolean);
   window.legacy=SidebarNavLogic.BUILTIN_SIDEBAR_ITEMS.filter(i=>!i.minimalKeep).map(i=>i.id);
   window.simulatePrefs=()=>__catSidebarPrefs.applyFromRemote({hiddenViews:[...legacy,'ext:one'],disabledFeatures:['wechat'],orderByModule:{daily:['memory','live','persona','overview']}});
  }''')
  page.add_script_tag(content=(p/'views/ops-hub.js').read_text(encoding='utf8'))
  page.evaluate("bgSettingsPopover.hidden=false")
  page.wait_for_selector('#ccLiteSlot #liteRuntime:enabled')
  assert page.locator('#liteRuntime').count()==1
  def layout():
   return page.evaluate('''() => [ccLiteSlot,liteRuntime].map(el =>
    [el.offsetLeft,el.offsetTop,el.offsetWidth,el.offsetHeight])''')
  original=layout()
  page.evaluate('simulatePrefs()')
  assert page.evaluate('visibleNav().length===6'),page.evaluate('visibleNav()')
  assert page.inner_text('#liteRuntimeReload')=='恢复侧栏'
  page.click('#liteRuntimeReload')
  assert page.evaluate('''writes.length===1 && !writes[0].featureToggles &&
   writes[0].sidebar.hiddenViews.join()==='wechat,ext:one' && writes[0].sidebar.disabledFeatures.join()==='wechat' &&
   writes[0].sidebar.hiddenPlugins.join()==='sample' && visibleNav()[0]==='memory' &&
   JSON.parse(localStorage.getItem('agy-hakimipara-hidden-views')).join()==='wechat,ext:one' &&
   visibleNav().includes('market') && visibleNav().includes('operations') && !visibleNav().includes('wechat')''')
  page.evaluate("__catSidebarPrefs.applyFromRemote({hiddenViews:['wechat','usage','ext:one']})")
  assert page.inner_text('#liteRuntimeReload')=='重新读取'
  before=page.evaluate('[visibleNav(),__catSidebarPrefs.get()]')
  assert layout()==original
  page.click('#ccLiteSlot #liteRuntime')
  page.wait_for_selector('#ccLiteSlot #liteRuntimeRestart:enabled')
  assert page.evaluate('saved && !active && bootId===1')
  assert page.evaluate('visibleNav()')==before[0]
  assert not page.is_visible('#liteRuntimeSave')
  assert '已保存' in page.inner_text('#liteRuntimeState')
  assert layout()==original,(original,layout())
  page.evaluate('bgSettingsPopover.hidden=true')
  page.wait_for_selector('#ccLiteSlot:empty',state='attached')
  page.evaluate("bgSettingsPopover.hidden=false")
  assert page.is_checked('#ccLiteSlot #liteRuntime')
  page.click('#liteRuntimeRestart')
  page.wait_for_selector('#liteRuntime:enabled')
  assert page.evaluate('active===true && bootId===2 && visibleNav().length===6')
  assert page.evaluate('''JSON.parse(localStorage.getItem('agy-hakimipara-hidden-views'))''')==before[1]['hiddenViews']
  page.evaluate('__catSidebarPrefs.applyFromRemote(__catSidebarPrefs.get())')
  assert page.evaluate('visibleNav().length===6')
  assert layout()==original
  page.click('#liteRuntime')
  page.wait_for_selector('#liteRuntimeRestart:enabled')
  assert page.evaluate('!saved && active && bootId===2')
  page.click('#liteRuntime')
  page.wait_for_selector('#liteRuntime:enabled')
  assert page.evaluate('saved && active && bootId===2')
  assert not page.is_visible('#liteRuntimeRestart')
  page.evaluate('fail=true')
  page.click('#liteRuntime')
  page.wait_for_selector('#liteRuntimeReload:enabled')
  assert 'offline' in page.inner_text('#liteRuntimeState')
  assert page.is_checked('#liteRuntime') and page.is_disabled('#liteRuntime')
  page.evaluate('fail=false')
  page.click('#liteRuntimeReload')
  page.wait_for_selector('#liteRuntime:enabled')
  assert page.is_checked('#liteRuntime')
  page.click('#liteRuntime')
  page.wait_for_selector('#liteRuntimeRestart:enabled')
  page.click('#liteRuntimeRestart')
  page.wait_for_selector('#liteRuntime:enabled')
  assert page.evaluate('!active && !saved && bootId===3 && writes.length===1')
  assert page.evaluate('[visibleNav(),__catSidebarPrefs.get()]')==before
  print('PASS',w)
  page.close()
 b.close()
