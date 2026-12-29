"""Packaged developer UI using a synthetic Lite bridge. Every URL is intercepted."""
from playwright.sync_api import sync_playwright
from pathlib import Path
from io import BytesIO
from hashlib import sha256
from zipfile import ZipFile, ZIP_DEFLATED
from urllib.parse import urlparse
import os, re, json

root=Path(os.getenv('HAKIMI_DEVELOPER_PACKAGE','.runtime-ts')).resolve()/'public'
dest=Path('.data/developer88')
dest.mkdir(exist_ok=True,parents=True)
def read(name):
    return (root/name).read_text('utf8')
html=re.sub(r'<!-- @include (partials/[\w-]+\.html) -->',lambda m:read(m[1]),read('console.html'))
errors=[]
def fulfill(route):
    path=urlparse(route.request.url).path
    if path=='/':
        return route.fulfill(status=200,content_type='text/html',body=html)
    if re.fullmatch(r'/(?:views|styles)/[\w.-]+',path):
        file=root/path[1:]
        if file.is_file():return route.fulfill(path=file)
    if route.request.url.startswith('https://console.invalid/api/'):
        if 'market' in path:
            return route.fulfill(status=503,json={'ok':False,'error':'offline'})
        if re.search(r'(?:owner-control|chat/send|model/(?:run|infer)|publish-github)',path):
            errors.append('unexpected action '+path)
        return route.fulfill(json={'ok':True,'liteRuntime':True,'config':{'liteRuntime':True},
            'data':{},'sessions':[],'roles':[],'items':[],'groups':[],'friends':[],'messages':[]})
    return route.abort()
def download(page,selector):
    with page.expect_download() as d:
        page.click(selector)
    data=Path(d.value.path()).read_bytes()
    print(d.value.suggested_filename,sha256(data).hexdigest())
    return data
def sample(archive):
    data=BytesIO()
    with ZipFile(data,'w',compression=ZIP_DEFLATED) as out:
        for key in ['extension.json','README.md','LICENSE']:
            out.writestr(key,archive.read(key))
        out.writestr('index.mjs',"throw Error('never run'); fetch('sk-"+'e'*35+"'); export default {}")
    return data.getvalue()
def run(page,width):
    page.goto('https://console.invalid/#market',wait_until='domcontentloaded')
    page.wait_for_selector('#section-market:visible')
    if width<640:
        page.click('#marketDeveloperMore summary')
        page.click('#marketDeveloperMobile')
    else:
        page.click('#marketDeveloperBtn')
    page.wait_for_selector('#developerCenter[open]')
    assert page.evaluate('document.querySelector("#developerCenter").scrollWidth<=document.querySelector("#developerCenter").clientWidth+2')
    page.screenshot(path=dest/f'developer-{width}.png')
    page.fill('#devSearch','迁移')
    assert page.locator('#devDirectory button').count()>0
    page.locator('#devDirectory button').first.click()
    page.click('#devCopy')
    assert 'REQUEST.md' in page.input_value('#devManual')
    page.click('#devRequirements summary')
    page.fill('#devId','../x')
    assert page.is_disabled('#devFull')
    page.fill('#devId','hello-hakimi')
    payload='<img src=x onerror="throw 1">'
    page.fill('#devText',payload)
    assert page.locator('#devPreview img').count()==0
    page.select_option('#devLang','ts' if width>640 else 'js')
    with ZipFile(BytesIO(download(page,'#devTemplate'))) as t:
        assert payload.encode() not in t.read('REQUEST.md')
    data=download(page,'#devFull')
    with ZipFile(BytesIO(data)) as z:
        assert [key for key in z.namelist() if payload.encode() in z.read(key)]==['REQUEST.md']
        assert z.testzip() is None
        archive=sample(z)
    page.click('#devAudit')
    page.set_input_files('#devZip',{'name':'test.zip','mimeType':'application/zip','buffer':archive})
    page.evaluate("()=>{document.querySelector('#devStart').click();document.querySelector('#devCancel').click();}")
    assert '已取消' in page.inner_text('#devInfo')
    page.click('#devStart')
    page.wait_for_selector('#devJson:visible')
    report=json.loads(download(page,'#devJson'))
    assert [f['rule'] for f in report['findings']]==['SEC01','CAP01','LOCAL01']
    assert 'e'*35 not in json.dumps(report)
    assert report['sha256']==sha256(archive).hexdigest()
    (dest/'synthetic-report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf8')
    folder=dest/f'folder-{width}'
    folder.mkdir(exist_ok=True)
    with ZipFile(BytesIO(archive)) as zipfile:
        for key in ['README.md','LICENSE','index.mjs','extension.json']:
            (folder/key).write_bytes(zipfile.read(key))
    page.set_input_files('#devFolder',folder)
    page.click('#devStart')
    page.wait_for_selector('#devJson:visible')
    assert 'SEC01' in page.inner_text('#devResult')
    page.reload(wait_until='domcontentloaded')
    page.wait_for_selector('#developerCenter[open]')
    assert page.input_value('#devText')==''
    page.click('#devReturn')
    page.wait_for_selector('#developerCenter',state='detached')
    page.click('[data-market-tab="source"]')
    page.click('#sourceDeveloper')
    page.keyboard.press('Escape')
    page.wait_for_selector('#developerCenter',state='detached')
    assert page.get_attribute('[data-market-tab="source"]','aria-selected')=='true'
    assert not errors,errors[:3]
    print('PASS',width)
with sync_playwright() as pp:
    binary=os.getenv('CHROMIUM_PATH') or next((Path(os.getenv('LOCALAPPDATA','~')).expanduser()/'ms-playwright').rglob('chrome-headless-shell.exe'),None)
    browser=pp.chromium.launch(executable_path=str(binary) if binary else None)
    print(browser.version)
    for width in (1240,360):
        page=browser.new_page(viewport={'width':width,'height':820},color_scheme='dark' if width<640 else 'light')
        page.set_default_timeout(6500)
        page.route('**/*',fulfill)
        page.add_init_script("Object.defineProperty(navigator,'clipboard',{value:{writeText:async()=>{throw Error('denied')}}})")
        page.on('pageerror',lambda e:errors.append(str(e)))
        try:run(page,width)
        except Exception:
            print(errors[:4])
            page.screenshot(path=dest/f'debug-{width}.png')
            raise
        page.close()
    browser.close()
