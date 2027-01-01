"""Run the unchanged navigation suite on Chromium reporting four logical CPUs."""
import importlib.util
import json
import os
import re
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright
from console_fixture90 import serve


def main():
    spec = importlib.util.spec_from_file_location('nav_glass', Path(__file__).with_name('verify-nav-glass.py'))
    nav = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(nav)
    root = Path(sys.argv[1] if len(sys.argv) > 1 else '.runtime-ts/public')
    html = re.sub(r'<!-- @include (partials/[\w-]+\.html) -->',
                  lambda m: (root / m[1]).read_text(encoding='utf8'),
                  (root / 'console.html').read_text(encoding='utf8'))
    data = json.dumps(dict(ok=True, active=False, saved=False, config={}, data={}, sessions=[],
                           messages=[], groups=[], friends=[], roles=[], items=[])).encode()
    server, origin = serve(root, html, lambda _: (200, data))
    try:
        with sync_playwright() as pw:
            shells = Path(os.getenv('LOCALAPPDATA', '~')).expanduser() / 'ms-playwright'
            exe = os.getenv('CHROMIUM_PATH') or next(shells.rglob('chrome-headless-shell.exe'), None)
            browser = pw.chromium.launch(executable_path=str(exe) if exe else None)
            try:
                page = browser.new_page(viewport={'width': 1400, 'height': 840}, reduced_motion='no-preference')
                page.set_default_timeout(12000)
                page.route('**/*', lambda r: r.continue_() if r.request.url.startswith(origin + '/') else r.abort())
                cdp = page.context.new_cdp_session(page)
                cdp.send('Emulation.setHardwareConcurrencyOverride', {'hardwareConcurrency': 4})
                page.goto(origin + '/#onboarding', wait_until='domcontentloaded')
                nav.wait(page, 'window.__allViewsBootstrapped && !!mainNav.__lgNav?._state.ready')
                mode = page.evaluate('[navigator.hardwareConcurrency,document.documentElement.dataset.lgPowerMode]')
                print('Emulated hardware and actual mode', mode, flush=True)
                assert mode == [4, 'low-power'], mode
                nav.check_navigation(page)
                nav.check_video(page)
                nav.check_controls(page, origin)
                assert page.evaluate('navigator.hardwareConcurrency') == 4
            finally:
                browser.close()
    finally:
        server.shutdown()
        server.server_close()


if __name__ == '__main__':
    main()
