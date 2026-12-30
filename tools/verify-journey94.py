"""Read-only browser journey fixtures. All requests handled locally, no account required."""
import json, os, re, sys, tempfile, time
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright, expect
from console_fixture90 import serve, intercepted_requests

root = Path(sys.argv[1]) if len(sys.argv)>1 else Path('.runtime-ts/public')
out = Path(tempfile.mkdtemp(prefix='journey94-results-'))
def read(name):
    return (root/name).read_text(encoding='utf8')
html = re.sub(r'<!-- @include (partials/[\w-]+\.html) -->',lambda m:read(m[1]),read('console.html'))
server, origin = serve(root,html)
results=[]
def run(page,width,theme):
    offline=False
    writes=[]
    def route(r):
        url = r.request.url
        if not url.startswith(origin+'/'):
            return r.abort()
        path=urlsplit(url).path
        if not path.startswith('/api/'):
            return r.continue_()
        body=dict(ok=True,config={},data={},sessions=[],messages=[],groups=[],friends=[],roles=[],items=[],extensions=[])
        if r.request.method=='POST':
            writes.append(path)
        if path=='/api/doctor':
            if offline:
                return r.fulfill(json=dict(ok=False,error='synthetic failure'))
            body.update(storageStatus='low',score=90,checks=[dict(id='onebot_napcat',title='QQ',status='warn',detail='privacy-canary')])
        if path=='/api/system/version':
            body.update(local=dict(version='5.0.0-beta.1'))
        if path=='/api/onebot/config':
            body.update(health=dict(connected=False),agy=dict(clientLsConnected=True),onebot=dict(mode='ws-reverse'))
            if r.request.method=='POST':
                body.update(ok=False,error='保存失败')
        if path=='/api/whitelist':
            body.update(allow=dict(groups=[],private=[]))
        if path=='/api/system/lite-runtime':
            body.update(active=False,saved=False)
        return r.fulfill(json=body)
    page.route(intercepted_requests(origin),route)
    page.set_default_timeout(5400)
    page.goto(origin+'/#onboarding',wait_until='domcontentloaded')
    page.evaluate("""theme=>{document.documentElement.dataset.theme=theme;window.__CAT_MCP_APP__=theme==='dark'}""",theme)
    guide=page.locator('#firstChatGuide')
    guide.locator('summary').first.press('Enter')
    start=time.monotonic()
    def save(name,steps):
        elapsed=round((time.monotonic()-start)*1000)
        results.append(dict(width=width,theme=theme,name=name,steps=steps,ms=elapsed))
        page.screenshot(path=out/f'{width}-{name}.png')
    page.locator('#firstChatRetry').click()
    expect(page.locator('#firstChatNote')).to_contain_text('QQ 未连接')
    for i,section in enumerate(['section-engine','section-onboarding-step2','section-whitelist-hub','section-persona','section-live']):
        expect(page.locator('#firstChatTitle')).to_contain_text(str(i+1)+' / 5')
        page.locator('#firstChatOpen').click()
        expect(page.locator('#'+section)).to_be_visible()
        if i==1:
            page.locator('#obAccessToken').fill('synthetic-only')
            page.locator('#obSaveConnectBtn').click()
            expect(page.locator('#obSaveMsg')).to_contain_text('保存失败')
            await_check=page.evaluate('async()=>{await loadOnboardingConfig();return document.getElementById("obAccessToken").value}')
            assert await_check=='synthetic-only'
        page.locator('#firstChatReturn').click()
        if i<4:
            page.locator('#firstChatNext').press('Enter')
    page.locator('#firstChatDemo').click()
    expect(page.locator('#firstChatNote')).to_contain_text('未投递 QQ')
    save('first',5)
    start=time.monotonic()
    page.reload(wait_until='domcontentloaded')
    if not guide.evaluate('node=>node.open'):
        guide.locator('summary').first.click()
    expect(page.locator('#firstChatTitle')).to_contain_text('5 / 5')
    page.locator('#firstChatPrev').click()
    expect(page.locator('#firstChatTitle')).to_contain_text('4 / 5')
    page.locator('#firstChatNext').click()
    page.locator('#firstChatDemo').click()
    save('resume',3)
    guide.locator('details summary').click()
    page.locator('[data-journey-mode=standard]').click()
    expect(page.locator('#firstChatModeNote')).to_contain_text('不会重置')
    for choice in ['lite','full','custom']:
        page.locator('[data-journey-mode='+choice+']').click()
        if choice!='custom':
            expect(page.locator('#liteRuntimeCard')).to_be_visible()
            assert page.locator('#liteRuntime').is_checked()==(choice=='lite')
        else:
            expect(page.locator('#section-sidebar-customizer')).to_be_visible()
        page.locator('#firstChatReturn').click()
    assert '/api/system/lite-runtime' not in writes
    start=time.monotonic()
    page.evaluate("setConsolePage('operations',{target:'section-doctor'})")
    offline=True
    page.locator('#runDoctorBtn').click()
    page.locator('#doctorReportBox button').click()
    expect(page.locator('#doctorReportBox')).to_contain_text('桥接未检测')
    offline=False
    page.locator('#doctorReportBox button').click()
    expect(page.locator('#doctorExtraChecks')).to_contain_text('存档磁盘 · 故障')
    expect(page.locator('#doctorExtraChecks')).to_contain_text('插件加载 · 未启用')
    page.locator('#doctorCopyReportBtn').click()
    preview=page.locator('#doctorPreviewText')
    expect(preview).to_be_visible()
    assert 'privacy-canary' not in preview.inner_text()
    assert '/api/doctor/fix' not in writes and '/api/test-send' not in writes and '/api/whitelist' not in writes
    save('recovery',3)
    print(json.dumps(results[-3:]))
print('artifacts',out,flush=True)
try:
    with sync_playwright() as pw:
        exe=os.getenv('CHROMIUM_PATH') or next((Path(os.getenv('LOCALAPPDATA','~')).expanduser()/'ms-playwright').rglob('chrome-headless-shell.exe'),None)
        b=pw.chromium.launch(executable_path=str(exe) if exe else None)
        for w,theme in [(1280,'light'),(360,'dark')]:
            page=b.new_page(viewport={'width':w,'height':840},color_scheme=theme)
            try:
                run(page,w,theme)
            finally:
                page.close()
        b.close()
finally:
    server.shutdown()
    server.server_close()
    (out/'results.json').write_text(json.dumps(results,indent=2),encoding='utf8')
