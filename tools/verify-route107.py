"""Inspect the actual console before deferred scripts run and after initial routing."""
import hashlib, json, os, re, sys
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
from console_fixture90 import serve

root=Path(sys.argv[1] if len(sys.argv)>1 else '.runtime-ts/public')
def read(name):
    return (root/name).read_text(encoding='utf8')
html=re.sub(r'<!-- @include (partials/[\w-]+\.html) -->',lambda m:read(m[1]),read('console.html'))
probe="""<script>
window.earlyPages=Array.from(document.querySelectorAll('[data-page]')).filter(s=>s.getClientRects().length).length
</script>"""
def check_slow_frames(page):
    # Isolated stress case only. Deliver frame callbacks ten times a second.
    # Measure the actual hover geometry; never replace normal journey clicks.
    button=page.locator('#firstChatRetry')
    page.locator('#firstChatGuide').evaluate('node=>node.open=true')
    expect(button).to_be_visible()
    result=button.evaluate("""async el=>{
        const raf=window.requestAnimationFrame;
        const leave=()=>el.dispatchEvent(new PointerEvent('pointerout',{bubbles:true,pointerType:'mouse'}));
        const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
        try {
            window.requestAnimationFrame=cb=>raf(t=>setTimeout(()=>cb(performance.now()),100));
            el.dispatchEvent(new PointerEvent('pointerover',{bubbles:true,pointerType:'mouse'}));
            await wait(710);
            const held=el.style.transform;
            await wait(360);
            const moved=held!==el.style.transform;
            leave();
            await wait(710);
            return {held,moved,released:el.style.transform};
        } finally {window.requestAnimationFrame=raf}
    }""")
    print('slow frames',result,flush=True)
    assert result['held'] and not result['moved'] and not result['released']

def run(browser, width, broken):
    body=re.sub(r'<script [^>]*src="/views/[^>]*></script>', '',html) if broken else html
    server,origin=serve(root,body.replace('</body>',probe+'</body>'),lambda _: (200,b'{"ok":true,"config":{},"data":{},"items":[]}'))
    page=browser.new_page(viewport=dict(width=width,height=840))
    page.set_default_timeout(5400)
    try:
        page.goto(origin+'/#onboarding',wait_until='domcontentloaded')
        expect(page.locator('html')).not_to_have_attribute('data-route-pending','1')
        if not broken:
            expect(page.locator('#firstChatGuide')).to_be_visible()
            snapshot=page.evaluate("""()=>JSON.stringify({
                labels:Array.from(document.querySelectorAll('input,select,textarea'),el=>[el.id,el.getAttribute('aria-label')]),
                search:featureIndex.map(e=>[e.page,e.label,e.groupLabel,e.target?.id,e.devOnly,e.synonyms])
            })""")
            print('labels and search',hashlib.sha256(snapshot.encode()).hexdigest())
            if width==1280:
                check_slow_frames(page)
                drag=page.evaluate("""()=>{
                    const s=mainNav.__lgNav._state;
                    const init={bubbles:true,pointerId:23,button:0,clientY:120};
                    mainNav.querySelector('.nav-item.active').dispatchEvent(new PointerEvent('pointerdown',init));
                    window.dispatchEvent(new PointerEvent('pointermove',{...init,clientY:217}));
                    const target=s.ty, started=s.dragging;
                    window.syncPrimaryNavThumb({immediate:true});
                    const held=s.dragging && s.pressing && s.ty===target;
                    window.dispatchEvent(new PointerEvent('pointercancel',init));
                    return {started,held,released:!s.dragging && !s.pressing && !window.__lgNavDragging};
                }""")
                print('layout during drag',drag,flush=True)
                assert drag['started'] and drag['held'] and drag['released']
            page.evaluate("setConsolePage('overview')")
            expect(page.locator('[data-page="overview"]:visible').first).to_be_visible()
            expect(page.locator('[data-page="onboarding"]:visible')).to_have_count(0)
        else:
            expect(page.locator('[data-page]:visible').first).to_be_visible()
        stats=page.evaluate("""()=>({early:window.earlyPages,dcl:performance.getEntriesByType('navigation')[0].domContentLoadedEventStart})""")
        print(width,broken,json.dumps(stats),flush=True)
        assert stats['early']==0
    finally:
        page.close()
        server.shutdown()
        server.server_close()

with sync_playwright() as pw:
    exe=os.getenv('CHROMIUM_PATH') or next((Path(os.getenv('LOCALAPPDATA','~')).expanduser()/'ms-playwright').rglob('chrome-headless-shell.exe'),None)
    browser=pw.chromium.launch(executable_path=str(exe) if exe else None,args=['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'])
    try:
        for width in (360,1280):
            run(browser,width,False)
        run(browser,360,True)
    finally:
        browser.close()
