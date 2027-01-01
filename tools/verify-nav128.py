"""Keep the selected item in the scrollport across layout changes and bursts."""
import json
import os
import re
import sys
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

from console_fixture90 import serve, intercepted_requests


def wait(page, expression):
    deadline = time.monotonic() + 12
    while not page.evaluate(expression):
        if time.monotonic() > deadline:
            raise AssertionError(expression)
        page.wait_for_timeout(40)


def probe(page):
    wait(page, 'window.__allViewsBootstrapped && mainNav.__lgNav?._state.ready')
    page.evaluate("mainNav.querySelector('[data-view=ncm]').click()")
    for width, height in [(360, 800), (768, 1024), (1280, 720), (1920, 1080), (2560, 1440)]:
        page.set_viewport_size({'width': width, 'height': height})
        wait(page, """() => {
            const item = mainNav.querySelector('.nav-item.active');
            if (!item || item.dataset.view !== 'ncm' || mainNav.__lgNav._state.raf) return false;
            const a = item.getBoundingClientRect(), b = mainNav.getBoundingClientRect();
            return a.width > 0 && a.left >= b.left - 1 && a.right <= b.right + 1 &&
                a.top >= b.top - 1 && a.bottom <= b.bottom + 1;
        }""")
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1')
        print('PASS selected item visible', width, height)

    result = page.evaluate("""async () => {
        const hidden = document.getElementById('section-sqlite-memory');
        if (!hidden.hidden) throw Error('Expected inactive memory panel');
        const writes = [];
        const observer = new MutationObserver(records => writes.push(...records));
        observer.observe(hidden, {attributeFilter:['hidden']});
        const buttons = ['ncm','telegram','discord','wechat'].map(
            id => mainNav.querySelector('[data-view="' + id + '"]'));
        for (let i = 0; i < 100; ++i) {
            buttons[i % buttons.length].click();
            await new Promise(resolve => setTimeout(resolve,12));
        }
        observer.disconnect();
        return [mainNav.querySelectorAll('.nav-item.active').length,
                mainNav.querySelector('.nav-item.active').dataset.view,writes.length];
    }""")
    assert result == [1, 'wechat', 0], result
    wait(page, '!mainNav.__lgNav._state.raf')
    print('PASS 100 switches, one selected item and no hidden writes on inactive memory panel')


def main():
    root = Path(sys.argv[1] if len(sys.argv) > 1 else '.runtime-ts/public')
    html = re.sub(r'<!-- @include (partials/[\w-]+\.html) -->',
                  lambda m: (root / m[1]).read_text(encoding='utf8'),
                  (root / 'console.html').read_text(encoding='utf8'))
    data = json.dumps(dict(ok=True, config={}, data={}, items=[], groups=[], friends=[], sessions=[])).encode()
    server, origin = serve(root, html, lambda _: (200, data))
    try:
        with sync_playwright() as playwright:
            shells = Path(os.getenv('LOCALAPPDATA', '~')).expanduser() / 'ms-playwright'
            exe = os.getenv('CHROMIUM_PATH') or next(shells.rglob('chrome-headless-shell.exe'), None)
            browser = playwright.chromium.launch(executable_path=str(exe) if exe else None)
            page = browser.new_page(viewport={'width': 1920, 'height': 1080}, service_workers='block')
            errors = []
            page.on('pageerror', lambda e: errors.append(str(e)))
            page.route(intercepted_requests(origin),
                       lambda route: route.continue_() if route.request.url.startswith(origin + '/') else route.abort())
            page.set_default_timeout(12000)
            page.goto(origin + '/#onboarding', wait_until='domcontentloaded')
            probe(page)
            assert not errors, errors
            browser.close()
    finally:
        server.shutdown()
        server.server_close()


if __name__ == '__main__':
    main()
