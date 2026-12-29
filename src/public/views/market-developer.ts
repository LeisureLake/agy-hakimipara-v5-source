interface Window { __catMcpOpenExternalUrl?:(url:string)=>Promise<{ok?:boolean}>; showDeveloper:(submit:boolean,restore:(action?:'install'|'publish')=>void)=>void }
type KitAssets={version:string;sdkVersion:string;guides:Record<string,string>;sdk:Record<string,string>};
declare function getDeveloperKit():KitAssets;
declare function developerFiles(kit:KitAssets,language:string,request:string,complete:boolean):Record<string,string>;
declare function developerMarkdownKit(kit:KitAssets,language:string,request:string):string;
const developerAbilities:Record<string,string>={
  消息:'仅当前事件，不需要额外权限',定时:'需用户单独开启调度白名单',
  媒体:'远程下载需要 network',模型:'远程推理需要 network 与用户授权',
  存储:'优先使用设置项，磁盘读写需要 filesystem','外部 API':'请求远端服务需要 network',
};
function developerBundle(language:string,request:string,complete:boolean){
  const sdk=developerFiles(getDeveloperKit(),language,request,complete);
  const encoder=new TextEncoder();
  return developerPack(new Map(Object.entries(sdk).map(([file,value])=>[file,encoder.encode(value)])));
}
type DeveloperPicker=(options:{suggestedName:string})=>Promise<{name:string;createWritable():Promise<FileSystemWritableFileStream>}>;
function developerDownload(status:HTMLElement,filename:string,blob:Blob,automatic:boolean){
    const link=document.createElement('a');
    link.download=filename;
    link.href=URL.createObjectURL(blob);
    link.textContent='下载 '+filename;
    status.append(link);
    if(automatic||filename.endsWith('.md'))link.click();
 }
async function writeDeveloperFile(file:Awaited<ReturnType<DeveloperPicker>>,blob:Blob){
  const stream=await file.createWritable();
  try{
    await stream.write(blob);
    await stream.close();
  }catch(error){
    await stream.abort().catch(()=>undefined);
    throw error;
  }
}
async function developerSave(filename:string,value:BlobPart|(()=>BlobPart)){
  const root=document.querySelector<HTMLDialogElement>('#developerCenter[open]');
  if(!root)return;
  const status=developerNode(root,'devSaveStatus');
  if(status.getAttribute('aria-busy')==='true')return;
  const previous=status.querySelector('a');
  if(previous)URL.revokeObjectURL(previous.href);
  status.hidden=false;
  status.setAttribute('aria-busy','true');
  status.textContent='正在准备 '+filename;
  try{
    const type=filename.endsWith('.zip')?'application/zip':'application/octet-stream';
    const blob=new Blob([typeof value==='function'?value():value],{type});
    const picker=(window as Window & {showSaveFilePicker?:DeveloperPicker}).showSaveFilePicker;
    if(typeof picker==='function'){
      try{
        const file=await picker.call(window,{suggestedName:filename});
        if(!root.open)return;
        await writeDeveloperFile(file,blob);
        status.textContent='已保存 '+file.name+'（'+blob.size+' 字节）';
        return;
      }catch(error){
        if(error instanceof Error&&error.name==='AbortError'){
          status.textContent='已取消保存 '+filename;
          return;
        }
        if(!root.open)return;
        status.textContent=filename.endsWith('.md')?'已请求下载。若未开始，请复制 MD 全文，或点击「本机下载」获取标准版。':'无法直接保存，请手动下载。';
      }
    }else{
      status.textContent='请查看下载列表。若未开始，请点击右侧链接或用浏览器打开控制台。';
    }
    developerDownload(status,filename,blob,typeof picker!=='function');
  }catch{
    status.textContent='无法生成下载文件，请重新打开开发者中心或使用浏览器重试。';
  }finally{
    status.removeAttribute('aria-busy');
  }
}
function developerNode<T extends HTMLElement=HTMLElement>(root:HTMLElement,id:string){
  const el=root.querySelector<T>('#'+id);
  if(!el)throw Error('开发者中心缺少组件 '+id);
  return el;
}
function developerTemplate(){
 return `
 <style>
 #developerCenter{color-scheme:light dark;box-sizing:border-box;width:min(1060px,96vw);max-height:92dvh;padding:0;border:1px solid #8796ad65;border-radius:19px;background:Canvas;color:CanvasText;box-shadow:0 24px 100px #0003;overscroll-behavior:contain}
 #developerCenter::backdrop{background:#111e3670;backdrop-filter:blur(4px)}
 #developerCenter *{box-sizing:border-box;overflow-wrap:anywhere}
 #developerCenter header{position:sticky;top:0;z-index:2;background:Canvas;padding:16px 22px;display:flex;align-items:center;justify-content:space-between;gap:10px;border-bottom:1px solid #8998ac40}
 #developerCenter h2,#developerCenter h3{margin:0;font-weight:650}
 #developerCenter #devReturn{white-space:nowrap;flex-shrink:0}
 #developerCenter label,#developerCenter summary,#developerCenter pre,#developerCenter p{color:inherit}
 #developerCenter #devLang{background-color:Canvas!important;color:CanvasText!important}
 #developerCenter input::placeholder{color:GrayText}
 #developerCenter h2{font-size:21px}
 #developerCenter main{padding:20px;display:grid;gap:16px}
 #developerCenter .dev-row{display:flex;gap:9px;align-items:center;flex-wrap:wrap}
 #developerCenter .dev-grid{display:grid;grid-template-columns:minmax(195px,25%) minmax(0,1fr);gap:18px}
 #developerCenter .dev-box{padding:16px;border:1px solid #8998ac55;border-radius:14px;background:#8daacd0a}
 #developerCenter button,#developerCenter select,#developerCenter input:not([type=checkbox]),#developerCenter textarea{border-radius:9px;max-width:100%;height:auto;display:inline-block;color:inherit;background:Canvas;min-height:38px;padding:8px 12px;border:1px solid #8796ad66}
 #developerCenter button:hover,#developerCenter button[aria-current=true]{background:#528fee20;border-color:#528fee}
 #developerCenter button:focus-visible{outline:2px solid #528fee}
 #developerCenter #devSaveStatus{position:sticky;bottom:0;background:Canvas;color:CanvasText;padding:10px 16px;border-top:1px solid #8998ac55;z-index:2}
 #developerCenter #devSaveStatus a{color:LinkText;margin-left:8px}
 #developerCenter .dev-actions{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
 #developerCenter .dev-actions button:first-child{background:#2659ce;color:white}
 #developerCenter nav button{text-align:left;width:100%;margin-top:6px}
 #developerCenter textarea,#developerCenter input[type=search]{width:100%;font:inherit}
 #developerCenter textarea{min-height:84px;resize:vertical}
 #developerCenter pre{white-space:pre-wrap;word-break:break-word;color:inherit;background:none;line-height:1.7;max-height:none;font:inherit}
 #developerCenter .dev-code{font-family:monospace;padding:12px;border-radius:12px;background:#7788ac18}
 #developerCenter article{font-size:14px;line-height:1.7;min-width:0}
 #developerCenter small{opacity:.78}
 #developerCenter summary{cursor:pointer;font-weight:600}
 #developerCenter [hidden]{display:none!important}
 #developerCenter section{scroll-margin-top:90px}
 @media(max-width:660px){#developerCenter main,#developerCenter header{padding:12px}#developerCenter .dev-grid{grid-template-columns:minmax(0,1fr)}#developerCenter .dev-actions{grid-template-columns:1fr}#developerCenter nav{max-height:160px;overflow:auto}}
 #developerCenter{--accent:#3655ce;--ink:#152448;--muted:#506080;--line:#dce3f2;--paper:#fff;--wash:#f5f7fe;--tint:#eaefff;color-scheme:light;width:min(870px,95vw);background:var(--paper);color:var(--ink);font:14px/1.6 system-ui,sans-serif;border:1px solid var(--line);border-radius:24px;box-shadow:0 24px 96px #14285240}
 html[data-theme="dark"] #developerCenter{--ink:#edf2ff;--muted:#bac7e5;--accent:#a7bcff;--line:#384761;--paper:#182033;--wash:#202b42;--tint:#253659;color-scheme:dark}
 #developerCenter header{background:var(--paper);padding:18px 26px;border-color:var(--line)}
 #developerCenter main{margin:0;max-width:none;padding:20px 26px 26px;gap:14px}
 #developerCenter .dev-hero{background:linear-gradient(115deg,var(--tint),var(--wash));padding:22px;display:grid;grid-template-columns:auto minmax(0,1fr);gap:14px 18px;border-radius:18px}
 #developerCenter .dev-mark{display:grid;place-items:center;width:56px;height:56px;background:linear-gradient(130deg,#3269df,#7858cf);color:white;border-radius:16px;box-shadow:0 6px 18px #3854bc26}
 #developerCenter h3{font-size:16px;line-height:1.45;color:var(--ink)}
 #developerCenter #devAiTitle{font-size:21px}
 #developerCenter p{margin:5px 0 15px;color:var(--muted);line-height:1.65}
 #developerCenter .dev-direct{grid-column:1/-1;border-top:1px solid var(--line);padding-top:12px;display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;font-size:13px;color:var(--muted)}
 #developerCenter #devDirect{margin-left:16px}
 #developerCenter a{color:var(--accent);text-decoration:underline;text-underline-offset:3px;font-weight:600}
 #developerCenter .dev-flow{display:grid;grid-template-columns:1fr 1fr;gap:14px}
 #developerCenter .dev-flow section{padding:18px;border:1px solid var(--line);border-radius:16px;display:flex;flex-direction:column}
 #developerCenter .dev-flow .dev-row{margin-top:auto}
 #developerCenter .dev-box{background:var(--wash);border:1px solid var(--line);padding:13px 16px}
 #developerCenter details[open]>summary{margin-bottom:15px}
 #developerCenter button{transition:background .15s;transform:none!important;scale:1!important;box-shadow:none;cursor:pointer;line-height:1.4;font-size:13px;font-weight:600;padding:9px 15px;border:1px solid var(--line);background:var(--paper);color:var(--ink);border-radius:10px;margin:0}
 #developerCenter button.dev-primary{background:#3459ce;border-color:#3459ce;color:white;box-shadow:0 3px 9px #284eb21f}
 #developerCenter button.dev-primary:hover{background:#2546ae}
 #developerCenter button:disabled{opacity:.55;cursor:not-allowed}
 #developerCenter #devSaveStatus{background:var(--paper);color:var(--ink)}
 #developerCenter #devSaveStatus a{color:var(--accent)}
 @media(max-width:660px){#developerCenter main,#developerCenter header{padding:14px}#developerCenter .dev-flow,#developerCenter .dev-hero{grid-template-columns:minmax(0,1fr)}#developerCenter .dev-mark{display:none}#developerCenter .dev-hero,#developerCenter .dev-flow section{padding:14px}#developerCenter h2{font-size:18px}#developerCenter button{padding:9px 11px}}
 </style>
 <header><div><h2 id="developerTitle">插件开发者中心</h2><small id="devVersions"></small></div><button id="devReturn" autofocus>返回</button></header>
 <main>
 <section class="dev-hero" aria-labelledby="devAiTitle">
 <div class="dev-mark" aria-hidden="true"><svg viewBox="0 0 40 40" width="36" height="36" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M14 12 5 20l9 8m12-16 9 8-9 8M23 6l-6 28"/></svg></div>
 <div><h3 id="devAiTitle">用 AI 开发插件</h3>
 <p>把指南发给 AI，描述你想做的功能，让它交付可安装的 ZIP。</p>
 <div class="dev-row"><button id="devAi" class="dev-primary">↓ 下载 AI 开发指南</button><button id="devCopy">复制提示词</button><button id="devCopyMd">复制 MD 全文</button></div>
 </div>
 <div class="dev-direct">
 <div><b>分享标准版</b> · 无需登录，不含自定义需求<br>
 <a id="devPublic" href="https://raw.githubusercontent.com/LeisureLake/agy-hakimipara/refs/heads/beta/public/views/hakimipara-ai.md" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer">GitHub 公开直链 ↗</a>
 <a id="devDirect" href="/views/hakimipara-ai.md" download="HakimiPara-AI.md">本机下载</a></div>
 <button id="devCopyLink">复制公开链接</button></div>
 <div id="devExternal" hidden style="grid-column:1/-1"><label><span role="status" id="devOpenInfo"></span>
 <input id="devAddress" readonly aria-label="公开指南地址" style="width:100%"></label></div>
 </section>
 <div class="dev-flow">
 <section><h3>本地测试</h3><p>先检查 ZIP，再导入控制台试用。</p><div class="dev-row"><button id="devAudit">插件自检</button><button id="devInstall">本地安装</button></div></section>
 <section><h3>投稿到插件商店</h3><p>可直接选包投稿，无需先安装。提交前可预览。</p><div class="dev-row"><button id="devPublish" class="dev-primary">打开投稿工作台 ↗</button><button id="devSubmitGuide">投稿指南</button></div></section>
 </div>
 <div id="devFallback" class="dev-box" hidden><label>全选复制下方内容，或粘贴到文本编辑器保存<textarea id="devManual" readonly></textarea></label><button id="devManualSave">下载文本</button></div>
 <details class="dev-box" id="devRequirements"><summary>填写插件需求（选填）</summary>
 <p>需求会写入单个 MD 和完整开发包中的 REQUEST.md。分享前请检查内容，不要填写密钥和私人资料。</p>
 <div class="dev-row"><label>建议 ID <input id="devId" maxlength="40" placeholder="hello-hakimi"></label><label>插件名 <input id="devName" maxlength="48" placeholder="初次见面"></label></div>
 <label>功能描述<textarea id="devText" maxlength="2000" placeholder="例：只在收到 /hello-kit 时回复一句欢迎语"></textarea></label>
 <div id="devCaps" class="dev-row"></div>
 <pre id="devPreview" class="dev-code"></pre><button id="devClear">清空需求</button>
 </details>
 <details class="dev-box" id="devPro"><summary>专业开发 · 模板、SDK 和 API 文档</summary>
 <div class="dev-row"><label>开发语言 <select id="devLang" data-aq-skip="1"><option value="ts">TypeScript</option><option value="js">JavaScript</option></select></label>
 <button id="devTemplate">下载开发模板</button><button id="devFull">下载完整开发包</button></div>
 <p>语言选择同时适用于 AI 开发指南。所有文件在本机生成。</p>
 <div class="dev-grid">
 <aside><input type="search" id="devSearch" placeholder="搜索开发文档" aria-label="搜索开发文档"><nav id="devDirectory" aria-label="开发文档"></nav></aside>
 <article><div class="dev-row"><h3 id="devTopic"></h3><button id="devPage">下载 Markdown</button></div><div id="devArticle"></div></article>
 </div></details>
 <section class="dev-box" id="devCheck"  tabindex="-1" hidden>
 <h3>检查待发布的插件</h3>
 <p>拖入一个 ZIP 或选择目录。仅在本机 Worker 读取内容，不执行插件。检查清单、权限与静态规则，语法需本机复核。ZIP ≤ 20 MiB，展开 ≤ 50 MiB，最多 500 项。</p>
 <div class="dev-row"><label>ZIP <input type="file" id="devZip" accept=".zip"></label><label id="devFolderLabel">目录 <input type="file" webkitdirectory multiple id="devFolder"></label></div>
 <p role="status" id="devInfo">没有选中文件</p>
 <div class="dev-row"><button id="devStart" disabled>开始本地检查</button><button id="devCancel" disabled>取消</button>
 <button id="devJson" hidden>JSON 报告</button><button id="devMarkdown" hidden>Markdown 报告</button></div>
 <pre id="devResult"></pre>
 </section>
</main>`;
}

function developerClipboard(root:HTMLElement){
  const manual=developerNode<HTMLTextAreaElement>(root,'devManual');
  developerNode(root,'devManualSave').onclick=()=>developerSave('prompt.txt',manual.value);
  return async(text:string,button:HTMLElement)=>{
    try {
      await navigator.clipboard.writeText(text);
      const prev=button.textContent;
      button.textContent='已复制';
      setTimeout(()=>{button.textContent=prev;},1500);
    } catch {
      developerNode(root,'devFallback').hidden=false;
      manual.value=text;
      manual.focus();
      manual.select();
    }
  };
}
function developerDocs(root:HTMLElement,copy:ReturnType<typeof developerClipboard>,submit:boolean){
  const directory=developerNode(root,'devDirectory'),content=developerNode(root,'devArticle');
  const search=developerNode<HTMLInputElement>(root,'devSearch');
  const developerKit=getDeveloperKit();
  const guides=Object.entries(developerKit.guides);
  const topic=(text:string)=>text.split('\n')[0]!.replace(/^#\s*/,'');
  let selected=submit?'SUBMIT.md':'QUICKSTART.md';
  const pro=developerNode<HTMLDetailsElement>(root,'devPro');
  pro.open=submit;
  developerNode(root,'devSubmitGuide').onclick=()=>{
    pro.open=true;
    selected='SUBMIT.md';
    search.value='';
    render();
    article();
    pro.scrollIntoView({block:'start'});
  };
  function article(){
    const text=developerKit.guides[selected]!;
    developerNode(root,'devTopic').textContent=topic(text);
    developerNode(root,'devPage').onclick=()=>developerSave(selected,text);
    content.replaceChildren();
    for(const [idx,part] of text.slice(text.indexOf('\n')).split('```').entries()){
      const code=idx%2===1;
      const block=document.createElement('pre');
      block.textContent=(code?part.slice(part.indexOf('\n')+1):part).trim();
      if(code){
        block.className='dev-code';
        const button=document.createElement('button');
        button.textContent='复制代码';
        button.onclick=()=>void copy(block.textContent||'',button);
        content.append(button);
      }
      content.append(block);
    }
  }
  function render(){
    const term=search.value.trim().toLowerCase();
    directory.replaceChildren();
    for(const [file,text] of guides){
      if(!text.toLowerCase().includes(term))continue;
      const button=document.createElement('button');
      button.textContent=topic(text);
      button.setAttribute('aria-current',String(file===selected));
      button.onclick=()=>{
        selected=file;
        render();
        article();
        developerNode(root,'devTopic').scrollIntoView({block:'center'});
      };
      directory.append(button);
    }
    if(!directory.childElementCount)directory.textContent='未找到相关文档';
  }
  search.oninput=render;
  render();
  article();
}
function developerExternal(root:HTMLElement){
  const publicGuide=developerNode<HTMLAnchorElement>(root,'devPublic');
  const address=developerNode<HTMLInputElement>(root,'devAddress');
  const info=developerNode(root,'devOpenInfo');
  address.value=publicGuide.href;
  address.onclick=()=>address.select();
  publicGuide.onclick=event=>{
    developerNode(root,'devExternal').hidden=false;
    info.textContent='如果没有打开浏览器，请复制以下地址。打开后可按 Ctrl+S 保存为 MD。';
    if(!window.__catMcpOpenExternalUrl)return;
    event.preventDefault();
    const failed=()=>{
      info.textContent='宿主未能打开浏览器，请复制以下地址。';
      address.focus();
      address.select();
    };
    try{
      void window.__catMcpOpenExternalUrl(publicGuide.href).then(result=>{
        if(result?.ok===false)failed();
      },failed);
    }catch{failed();}
  };
  return publicGuide;
}
function developerForm(root:HTMLElement,copy:ReturnType<typeof developerClipboard>){
  const field=(id:string)=>developerNode<HTMLInputElement>(root,id);
  const capList=developerNode(root,'devCaps');
  const options=Object.entries(developerAbilities).map(([title,reason])=>{
    const label=document.createElement('label'),el=document.createElement('input');
    el.type='checkbox';
    label.append(el,' '+title);
    capList.append(label);
    return {el,title,reason};
  });
  const id=field('devId'),name=field('devName'),desc=field('devText'),lang=field('devLang');
  const preview=developerNode(root,'devPreview');
  const full=developerNode<HTMLButtonElement>(root,'devFull');
  const ai=developerNode<HTMLButtonElement>(root,'devAi');
  const publicGuide=developerExternal(root);
  const embedded=!!window.__catMcpOpenExternalUrl||!/^https?:$/.test(location.protocol);
  const personalized=()=>!!(id.value||name.value||desc.value||lang.value!=='ts'||options.some(o=>o.el.checked));
  function update(){
    if(embedded)ai.textContent=personalized()?'查看定制 MD':'打开 AI 开发指南 ↗';
    const valid=!id.value||/^(?!test-)[a-z][a-z0-9-]{1,39}$/.test(id.value);
    full.disabled=!valid||/[\\/:*?"<>|\u0000-\u001f]/.test(name.value)||name.value.length>48||desc.value.length>2000;
    ai.disabled=full.disabled;
    developerNode<HTMLButtonElement>(root,'devCopyMd').disabled=full.disabled;
    preview.textContent=full.disabled?'请核对 ID、名称与长度。ID 使用小写字母开头的 2–40 位字母、数字或连字符。':
      ['# 开发需求',name.value||'插件名待定',id.value||'ID 待定',lang.value==='ts'?'TypeScript':'JavaScript',
      desc.value||'请按使用者在对话中提出的需求开发。','## 能力建议（均未授权）',
      ...options.filter(o=>o.el.checked).map(o=>'- '+o.title+' · '+o.reason)].join('\n\n');
  }
  root.addEventListener('input',update);
  update();
  developerNode(root,'devClear').onclick=()=>{
    id.value=name.value=desc.value='';
    for(const o of options)o.el.checked=false;
    update();
  };
  const save=(complete:boolean)=>{
    update();
    if(complete&&full.disabled)return;
    const request=complete?preview.textContent||'':'# 开发需求\n按 README.md 中的例子实现';
    const file=(complete?'sdk-':'template-')+getDeveloperKit().sdkVersion+'-'+lang.value+'.zip';
    void developerSave(file,()=>developerBundle(lang.value,request,complete));
  };
  developerNode(root,'devTemplate').onclick=()=>save(false);
  full.onclick=()=>save(true);
  ai.onclick=()=>{
    update();
    if(ai.disabled)return;
    if(embedded){
      if(!personalized())return publicGuide.click();
      const manual=developerNode<HTMLTextAreaElement>(root,'devManual');
      developerNode(root,'devFallback').hidden=false;
      manual.value=developerMarkdownKit(getDeveloperKit(),lang.value,preview.textContent||'');
      manual.focus();
      manual.select();
      manual.scrollIntoView({block:'center'});
      return;
    }
    const file='HakimiPara-'+getDeveloperKit().version+'-AI-'+lang.value+'.md';
    void developerSave(file,()=>developerMarkdownKit(getDeveloperKit(),lang.value,preview.textContent||''));
  };
  const direct=developerNode<HTMLAnchorElement>(root,'devDirect');
  const copyLink=developerNode(root,'devCopyLink');
  direct.hidden=embedded;
  copyLink.onclick=()=>void copy(publicGuide.href,copyLink);
  const copyMd=developerNode<HTMLButtonElement>(root,'devCopyMd');
  copyMd.onclick=()=>{
    update();
    if(!ai.disabled)void copy(developerMarkdownKit(getDeveloperKit(),lang.value,preview.textContent||''),copyMd);
  };
  const button=developerNode(root,'devCopy');
  button.onclick=()=>void copy('请根据附件中的开发规范和 REQUEST.md 开发插件，以我在对话里提出的功能为准。请完成测试、自检和打包，交付可直接安装的 plugin.zip、源码和使用说明。',button);
}
function developerInspection(root:HTMLDialogElement,submit:boolean){
  const button=(id:string)=>developerNode<HTMLButtonElement>(root,id);
  const info=developerNode(root,'devInfo'),result=developerNode(root,'devResult'),panel=developerNode(root,'devCheck');
  const zip=developerNode<HTMLInputElement>(root,'devZip'),folder=developerNode<HTMLInputElement>(root,'devFolder');
  const start=button('devStart'),cancel=button('devCancel'),json=button('devJson'),md=button('devMarkdown');
  let files:File[]=[],dir=false,task:Worker|null=null,timer=0;
  function stop(message:string){
    clearTimeout(timer);
    task?.terminate();
    task=null;
    start.disabled=!files.length;
    cancel.disabled=true;
    info.textContent=message;
  }
  function select(items:FileList|null,folderMode:boolean){
    files=Array.from(items||[]);dir=folderMode;
    result.textContent='';
    json.hidden=md.hidden=true;
    const bytes=files.reduce((sum,f)=>sum+f.size,0);
    stop(files.length+' 个输入文件 · '+bytes+' 字节 · '+(dir?'目录内文件':'ZIP 内条目将在检查时统计'));
  }
  function reveal(){
    panel.hidden=false;
    panel.focus();
    panel.scrollIntoView({block:'center'});
  }
  if(!('webkitdirectory' in folder))developerNode(root,'devFolderLabel').hidden=true;
  if(submit)panel.hidden=false;
  button('devAudit').onclick=reveal;
  zip.onchange=()=>{folder.value='';select(zip.files,false);};
  folder.onchange=()=>{zip.value='';select(folder.files,true);};
  panel.ondragover=ev=>ev.preventDefault();
  panel.ondrop=ev=>{ev.preventDefault();zip.value=folder.value='';select(ev.dataTransfer?.files||null,false);};
  cancel.onclick=()=>stop('已取消，未生成报告');
  root.addEventListener('close',()=>stop('已关闭'),{once:true});
  start.onclick=()=>{
    if(!files.length||task)return;
    start.disabled=true;cancel.disabled=false;
    json.hidden=md.hidden=true;
    result.textContent='';
    info.textContent='正在本地检查…';
    try {
      const worker=new Worker('/views/v5-developer-worker.js');
      task=worker;
      timer=window.setTimeout(()=>stop('检查超时，未完成'),15000);
      worker.onerror=()=>{if(task===worker)stop('检查器未能运行，未完成');};
      worker.onmessage=(ev:MessageEvent<{error?:string;json:string;md:string}>)=>{
        if(task!==worker)return;
        if(ev.data.error){stop(ev.data.error);return;}
        stop('静态检查结束，未执行插件。结果不代表安全认证。');
        result.textContent=ev.data.md;
        json.hidden=md.hidden=false;
        json.onclick=()=>developerSave('report.json',ev.data.json);
        md.onclick=()=>developerSave('report.md',ev.data.md);
      };
      worker.postMessage({files,dir});
    }catch{stop('当前浏览器无法启动检查，请使用随包 CLI');}
  };
}
function developerRemember(open:boolean){
  try {
    if(open)sessionStorage.setItem('market.developer','1');
    else sessionStorage.removeItem('market.developer');
  }catch{ return false; }
  return true;
}
window.showDeveloper=(submit,restore)=>{
  const developerKit=getDeveloperKit();
  const dialog=document.createElement('dialog');
  dialog.id='developerCenter';
  dialog.setAttribute('aria-labelledby','developerTitle');
  dialog.innerHTML=developerTemplate()+'<div id="devSaveStatus" role="status" hidden></div>';
  developerNode(dialog,'devVersions').textContent='宿主 '+developerKit.version+' · SDK '+developerKit.sdkVersion+
    ' · API 1';
  const copy=developerClipboard(dialog);
  developerForm(dialog,copy);
  developerDocs(dialog,copy,submit);
  developerInspection(dialog,submit);
  developerNode(dialog,'devReturn').onclick=()=>dialog.close();
  developerNode(dialog,'devInstall').onclick=()=>dialog.close('install');
  developerNode(dialog,'devPublish').onclick=()=>dialog.close('publish');
  dialog.addEventListener('close',()=>{
    const download=dialog.querySelector<HTMLAnchorElement>('#devSaveStatus a');
    if(download)URL.revokeObjectURL(download.href);
    developerRemember(false);
    dialog.remove();
    const action=dialog.returnValue;
    restore(action==='install'||action==='publish'?action:undefined);
  },{once:true});
  dialog.addEventListener('keydown',event=>{
    if(event.key!=='Escape')return;
    event.preventDefault();
    event.stopPropagation();
    dialog.close();
  });
  document.body.append(dialog);
  dialog.showModal();
  developerRemember(true);
};
