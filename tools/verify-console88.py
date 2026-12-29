"""Exercise the compiled management UI with synthetic local responses only."""
import os, re, json
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright, expect

root = Path('.runtime-ts/public')
def read(file):
    return (root/file).read_text(encoding='utf8')
html = re.sub(r'<!-- @include (partials/[\w-]+\.html) -->', lambda m:read(m[1]), read('console.html'))

def run(page):
    policy = dict(enabled=False, threshold=4, windowSec=10, cooldownSec=60, warning='稍候', exemptOwner=True, exemptAdmin=True)
    blocked = [dict(key='901/202/303',until=1800000000000)]
    published = []
    def route(r):
        uri = urlsplit(r.request.url)
        if uri.hostname != 'console.invalid':
            return r.abort()
        path = uri.path
        if path=='/':
            return r.fulfill(content_type='text/html',body=html)
        if re.fullmatch(r'/(?:views|styles)/[\w.-]+',path) and (root/path[1:]).is_file():
            return r.fulfill(path=root/path[1:])
        body = dict(ok=True,config={},data={},sessions=[],messages=[],groups=[],friends=[],roles=[],items=[])
        if path=='/api/mention-guard':
            if r.request.method=='POST':
                patch=json.loads(r.request.post_data)
                if 'release' in patch:
                    assert blocked[0]['key']==patch['release']
                    blocked.clear()
                else:
                    policy.update(patch)
            body.update(policy=policy,blocked=blocked)
        if path=='/api/stickers/manage':
            item=dict(id='test',pack='collected',desc='合成表情',imageScope='group:202',collectedScope='group:202',noteScope='group:202')
            stats=dict(total=1,enabled=1)
            if 'session=group%3A303' in uri.query:
                stats.update(available=0)
            body.update(items=[item],stats=stats,total=1,totalPages=1,page=1)
        if path=='/api/stickers/update':
            published.append(json.loads(r.request.post_data))
        return r.fulfill(json=body)
    page.route('**/*',route)
    page.set_default_timeout(8000)
    page.goto('https://console.invalid/#social-v2',wait_until='domcontentloaded')
    box=page.locator('#mentionGuard')
    box.locator('summary').click()
    box.locator('[name=enabled]').check()
    box.locator('[name=threshold]').fill('3')
    box.locator('[data-save]').click()
    expect(box.locator('fieldset')).to_be_enabled()
    assert policy['threshold']==3 and policy['enabled']
    box.locator('[data-blocked] button').click()
    expect(box.locator('[role=status]')).to_contain_text('冷却 0')
    assert not blocked
    page.goto('https://console.invalid/?test=1#persona',wait_until='domcontentloaded')
    page.locator('[data-persona-tab=stickers]').click()
    page.fill('#stickerScopeKey','group:303')
    page.locator('#stickerScopeKey').blur()
    expect(page.locator('#stickerManageStats')).to_contain_text('指定会话可用 0')
    page.locator('#stickerManageGrid button',has_text='编辑').first.click()
    expect(page.locator('#stickerEditMeta')).to_contain_text('备注 group:202')
    page.click('#stickerPublishImage')
    page.click('#catModalCancelBtn')
    assert not published
    page.click('#stickerPublishImage')
    page.click('#catModalOkBtn')
    expect(page.locator('#stickerPublishImage')).to_be_hidden()
    assert published==[dict(id='test',makePublic=True)]
    print('PASS mention settings, release, sticker scope and confirm')
with sync_playwright() as pw:
    exe=os.getenv('CHROMIUM_PATH') or next((Path(os.getenv('LOCALAPPDATA','~')).expanduser()/'ms-playwright').rglob('chrome-headless-shell.exe'),None)
    browser=pw.chromium.launch(executable_path=str(exe) if exe else None)
    try:
        run(browser.new_page(viewport={'width':1240,'height':820}))
    finally:
        browser.close()
