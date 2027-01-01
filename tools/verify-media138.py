"""Browser contract for #396. Local fixture, no remote or production calls."""
from pathlib import Path
import os, json, re
from playwright.sync_api import sync_playwright, expect
from console_fixture90 import serve

root = Path('.runtime-ts/public')
html = re.sub(r'<!-- @include (partials/[\w-]+\.html) -->',
              lambda m: (root / m[1]).read_text(encoding='utf8'),
              (root / 'console.html').read_text(encoding='utf8'))
server, origin = serve(root, html)

def verify(page):
    sent = []
    invalid = True
    def route(r):
        if not r.request.url.startswith(origin+'/'):
            return r.abort()
        if '/api/' not in r.request.url:
            return r.continue_()
        if '/api/socialV2/config' in r.request.url:
            if r.request.method == 'POST':
                sent.append(json.loads(r.request.post_data))
                return r.fulfill(json={'ok': True, 'config': {}})
            if invalid:
                return r.fulfill(json={'ok': False})
        r.fulfill(json=dict(ok=True, config=dict(media=dict(maxBytes=8000017),
            sticker=dict(collect=dict(maxBytes=2000037, gifMaxBytes=3000057))),
            data={}, sessions=[], roles=[], messages=[], items=[], groups=[], friends=[], extensions=[]))
    page.route('**/*', route)
    page.set_default_timeout(6000)
    page.goto(origin+'/#persona',wait_until='domcontentloaded')
    expect(page.locator('#studioGenArchiveMsg')).to_contain_text('禁用保存')
    for selector in ['#studioGenArchiveSaveBtn','#stickerCollectQualitySaveBtn','#v2MediaLimitsSaveBtn']:
        expect(page.locator(selector)).to_be_disabled()
    invalid = False
    page.evaluate('window.loadMediaAndStickerQualityConfig()')
    expect(page.locator('#studioGenArchiveEnabled')).not_to_be_checked()
    assert not sent
    def save(selector):
        btn = page.locator(selector)
        expect(btn).to_be_enabled()
        with page.expect_response(lambda r: '/api/socialV2/config' in r.url and r.request.method == 'POST'):
            btn.evaluate('(b) => {b.click(); b.click()}')
        expect(btn).to_be_enabled()
    save('#stickerCollectQualitySaveBtn')
    assert sent[0]['sticker']['collect']['maxBytes']==2000037
    assert sent[0]['sticker']['collect']['gifMaxBytes']==3000057
    save('#v2MediaLimitsSaveBtn')
    assert sent[1]=={'media':{'maxBytes':8000017,'maxLongEdge':1280,'gifFrames':6}}
    page.locator('#studioGenArchiveEnabled').evaluate('(b)=>b.click()')
    page.evaluate('window.loadMediaAndStickerQualityConfig()')
    save('#studioGenArchiveSaveBtn')
    assert sent[2]=={'media':{'generatedImageArchive':{'enabled':True,'retentionDays':30,'cleanupIntervalHours':24}}}
    assert len(sent)==3
    print('PASS',page.viewport_size)

with sync_playwright() as pw:
    exe = os.getenv('CHROMIUM_PATH') or next((Path(os.getenv('LOCALAPPDATA','~'))/'ms-playwright').rglob('chrome-headless-shell.exe'),None)
    browser = pw.chromium.launch(executable_path=str(exe) if exe else None,args=['--disable-gpu'])
    try:
        for w in (1240,390):
            verify(browser.new_page(viewport={'width':w,'height':840}, reduced_motion='reduce'))
    finally:
        browser.close()
        server.shutdown()
        server.server_close()
