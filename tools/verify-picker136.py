"""Late scroll notifications vs. real parent scrolling in the offline studio."""
import os
import re
import sys
from pathlib import Path

from playwright.sync_api import expect, sync_playwright
from console_fixture90 import serve


def check(page, origin):
    page.route('**/*', lambda route: route.continue_()
               if route.request.url.startswith(origin + '/') else route.abort())
    page.goto(origin + '/#persona', wait_until='domcontentloaded')
    page.locator('[data-persona-tab=studio]').click()
    trigger = page.locator('#studioProvider').locator('..').locator('.aq-select-trigger')
    trigger.scroll_into_view_if_needed()
    trigger.click()
    # A delayed config response reassigns the provider, it must not dismiss the picker.
    page.evaluate('() => loadAgyStudioConfig()')
    expect(trigger).to_have_attribute('aria-expanded', 'true')
    # A press spring changes the button's visual rectangle without scrolling any parent.
    delta = trigger.evaluate("""button => {
        const top = button.getBoundingClientRect().top;
        button.style.setProperty('translate','0 0.625px','important');
        const delta = button.getBoundingClientRect().top - top;
        document.dispatchEvent(new Event('scroll'));
        button.style.removeProperty('translate');
        return delta;
    }""")
    assert delta != 0
    expect(trigger).to_have_attribute('aria-expanded', 'true')
    page.locator('.aq-select-option').filter(has_text='Vertex AI · Gemini').click()
    expect(page.locator('#studioVertexModel')).to_be_visible()
    trigger.click()
    expect(trigger).to_have_attribute('aria-expanded', 'true')
    # A real scroll can be smaller than the hover animation and still matters.
    moved = trigger.evaluate("""button => {
        for (let p = button.parentElement; p; p = p.parentElement) {
            if (p.scrollHeight <= p.clientHeight) continue;
            const top = p.scrollTop;
            p.scrollBy({top:top > 0 ? -1 : 1,behavior:'instant'});
            if (p.scrollTop !== top) return p.scrollTop-top;
        }
        return 0;
    }""")
    assert abs(moved) == 1
    expect(trigger).to_have_attribute('aria-expanded', 'false')
    trigger.click()
    expect(trigger).to_have_attribute('aria-expanded', 'true')
    page.keyboard.press('Escape')
    expect(trigger).to_have_attribute('aria-expanded', 'false')
    trigger.click()
    expect(trigger).to_have_attribute('aria-expanded', 'true')
    page.locator('#studioProvider').evaluate("select => select.disabled=true")
    expect(trigger).to_be_disabled()
    expect(trigger).to_have_attribute('aria-expanded', 'false')
    print('PASS', page.viewport_size, 'visual drift', delta, 'scroll', moved)


root = Path(sys.argv[1]) if len(sys.argv) > 1 else Path('.runtime-ts/public')
html = re.sub(r'<!-- @include (partials/[\w-]+\.html) -->',
              lambda m: (root / m[1]).read_text(encoding='utf8'),
              (root / 'console.html').read_text(encoding='utf8'))
server, origin = serve(root, html)
server.synthetic_api = lambda *_: dict(ok=True, config={}, data={}, sessions=[], roles=[],
                                      messages=[], items=[], groups=[], friends=[], extensions=[])
try:
    with sync_playwright() as pw:
        exe = os.getenv('CHROMIUM_PATH') or next(
            (Path(os.getenv('LOCALAPPDATA', '~')).expanduser() / 'ms-playwright').rglob('chrome-headless-shell.exe'), None)
        browser = pw.chromium.launch(executable_path=str(exe) if exe else None, args=['--disable-gpu'])
        try:
            for width in [1240, 390]:
                page = browser.new_page(viewport={'width': width, 'height': 840}, reduced_motion='reduce')
                check(page, origin)
                page.close()
        finally:
            browser.close()
finally:
    server.shutdown()
    server.server_close()
