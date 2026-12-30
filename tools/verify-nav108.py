"""Deliver startup configuration precisely between pointer hover and press."""
from pathlib import Path
import os, re, time
from playwright.sync_api import sync_playwright
from console_fixture90 import serve, intercepted_requests

def settle(page, expr):
    end=time.monotonic()+6
    while not page.evaluate(expr):
        assert time.monotonic()<end,(expr,page.evaluate("[window.pendingConfig,mainNav.__lgNav?._state.ready,typeof resumeConfig,typeof obAutoRedirectDone]"))
        page.wait_for_timeout(20)

root=Path('.runtime-ts/public')
html=re.sub(r'<!-- @include (partials/[\w-]+\.html) -->',lambda m:(root/m[1]).read_text(encoding='utf8'),(root/'console.html').read_text(encoding='utf8'))
server,origin=serve(root,html)
try:
    with sync_playwright() as pw:
        exe=os.getenv('CHROMIUM_PATH') or next((Path(os.getenv('LOCALAPPDATA','~')).expanduser()/'ms-playwright').rglob('chrome-headless-shell.exe'),None)
        browser=pw.chromium.launch(executable_path=str(exe) if exe else None)
        for interact in (False,True):
            page=browser.new_page(viewport={'width':1400,'height':840})
            page.set_default_timeout(6000)
            page.route(intercepted_requests(origin),lambda r:r.fulfill(json=dict(ok=True,config={},data={},items=[],groups=[],friends=[],roles=[])) if r.request.url.startswith(origin+'/api/') else r.abort())
            page.add_init_script("""const gate = Promise.withResolvers();
                const realFetch=window.fetch;
                window.resumeConfig=gate.resolve;
                window.fetch=async (...args)=>{
                    if(String(args[0]?.url ?? args[0]).includes('api/onebot/config')){
                        window.pendingConfig=true;
                        await gate.promise;
                    }
                    return realFetch(...args);
                }""")
            page.goto(origin+'/',wait_until='domcontentloaded')
            settle(page,"window.pendingConfig && mainNav.__lgNav?._state.ready")
            btn=page.locator('#mainNav .nav-item.active').first
            assert btn.get_attribute('data-view')=='overview'
            if interact:
                btn.hover()
            page.evaluate('resumeConfig()')
            settle(page,'obAutoRedirectDone')
            if interact:
                page.mouse.down()
                page.mouse.move(100,260,steps=4)
                held=page.evaluate('mainNav.__lgNav._state.dragging')
                print('active after config',btn.get_attribute('data-view'),'drag',held,flush=True)
                assert held and btn.get_attribute('data-view')=='overview'
                page.evaluate("window.dispatchEvent(new Event('blur'))")
                page.mouse.up()
            else:
                assert btn.get_attribute('data-view')=='onboarding'
            page.close()
        browser.close()
finally:
    server.shutdown()
    server.server_close()
