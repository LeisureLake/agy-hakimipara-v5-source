"""Regression for interrupted glass navigation. Synthetic API responses only."""
import os,re,sys
from pathlib import Path
from playwright.sync_api import sync_playwright
from console_fixture90 import serve, intercepted_requests
root=Path(sys.argv[1] if len(sys.argv)>1 else '.runtime-ts/public')
def read(file):
    return (root/file).read_text(encoding='utf8')
html=re.sub(r'<!-- @include (partials/[\w-]+\.html) -->',lambda m:read(m[1]),read('console.html'))
server,origin=serve(root,html)
try:
    with sync_playwright() as pw:
        exe=os.getenv('CHROMIUM_PATH') or next((Path(os.getenv('LOCALAPPDATA','~')).expanduser()/'ms-playwright').rglob('chrome-headless-shell.exe'),None)
        browser=pw.chromium.launch(executable_path=str(exe) if exe else None)
        page=browser.new_page(viewport={'width':1400,'height':840})
        page.set_default_timeout(6000)
        def route(r):
            if not r.request.url.startswith(origin+'/'):
                return r.abort()
            if '/api/' in r.request.url:
                return r.fulfill(json=dict(ok=True,active=False,saved=False,config={},data={},sessions=[],messages=[],groups=[],friends=[],roles=[],items=[]))
            return r.continue_()
        page.route(intercepted_requests(origin),route)
        page.goto(origin+'/',wait_until='domcontentloaded')
        page.wait_for_function("mainNav.__lgNav?._state.ready && typeof window.__lgSyncDropletLens==='function'")
        page.evaluate("""() => {
            document.documentElement.dataset.styleMode='liquid';
            document.documentElement.removeAttribute('data-theme-variant');
            window.snapNav=()=> {
                const s=mainNav.__lgNav._state;
                return {pressed:s.pressing,drag:s.dragging,live:mainNav.classList.contains('is-nav-live'),
                    masks:mainNav.querySelectorAll('.is-lg-under-droplet').length,
                    lens:!!mainNav.querySelector('.lg-droplet-lens.is-live'),
                    active:mainNav.querySelector('.nav-item.active').dataset.view}
            };
        }""")
        page.wait_for_timeout(500)
        btn=page.locator('#mainNav .nav-item.active').first
        box=btn.bounding_box()
        x,y=box['x']+50,box['y']+box['height']/2
        page.mouse.move(x,y)
        page.mouse.down()
        page.mouse.move(x,y+97,steps=4)
        page.wait_for_timeout(120)
        before=page.evaluate('snapNav()')
        page.evaluate("window.dispatchEvent(new Event('blur'))")
        page.wait_for_timeout(250)
        after=page.evaluate('snapNav()')
        print('drag',before,'blur',after,flush=True)
        page.mouse.up()
        assert before['drag'] and before['live']
        assert not any(after[k] for k in ('pressed','drag','live','masks','lens'))
        assert not before['masks'] and not before['lens']
        assert after['active']==before['active']
        for event in ('pointercancel','pagehide','visibilitychange'):
            page.evaluate("""kind=>{
                const target=mainNav.querySelector('.nav-item.active');
                const init={bubbles:true,pointerId:23,button:0,clientY:120};
                target.dispatchEvent(new PointerEvent('pointerdown',init));
                window.dispatchEvent(new PointerEvent('pointermove',{...init,clientY:210}));
                if (!snapNav().drag) throw Error('drag not started');
                if (kind==='pointercancel') window.dispatchEvent(new PointerEvent(kind,init));
                else if(kind==='pagehide') window.dispatchEvent(new Event(kind));
                else {
                    Object.defineProperty(document,'hidden',{configurable:true,value:true});
                    document.dispatchEvent(new Event(kind));
                    delete document.hidden;
                }
            }""",event)
            assert page.evaluate('snapNav()')==after,event
        page.evaluate("""() => {
            for(let i=0;i<10;i++){
                __catSidebarPrefs.setRuntimeLite(i%2===0);
                mainNav.scrollTop=i%2===0?0:100;
                window.syncPrimaryNavThumb({immediate:true});
            }
        }""")
        page.wait_for_timeout(300)
        assert page.evaluate('snapNav()')==after
        print('PASS cancellation, sidebar layout, scroll')
        browser.close()
finally:
    server.shutdown()
