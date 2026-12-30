// Exercise the actual packaged scripts. No live profile, bridge, browser port or external requests.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import {pathToFileURL} from 'node:url';

const browser=process.env.CHROME_PATH || (process.platform==='win32'
  ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : 'google-chrome');
const root=resolve('.runtime-ts/public');
const read=name=>readFileSync(join(root,name),'utf8');
const scripts=new Set();
const head='<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\' file:; style-src \'unsafe-inline\' file:; img-src data: file:; font-src file:; connect-src \'none\'; form-action \'none\'">'+
  '<script>window.failures=[];window.addEventListener("error",e=>{if(e.message) failures.push(e.message)});'+
  'window.addEventListener("unhandledrejection",e=>failures.push(String(e.reason)));'+
  'window.fetch=async()=>Response.json({ok:true,data:{},config:{},items:[],messages:[],sessions:[],roles:[],groups:[],friends:[]});</script>';
const html=read('console.html')
  .replace(/<!-- @include (partials\/[\w-]+\.html) -->/g,(_,name)=>read(name))
  .replace(/(src|href)="\/((?:views|styles)\/[\w.-]+)"/g,(_,key,name)=>{
    const url=pathToFileURL(join(root,name)).href;
    if(key==='src') scripts.add(url);
    return key+'="'+url+'"';
  }).replace('<head>','<head>'+head);

// This function runs in the disposable page, with the same form and route bindings as production.
async function exercise() {
  const check=(condition,name)=>{if(!condition) throw new Error(name);};
  const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  const routes=[];
  function verify(page){
    const panels=[...document.querySelectorAll('[data-page]:not([hidden])')];
    check(currentConsolePage===page && location.hash==='#'+page,'route '+page+' '+location.hash);
    check(panels.length>0 && panels.every(p=>p.dataset.page===page),'panel '+page);
    check(document.getElementById('pageTitle').textContent===consolePages[page][0],'title '+page);
    const selected=[...document.querySelectorAll('#mainNav [aria-current="page"]')];
    check(selected.every(p=>p.dataset.view===page),'selection '+page);
    routes.push(page);
  }
  for(const page of ['memory','sessions','persona','social-v2','onboarding','overview']){
    const btn=document.querySelector('#mainNav [data-view="'+page+'"]');
    check(btn,'missing button '+page);
    btn.click();
    for(let i=0;i<25 && currentConsolePage!==page;i++) await pause(20);
    verify(page);
    check(btn.getAttribute('aria-current')==='page','aria '+page);
  }
  for(const [old,page] of Object.entries({roles:'persona',mem:'memory',whitelist:'sessions',access:'sessions',
    wx:'wechat',tg:'telegram',dc:'discord',bili:'bilibili',dy:'douyin',music:'ncm',v1:'social-v2',
    store:'market',settings:'operations','ext:absent':'overview','not-a-page':'overview'})){
    setConsolePage(old);
    verify(page);
  }
  for(const page of ['slang','usage','reference']){
    setConsolePage(page);
    verify(page);
  }
  setConsolePage('live');
  verify('live');
  check(liveStreamStarted,'stream not started');
  const stream=liveStreamAbort;
  setConsolePage('overview');
  verify('overview');
  check(!liveStreamStarted && !liveStreamAbort && !mcpLivePollTimer && (!stream || stream.signal.aborted),'stream leak');
  const sidebar=window.SidebarNavLogic;
  check(sidebar.resolvePluginIconKey({tags:['piano']})==='music','plugin tag');
  check(sidebar.resolvePluginIconKey({commands:[{name:'phone'}]})==='phone','plugin command');
  check(sidebar.resolvePluginIconKey({icon:'mic',tags:['phone']})==='mic','explicit plugin icon');
  check(sidebar.reorderItemInList(['a','b','c'],'c',0).join(',')==='c,a,b','reorder');
  const seen=[];
  const lifecycle=createPageLifecycle();
  lifecycle.hydrate('one',true,false,()=>seen.push(1));
  lifecycle.hydrate('two',true,false,()=>seen.push(2));
  await pause(500);
  lifecycle.hydrate('two',true,false,()=>seen.push(3));
  await pause(420);
  check(seen.join(',')==='2','stale hydration or cache miss');
  check(window.failures.length===0,window.failures.slice(0,3).join(' / '));
  return {width:innerWidth,routeChecks:routes.length,pages:new Set(routes).size};
}

// Connect only to the private child process via its inherited anonymous debugging pipes.
function pipe(child){
  let next=0,buffer='';
  const pending=new Map();
  let terminal;
  const fail=err=>{terminal ??= err;for(const req of pending.values()) req.reject(err); pending.clear();};
  child.on('error',fail);
  child.on('exit',()=>fail(new Error('Chrome closed')));
  child.stdio[3].on('error',fail);
  child.stdio[4].on('error',fail);
  child.stdio[4].on('end',()=>fail(new Error('Chrome pipe ended')));
  child.stdio[4].setEncoding('utf8').on('data',data=>{
    buffer+=data;
    for(let i;(i=buffer.indexOf('\0'))!==-1;){
      const msg=JSON.parse(buffer.slice(0,i));
      buffer=buffer.slice(i+1);
      const req=pending.get(msg.id);
      if(!req) continue;
      pending.delete(msg.id);
      if(msg.error) req.reject(new Error(msg.error.message));
      else req.resolve(msg.result);
    }
  });
  return (method,params={},sessionId)=>new Promise((resolve,reject)=>{
    if(terminal)return reject(terminal);
    const id=++next;
    pending.set(id,{resolve,reject});
    child.stdio[3].write(JSON.stringify({id,method,params,sessionId})+'\0');
  });
}

async function run(width){
  const dir=mkdtempSync(join(tmpdir(),'hakimi-offline78-'));
  const file=join(dir,'offline.html');
  writeFileSync(file,html);
  const chrome=spawn(browser,['--headless=new','--no-first-run','--no-default-browser-check','--disable-component-update','--disable-sync','--disable-background-networking',
    '--disable-extensions','--disable-gpu','--remote-debugging-pipe','--user-data-dir='+join(dir,'profile'),'about:blank'],
    {windowsHide:true,stdio:['ignore','ignore','ignore','pipe','pipe']});
  const closed=once(chrome,'close').catch(()=>{});
  const request=pipe(chrome);
  let stage='start',expired=false;
  const send=(method,...args)=>{stage=method;return request(method,...args)};
  const timer=setTimeout(()=>{
    expired=true;
    console.error('Chrome deadline',width,stage);
    chrome.kill();
  },45000);
  try {
    const {targetId}=await send('Target.createTarget',{url:'about:blank'});
    const {sessionId}=await send('Target.attachToTarget',{targetId,flatten:true});
    const page=(method,params)=>send(method,params,sessionId);
    await page('Emulation.setDeviceMetricsOverride',{width,height:900,mobile:false,deviceScaleFactor:1});
    await page('Profiler.enable');
    await page('Profiler.startPreciseCoverage',{callCount:true,detailed:true});
    const url=pathToFileURL(file).href;
    await page('Page.navigate',{url});
    const evaluate=async expression=>{
      const {result,exceptionDetails}=await page('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});
      if(exceptionDetails) throw new Error(exceptionDetails.exception?.description||exceptionDetails.text);
      return result.value;
    };
    for(let i=0;i<100;i++){
      await wait(100);
      if(await evaluate('location.href==='+JSON.stringify(url)+' && document.readyState==="complete"')) break;
    }
    await wait(550);
    const checks=await evaluate('('+exercise.toString()+')()');
    assert.equal(checks.width,width);
    const coverage=await page('Profiler.takePreciseCoverage');
    const result=coverage.result.filter(script=>scripts.has(script.url));
    assert.ok(scripts.size>=100);
    assert.deepEqual(new Set(result.map(script=>script.url)),scripts);
    const functions=result.flatMap(script=>script.functions.slice(1));
    const called=functions.filter(f=>f.ranges[0].count>0).length;
    const executed=result.filter(s=>s.functions.slice(1).some(f=>f.ranges[0].count>0)).length;
    assert.ok(called>100 && executed>25);
    if(process.argv[2]){
      mkdirSync(process.argv[2],{recursive:true});
      writeFileSync(join(process.argv[2],'coverage-browser78-'+width+'.json'),JSON.stringify({result}));
    }
    console.log(JSON.stringify({...checks,scripts:scripts.size,executed,observed:functions.length,called}));
  } finally {
    if(!expired && chrome.pid && !chrome.killed && chrome.exitCode===null && !chrome.signalCode)
      await send('Browser.close').catch(()=>{if(chrome.exitCode===null && !chrome.signalCode)chrome.kill()});
    await closed;
    clearTimeout(timer);
    rmSync(dir,{recursive:true,force:true,maxRetries:6,retryDelay:160});
    assert.ok(!expired,'Chrome exceeded 45000ms');
  }
}
for(const width of [390,1440]) await run(width);
