interface Window { showDeveloper:(submit:boolean,restore:()=>void)=>void }
type KitAssets={version:string;sdkVersion:string;guides:Record<string,string>;sdk:Record<string,string>};
declare const developerKit:KitAssets;
const developerPrompt='请先读 README.md、REQUEST.md 和 docs/AI-DEVELOPMENT-GUIDE.md，按随包规范完成插件，仅申请必要权限，运行测试、自检、构建与打包，报告产物及未验证项。';
const developerAbilities:Record<string,string>={
  消息:'仅当前事件，不需要额外权限',定时:'需用户单独开启调度白名单',
  媒体:'远程下载需要 network',模型:'远程推理需要 network 与用户授权',
  存储:'优先使用设置项，磁盘读写需要 filesystem','外部 API':'请求远端服务需要 network',
};
function developerBundle(language:string,request:string,complete:boolean){
  const sdk={...developerKit.sdk};
  delete sdk[language==='ts'?'index.mjs':'index.ts'];
  const pkg={name:'hello-hakimi',version:'1.0.0',private:true,language,type:'module',license:'MIT',
    engines:{node:'>=24'},scripts:{
      build:'node tools.mjs build',dev:'npm run build && node dev.mjs && node examples.mjs',
      test:'npm run build && node --test dev.mjs examples.mjs',check:'node tools.mjs check',pack:'node tools.mjs pack',
    }};
  const {name,version,license,engines}=pkg;
  sdk['package.json']=JSON.stringify(pkg,null,2);
  sdk['package-lock.json']=JSON.stringify({name,version,lockfileVersion:3,requires:true,packages:{'':{name,version,license,engines}}},null,2);
  sdk['REQUEST.md']=request;
  if(complete)sdk['AI-PROMPT.txt']=developerPrompt;
  for(const [file,value] of Object.entries(developerKit.guides)){
    if(complete || file!=='AUTHORING.md')sdk['docs/'+file]=value;
  }
  const encoder=new TextEncoder();
  return developerPack(new Map(Object.entries(sdk).map(([file,value])=>[file,encoder.encode(value)])));
}
function developerSave(filename:string,value:BlobPart){
  const link=document.createElement('a');
  const url=URL.createObjectURL(new Blob([value],{type:'application/octet-stream'}));
  link.href=url;
  link.download=filename;
  link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1200);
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
 #developerCenter .dev-actions{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px}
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
 @media(max-width:660px){#developerCenter main,#developerCenter header{padding:12px}#developerCenter .dev-grid{grid-template-columns:minmax(0,1fr)}#developerCenter .dev-actions{grid-template-columns:1fr 1fr}#developerCenter nav{max-height:160px;overflow:auto}}
 </style>
 <header><div><h2 id="developerTitle">插件开发者中心</h2><small id="devVersions"></small></div><button id="devReturn" autofocus>返回</button></header>
 <main>
 <div class="dev-row"><label>开发语言 <select id="devLang" data-aq-skip="1"><option value="ts">TypeScript</option><option value="js">JavaScript</option></select></label><small>仅在本机生成与检查，不上传、不安装、不调用模型。</small></div>
 <div class="dev-actions">
 <button id="devTemplate">下载开发模板</button><button id="devCopy">复制 AI 提示词</button>
 <button id="devFull">下载完整开发包</button><button id="devAudit">插件自检</button>
 </div>
 <div id="devFallback" class="dev-box" hidden><label>剪贴板不可用，请手动复制<textarea id="devManual" readonly></textarea></label><button id="devManualSave">下载文本</button></div>
 <details class="dev-box" id="devRequirements"><summary>定制 AI 开发材料</summary>
 <p>填写后请预览 REQUEST.md。需求只写入完整开发包，不改变模板代码、权限或路径。不要填写密钥和私人资料。</p>
 <div class="dev-row"><label>建议 ID <input id="devId" maxlength="40" placeholder="hello-hakimi"></label><label>插件名 <input id="devName" maxlength="48" placeholder="初次见面"></label></div>
 <label>功能描述<textarea id="devText" maxlength="2000" placeholder="例：只在收到 /hello-kit 时回复一句欢迎语"></textarea></label>
 <div id="devCaps" class="dev-row"></div>
 <pre id="devPreview" class="dev-code"></pre><button id="devClear">清空需求</button>
 </details>
 <section class="dev-box" id="devCheck" tabindex="-1" hidden>
 <h3>检查待发布的插件</h3>
 <p>拖入一个 ZIP 或选择目录。仅在本机 Worker 读取内容，不执行插件。检查清单、权限与静态规则，语法需本机复核。ZIP ≤ 20 MiB，展开 ≤ 50 MiB，最多 500 项。</p>
 <div class="dev-row"><label>ZIP <input type="file" id="devZip" accept=".zip"></label><label id="devFolderLabel">目录 <input type="file" webkitdirectory multiple id="devFolder"></label></div>
 <p role="status" id="devInfo">没有选中文件</p>
 <div class="dev-row"><button id="devStart" disabled>开始本地检查</button><button id="devCancel" disabled>取消</button>
 <button id="devJson" hidden>JSON 报告</button><button id="devMarkdown" hidden>Markdown 报告</button></div>
 <pre id="devResult"></pre>
 </section>
 <div class="dev-grid">
 <aside><input type="search" id="devSearch" placeholder="搜索开发文档" aria-label="搜索开发文档"><nav id="devDirectory" aria-label="开发文档"></nav></aside>
 <article><div class="dev-row"><h3 id="devTopic"></h3><button id="devPage">下载 Markdown</button></div><div id="devArticle"></div></article>
 </div></main>`;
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
  const guides=Object.entries(developerKit.guides);
  const topic=(text:string)=>text.split('\n')[0]!.replace(/^#\s*/,'');
  let selected=submit?'SUBMIT.md':'QUICKSTART.md';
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
  function update(){
    const valid=!id.value||/^(?!test-)[a-z][a-z0-9-]{1,39}$/.test(id.value);
    full.disabled=!valid||/[\\/:*?"<>|\u0000-\u001f]/.test(name.value)||name.value.length>48||desc.value.length>2000;
    preview.textContent=full.disabled?'请核对 ID、名称与长度。ID 使用小写字母开头的 2–40 位字母、数字或连字符。':
      ['# 开发需求',name.value||'初次见面',id.value||'hello-hakimi',lang.value==='ts'?'TypeScript':'JavaScript',
      desc.value||'仅在收到 /hello-kit 时响应一次。','## 能力建议（均未授权）',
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
    const file=(complete?'sdk-':'template-')+developerKit.sdkVersion+'-'+lang.value+'.zip';
    developerSave(file,developerBundle(lang.value,request,complete));
  };
  developerNode(root,'devTemplate').onclick=()=>save(false);
  full.onclick=()=>save(true);
  const button=developerNode(root,'devCopy');
  button.onclick=()=>void copy(developerPrompt,button);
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
  const dialog=document.createElement('dialog');
  dialog.id='developerCenter';
  dialog.setAttribute('aria-labelledby','developerTitle');
  dialog.innerHTML=developerTemplate();
  developerNode(dialog,'devVersions').textContent='宿主 '+developerKit.version+' · SDK '+developerKit.sdkVersion+
    ' · 示例 1.0.0 · API 1 · 第三方插件兼容性待验证';
  const copy=developerClipboard(dialog);
  developerForm(dialog,copy);
  developerDocs(dialog,copy,submit);
  developerInspection(dialog,submit);
  developerNode(dialog,'devReturn').onclick=()=>dialog.close();
  dialog.addEventListener('close',()=>{
    developerRemember(false);
    dialog.remove();
    restore();
  },{once:true});
  dialog.addEventListener('keydown',event=>{if(event.key==='Escape')event.stopPropagation();});
  document.body.append(dialog);
  dialog.showModal();
  developerRemember(true);
};
