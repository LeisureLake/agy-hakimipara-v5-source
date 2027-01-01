from pathlib import Path
import re, os, json
from playwright.sync_api import sync_playwright, expect
from console_fixture90 import serve
root=Path('.runtime-ts/public')
def read(name):return (root/name).read_text(encoding='utf8')
html=re.sub(r'<!-- @include (partials/[\w-]+\.html) -->',lambda m:read(m[1]),read('console.html'))
server,origin=serve(root,html)
def run(page):
    sent=[]
    def route(r):
        if not r.request.url.startswith(origin+'/'):return r.abort()
        if '/api/' not in r.request.url:return r.continue_()
        if '/api/ref-images/studio-config' in r.request.url and r.request.method=='POST':sent.append(json.loads(r.request.post_data))
        r.fulfill(json=dict(ok=True,config={},data={},sessions=[],roles=[],messages=[],items=[],groups=[],friends=[],extensions=[]))
    page.route('**/*',route)
    page.set_default_timeout(6000)
    page.goto(origin+'/#persona',wait_until='domcontentloaded')
    page.locator('[data-persona-tab=studio]').click()
    trigger=page.locator('#studioProvider').locator('..').locator('.aq-select-trigger')
    trigger.scroll_into_view_if_needed()
    # The picker intentionally closes on scroll. Let the scroll event finish before opening it.
    page.evaluate('() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))')
    trigger.click()
    # A delayed scroll notification must not dismiss a stationary anchor.
    page.evaluate("document.dispatchEvent(new Event('scroll'))")
    expect(trigger).to_have_attribute('aria-expanded','true')
    page.locator('.aq-select-option').filter(has_text='Vertex AI · Gemini').click()
    expect(page.locator('#studioVertexModel')).to_be_visible()
    page.fill('#studioVertexModel','gemini-test-image')
    guard = page.locator('#studioImagegenGuardDetails')
    if not guard.evaluate('el => el.open'):
        guard.locator('summary').first.click()
    page.fill('#studioIgCooldownSec','360')
    page.click('#studioIgSavingsBtn')
    assert not sent
    with page.expect_response(lambda r: r.request.method=='POST' and '/api/ref-images/studio-config' in r.url):
        page.click('#studioSaveCfgBtn')
    assert len(sent)==1 and sent[0]['provider']=='vertex-gemini' and sent[0]['vertexModel']=='gemini-test-image'
    assert sent[0]['imagegenGuard']['sessionCooldownSec']==360
    print('PASS',page.viewport_size)
with sync_playwright() as pw:
    exe=os.getenv('CHROMIUM_PATH') or next((Path(os.getenv('LOCALAPPDATA','~')).expanduser()/'ms-playwright').rglob('chrome-headless-shell.exe'),None)
    browser=pw.chromium.launch(executable_path=str(exe) if exe else None,args=['--disable-gpu'])
    try:
        for w in [1240,390]:run(browser.new_page(viewport={'width':w,'height':840},reduced_motion='reduce'))
    finally:
        browser.close()
        server.shutdown()
        server.server_close()
