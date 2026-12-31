"""Run the real settings view against a synthetic model API, without network or credentials."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import os
root=Path('.runtime-ts/public')
binary=os.getenv('CHROMIUM_PATH') or next((Path(os.getenv('LOCALAPPDATA','~'))/'ms-playwright').rglob('chrome-headless-shell.exe'),None)
with sync_playwright() as pp:
    b=pp.chromium.launch(executable_path=str(binary) if binary else None,args=['--disable-gpu'])
    for w in [1240,360]:
        p=b.new_page(viewport={'width':w,'height':800})
        p.set_default_timeout(3000)
        errors=[]
        p.on('pageerror',lambda e:errors.append(str(e)))
        p.route('**/*',lambda r:r.abort())
        p.set_content((root/'partials/08-access-ops-market.html').read_text('utf8'))
        p.evaluate("""()=>{ window.posts=[];window.saved=false;window.api=async(path,method,payload)=>{
          if(method==='POST'){
            if(window.fail)throw Error('fixture');
            saved=payload.semanticAux.autoPromoteGlobalKnowledge;posts.push(saved)
          }
          return {ok:true,semanticAux:{enabled:true,autoPromoteGlobalKnowledge:saved,backend:'antigravity'},tasks:{sleepLlmEnabled:true},silenceJudge:{mode:'shadow',threshold:0.45}}
        }}""")
        p.add_script_tag(path=str(root/'views/small-model-hub.js'))
        def toggle():
            p.locator('#smhPublicKnowledge').evaluate('(e)=>e.click()')
        assert p.locator('#smhTaskSleepChk').is_checked()
        assert not p.locator('#smhPublicKnowledge').is_checked()
        toggle()
        p.evaluate('window.refreshSmallModelHub()')
        assert p.locator('#smhPublicKnowledge').is_checked()
        p.evaluate('window.fail=true')
        toggle()
        assert p.locator('#smhPublicKnowledge').is_checked()
        p.evaluate('window.fail=false')
        toggle()
        assert p.evaluate('posts')==[True,False]
        assert not errors,errors
        print('PASS',w)
        p.close()
    b.close()
