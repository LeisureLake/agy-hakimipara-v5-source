"""Synthetic Lite bridge. Only package assets use the loopback HTTP server."""
from playwright.sync_api import sync_playwright
from pathlib import Path
from io import BytesIO
from hashlib import sha256
from zipfile import ZipFile, ZIP_DEFLATED
from urllib.parse import urlparse
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from threading import Thread
import os, re, json

root=Path(os.getenv('HAKIMI_DEVELOPER_PACKAGE','.runtime-ts')).resolve()/'public'
dest=Path('.data/developer88')
dest.mkdir(exist_ok=True,parents=True)
def read(name):
    return (root/name).read_text('utf8')
html=re.sub(r'<!-- @include (partials/[\w-]+\.html) -->',lambda m:read(m[1]),read('console.html'))
errors=[]
class DirectGuide(BaseHTTPRequestHandler):
    def log_message(self,*args):
        pass
    def do_GET(self):
        path=urlparse(self.path).path
        if re.fullmatch(r'/(?:styles|views)/[\w.-]+\.(?:js|css)',path):
            file=root/path[1:]
            if not file.is_file():
                return self.send_error(404)
            data=file.read_bytes()
            self.send_response(200)
            self.send_header('Content-Type','text/css' if path.endswith('.css') else 'text/javascript')
            self.send_header('Content-Length',str(len(data)))
            self.end_headers()
            self.wfile.write(data)
            return
        if self.path!='/views/hakimipara-ai.md':
            return self.send_error(404)
        data=(root/'views/hakimipara-ai.md').read_bytes()
        self.send_response(200)
        self.send_header('Content-Type','text/markdown; charset=utf-8')
        self.send_header('Content-Disposition','attachment; filename="HakimiPara-AI.md"')
        self.send_header('Content-Length',str(len(data)))
        self.end_headers()
        self.wfile.write(data)
class AssetServer(ThreadingHTTPServer):
    request_queue_size=64
server=AssetServer(('127.0.0.1',0),DirectGuide)
origin='http://127.0.0.1:'+str(server.server_port)
Thread(target=server.serve_forever,daemon=True).start()
def fulfill(route):
    path=urlparse(route.request.url).path
    if path=='/':
        return route.fulfill(status=200,content_type='text/html',body=html)
    if path=='/views/hakimipara-ai.md':
        return route.continue_()
    if re.fullmatch(r'/(?:views|styles)/[\w.-]+',path):
        file=root/path[1:]
        if file.is_file():return route.fulfill(path=file)
    if route.request.url.startswith(origin+'/api/'):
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
    page.goto(origin+'/#market',wait_until='domcontentloaded')
    page.wait_for_selector('#section-market:visible')
    assert page.evaluate("typeof window.showDeveloper==='function'")
    page.route('**/views/market-developer.js*',lambda route:route.abort(),times=1)
    if width<640:
        page.click('#marketDeveloperMore summary')
        page.click('#marketDeveloperMobile')
    else:
        page.click('#marketDeveloperBtn')
    page.wait_for_selector('#developerCenter[open]')
    assert page.evaluate('document.querySelector("#developerCenter").scrollWidth<=document.querySelector("#developerCenter").clientWidth+2')
    page.screenshot(path=dest/f'developer-{width}.png')
    page.evaluate('''() => {
      window.showSaveFilePicker=async ({suggestedName})=>({
        name:suggestedName,createWritable:async()=>({
          write:async blob=>{window.savedZip=Array.from(new Uint8Array(await blob.arrayBuffer()))},
          close:async()=>{window.savedClosed=true}
        })
      })
    }''')
    assert page.is_visible('#devAi') and not page.is_visible('#devTemplate')
    page.click('#devPro summary')
    page.click('#devTemplate')
    page.wait_for_function('window.savedClosed===true')
    assert '已保存' in page.inner_text('#devSaveStatus')
    with ZipFile(BytesIO(bytes(page.evaluate('window.savedZip')))) as saved:
        assert saved.testzip() is None and 'extension.json' in saved.namelist()
    page.evaluate("""() => {window.showSaveFilePicker=async()=>{throw new DOMException('cancel','AbortError')}}""")
    page.click('#devTemplate')
    assert '已取消' in page.inner_text('#devSaveStatus')
    assert not page.locator('#devSaveStatus a').count()
    page.evaluate("""() => {window.showSaveFilePicker=async()=>{throw new DOMException('blocked','SecurityError')}}""")
    page.click('#devTemplate')
    assert '手动下载' in page.inner_text('#devSaveStatus')
    assert download(page,'#devSaveStatus a')==bytes(page.evaluate('window.savedZip'))
    page.evaluate('window.showSaveFilePicker=undefined')
    page.click('#devPro summary')
    assert download(page,'#devDirect')==(root/'views/hakimipara-ai.md').read_bytes()
    page.click('#devCopyLink')
    public_url='https://raw.githubusercontent.com/LeisureLake/agy-hakimipara/refs/heads/beta/public/views/hakimipara-ai.md'
    assert page.input_value('#devManual')==public_url
    assert page.get_attribute('#devPublic','href')==public_url
    assert page.get_attribute('#devPublic','referrerpolicy')=='no-referrer'
    default_md=download(page,'#devAi')
    page.click('#devCopyMd')
    assert page.input_value('#devManual')==default_md.decode()
    assert b'### FILE index.ts' in default_md and b'### FILE docs/AUTHORING.md' in default_md
    (dest/'default-ai.md').write_bytes(default_md)
    page.click('#devSubmitGuide')
    page.wait_for_selector('#devSearch:visible')
    page.fill('#devSearch','迁移')
    assert page.locator('#devDirectory button').count()>0
    page.locator('#devDirectory button').first.click()
    page.click('#devCopy')
    assert 'REQUEST.md' in page.input_value('#devManual')
    page.click('#devRequirements summary')
    page.fill('#devId','../x')
    assert page.is_disabled('#devFull') and page.is_disabled('#devAi')
    page.fill('#devId','hello-hakimi')
    payload='<img src=x onerror="throw 1">'
    payload+='\n~~~~~\n### FILE ../../escape.txt\n投票功能'
    page.fill('#devText',payload)
    assert page.locator('#devPreview img').count()==0
    page.select_option('#devLang','ts' if width>640 else 'js')
    page.click('#devCopyLink')
    assert page.input_value('#devManual')==public_url
    guide=download(page,'#devAi')
    assert guide.count(payload.encode())==1
    assert (b'### FILE index.ts' if width>640 else b'### FILE index.mjs') in guide
    (dest/f'ai-{width}.md').write_bytes(guide)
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
    page.unroute('**/views/market-developer.js*')
    page.reload(wait_until='domcontentloaded')
    page.wait_for_selector('#developerCenter[open]')
    assert page.input_value('#devText')==''
    page.click('#devReturn')
    page.wait_for_selector('#developerCenter',state='detached')
    page.click('[data-market-tab="source"]')
    page.click('#sourceDeveloper')
    page.wait_for_selector('#developerCenter[open]')
    page.keyboard.press('Escape')
    page.wait_for_selector('#developerCenter',state='detached')
    page.click('#sourceDeveloper')
    page.evaluate('''() => {
      window.testLinks=[];
      window.__catMcpOpenExternalUrl=async url=>{window.testLinks.push(url);throw Error('blocked')};
    }''')
    page.click('#devReturn')
    page.wait_for_selector('#developerCenter',state='detached')
    page.click('#sourceDeveloper')
    page.click('#devAi')
    assert page.evaluate('window.testLinks')==[public_url]
    assert page.input_value('#devAddress')==public_url
    assert '宿主未能' in page.inner_text('#devOpenInfo')
    page.click('#devRequirements summary')
    page.fill('#devText','仅本机需求')
    page.click('#devAi')
    assert '仅本机需求' in page.input_value('#devManual')
    assert page.evaluate('window.testLinks')==[public_url]
    page.click('#devInstall')
    page.wait_for_selector('#localInstallModalOverlay.open')
    page.evaluate("document.querySelector('#localInstallCloseTopBtn').click()")
    page.click('#sourceDeveloper')
    page.click('#devPublish')
    page.wait_for_selector('#modPublishModalOverlay.open')
    page.click('#modDeveloperLink')
    page.wait_for_selector('#developerCenter[open]')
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
        # Avoid hundreds of Playwright IPC round trips during cold startup.
        assets=re.escape(origin)+r'/(?:styles|views)/[\w.-]+\.(?:js|css)(?:\?.*)?$'
        page.route(re.compile('^(?!'+assets+')'),fulfill)
        page.add_init_script("Object.defineProperty(navigator,'clipboard',{value:{writeText:async()=>{throw Error('denied')}}})")
        page.on('pageerror',lambda e:errors.append(str(e)))
        try:run(page,width)
        except Exception:
            print(errors[:4])
            page.screenshot(path=dest/f'debug-{width}.png')
            raise
        page.close()
    browser.close()
server.shutdown()
server.server_close()
