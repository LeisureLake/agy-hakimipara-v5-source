"""PR 331. Synthetic delayed local preview, retry and stale detail cancellation."""
import os
from pathlib import Path

from playwright.sync_api import sync_playwright


views = Path('.runtime-ts/public/views')
with sync_playwright() as driver:
    binary = os.getenv('CHROMIUM_PATH') or next(
        (Path(os.getenv('LOCALAPPDATA', '~')).expanduser() / 'ms-playwright').rglob('chrome-headless-shell.exe'), None)
    browser = driver.chromium.launch(executable_path=str(binary) if binary else None)
    page = browser.new_page(has_touch=True)
    page.set_default_timeout(4000)
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.set_content('<section id="section-market"></section>')
    page.add_style_tag(content='dialog.market-lightbox img {display:block;width:96px;height:96px}')
    for view in ['market-cards', 'ops-hub']:
        page.add_script_tag(content=(views / (view + '.js')).read_text(encoding='utf8'))
    page.add_script_tag(content="""
        const details = new OpsMarketDetails(createOpsServices());
        const {drawer} = details.ensureMktDetailDrawerDom();
        const root = document.querySelector('#mktDetailBody');
        const dataUrl = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==';
        const path = '/api/extensions/market/preview-image?source=installed&id=demo&key=' + 'b'.repeat(64);
        let calls = 0, respond;
        window.__catFetchChunkedImageDataUrl = async url => {
            if (url !== path) throw Error('unexpected source');
            calls++;
            return new Promise(resolve => {respond = ok => resolve({ok, dataUrl})});
        };
        function show() {
            drawer.hidden = false;
            details.activeMktDetailId = 'demo';
            root.innerHTML = details.renderMarketPreview(
                {id:'demo',name:'Test',screenshots:[path],previewChat:[{role:'user',image:path}]},
                {tags:[],commands:[],tone:'dark'});
            root.querySelectorAll('img').forEach(i => {i.width=72; i.height=72});
            window.__catLoadMarketImages(root);
        }
        show();
    """)
    page.wait_for_function('calls===1')
    chat, shot = [page.locator('[data-mkt-expand]').nth(i) for i in range(2)]
    modal = page.locator('dialog.market-lightbox[open]')
    chat.press('Enter')
    page.evaluate('respond(true)')
    modal.wait_for()
    assert page.evaluate('calls===1')
    page.keyboard.press('Tab')
    assert modal.locator('button').evaluate('e => e===document.activeElement')
    page.keyboard.press('Escape')
    page.wait_for_function("!document.querySelector('dialog') && details.activeMktDetailId==='demo'")
    assert chat.evaluate('e => e===document.activeElement')
    shot.tap()
    modal.locator('img').tap()
    page.wait_for_function("!document.querySelector('dialog')")
    assert shot.evaluate('e => e===document.activeElement')

    page.evaluate('show()')
    page.wait_for_function('calls===2')
    page.evaluate('respond(false)')
    page.wait_for_function("root.querySelectorAll('img[data-mkt-preview]').length===2")
    shot.tap()
    page.wait_for_function('calls===3')
    page.evaluate('respond(true)')
    modal.wait_for()
    modal.locator('button').click()
    page.wait_for_function("!document.querySelector('dialog')")

    for count, cancel in [(4, 'details.closeMktDetailDrawer()'), (5, 'window.__catCloseMarketLightbox()')]:
        page.evaluate('show()')
        page.wait_for_function('n => calls===n', arg=count)
        chat.press('Enter')
        page.evaluate(cancel + ';respond(true)')
        page.wait_for_function("root.querySelector('img').naturalWidth>0")
        page.evaluate("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r())))")
        assert modal.count() == 0
        page.wait_for_function('!details.activeMktDetailId ? drawer.hidden : true')
    assert not errors, errors
    print('PASS', browser.version, 'local wait, dedup, retry, touch, Tab, Esc, focus, drawer close, navigation cancel')
    browser.close()
