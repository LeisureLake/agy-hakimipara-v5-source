"""Isolated market UI, no real installs or external services."""
import json, os, re
from pathlib import Path
from playwright.sync_api import sync_playwright
from console_fixture90 import serve

root=Path('.runtime-ts/public').resolve()
def read(name):
    return (root/name).read_text('utf8')
html=re.sub(r'<!-- @include (partials/[\w-]+\.html) -->',lambda m:read(m[1]),read('console.html'))
def api(path):
    return 200,json.dumps(dict(ok=True,config={},data={},list=[],extensions=[],sessions=[],roles=[],groups=[],items=[])).encode()
server,origin=serve(root,html,api)
try:
    with sync_playwright() as pp:
        binary=os.getenv('CHROMIUM_PATH') or next((Path(os.getenv('LOCALAPPDATA','~')).expanduser()/'ms-playwright').rglob('chrome-headless-shell.exe'),None)
        browser=pp.chromium.launch(executable_path=str(binary) if binary else None,args=['--disable-gpu','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'])
        for width in (1240,360):
            page=browser.new_page(reduced_motion='reduce',viewport={'width':width,'height':820})
            page.set_default_timeout(9000)
            posted=[]
            def install(route):
                posted.append(route.request.post_data_json)
                route.fulfill(json=dict(ok=True))
            page.route('**/api/extensions/market/install',install)
            page.goto(origin+'/#market',wait_until='domcontentloaded')
            page.click('[data-market-tab="source"]:visible')
            def select(label):
                page.click('button[aria-label="插件组合"]')
                page.get_by_role('listbox').get_by_role('option',name=re.compile(label)).click()
            page.wait_for_selector('#mktApplyBundle:visible')
            page.evaluate('''() => {window.messages=[];window.uiAlert=async m=>messages.push(m);window.uiConfirm=async()=>false}''')
            page.click('#mktApplyBundle')
            assert page.evaluate('messages.length')==1
            select('完整 · 标准加')
            page.click('#mktApplyBundle')
            assert not posted
            page.evaluate("window.uiConfirm=async()=>true")
            for i,mode in enumerate(['standard','full']):
                select('标准 · 成语解析' if mode=='standard' else '完整 · 标准加')
                page.click('#mktApplyBundle')
                page.wait_for_function('n=>messages.length===n && !marketBusy',arg=i+2)
                ids=['idiom-analyzer','repeat-chain']
                if mode=='full':
                    ids+=['video-extractor','search-ranking']
                assert posted==[dict(id=id,bundled=True) for id in ids],posted
                posted.clear()
            print('PASS',width)
            page.close()
        browser.close()
finally:
    server.shutdown()
    server.server_close()
