import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createContext, runInContext } from 'node:vm';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

async function compare(scripts: string[], expression: string, setup = '') {
  async function run(root: string): Promise<unknown> {
    const context = createContext({ URL, URLSearchParams, esc: String, formatMemScopeOption: String });
    const execute = (source: string): unknown => runInContext(source, context, { timeout: 2000 });
    execute(`
      const window = globalThis;
      const btoa = input=>Array.from(input,c=>c.charCodeAt(0)).join(',');
      Date.now = ()=>100000;
      var marketState = {sourceInfo:{}};
      var MKT_ICO = {shield:"shield",compass:"compass",refresh:"refresh",puzzle:"puzzle"};
      var setTimeout = ()=>1, clearTimeout = ()=>{};
      const timers = [];
      const setInterval = (fn, ms) => timers.push(ms);
      const clearInterval = id => timers.push(-id);
      const nodes = {};
      const document = {
        hidden:false, addEventListener(){},
        getElementById(id){
          return nodes[id] ??= {setAttribute(name,value){this[name]=value;},dataset:{}, style:{}, classList:{remove(){},add(){},toggle(){}},replaceChildren(){}, addEventListener(event,fn){this[event]=fn;}};
        }
      };
    `);
    execute(setup);
    // Include the same split dependencies as the assembled console, in page order.
    const entries = root === 'compat' ? scripts : scripts.flatMap(name => {
      if (name === 'ops-hub') return ['v5-ops-panels', name];
      if (name === 'memory-audit-wiki') return ['v5-memory-groups',name];
      if (name === 'memory-starmap') return ['memory-formatters', 'memory-avatars', 'v5-starmap-controls', name];
      return [name];
    });
    for (const name of new Set(entries)) {
      execute(readFileSync(join(root, 'public', 'views', name + '.js'), 'utf8'));
    }
    return execute('(async()=>{' + expression + '})().then(value=>JSON.stringify(value))');
  }
  const expected = await run('compat');
  assert.equal(typeof expected, 'string');
  assert.equal(await run('dist'), expected);
}

test('memory profiles preserve linked identities, platform scopes and cached avatars', () => {
  return compare(
    ['memory-formatters', 'memory-avatars'],
    `
    const linkedIdentity = {qq:'12345', wechat:'wx1'};
    const rows = [
      {userId:'12345',groupId:'qq:group:12',nickname:'A',msgCount:4,linkedIdentity},
      {userId:'12345',groupId:'private',dmNickname:'B',msgCount:1,linkedIdentity},
      {userId:'wx1',groupId:'wechat:private',msgCount:3,linkedIdentity},
      {userId:'12345',groupId:'wechat:group:12'}
    ];
    const avatars = rows.map(p=>renderMemAvatarHtml(p.userId,'A',false,p));
    cacheMemAvatar('12345', 'data:image/png;base64,AA==');
    return [rows.map(memScopeKey),mergeProfilesByUser(rows),mergeProfilesByUser(rows,true),
      avatars,renderMemAvatarHtml('wx1','B',true,rows[2]),[-30,0,19.9,100,101].map(computeAffBarPctUi)];
  `,
  );
});

test('market sorting, capability warnings and local preview policy match 4.9.10', () => {
  return compare(
    ['market-cards'],
    `
    const items = [
      {id:'a', name:'A', stats:{downloads:1234,likes:1}, tags:['0-token'],updatedAt:'2025-12-05'},
      {id:'b', name:'B', downloads:1234,likes:2,capabilityDetails:[{id:'fs',risk:'high'},{id:'net'}]}
    ];
    const local = '/api/extensions/market/preview-image?source=catalog&id=a&key='+'a'.repeat(64);
    const remote = 'https://example.com/a.png';
    const before = [remote,local].map(isMarketPreviewImage);
    marketState.sourceInfo.allowRemoteImages = false;
    return [['downloads','name','updated'].map(mode=>sortMarketItems(items,mode)),
      items.map(resolveMarketMicroTag),items.map(summarizeMarketCapabilities),
      before,[remote,local].map(isMarketPreviewImage),marketImageAttribute(local)];
  `,
  );
});

test('poll scheduling preserves page visibility, background interval and cleanup', () => {
  return compare(
    ['poll-scheduler'],
    `
    const poll = HakimiPollScheduler;
    const log = [];
    poll.register('a',()=>log.push('a'),{pages:['chat'],intervalMs:50,immediate:true});
    poll.register('b',()=>log.push('b'),{allowWhenHidden:true,backgroundMultiplier:3});
    poll.notifyPageChange('memory');
    document.hidden = true;
    poll.notifyVisibilityChange();
    document.hidden = false;
    poll.notifyPageChange('chat');
    poll.notifyVisibilityChange();
    poll.setEnabled('b',false);
    const active = poll.getStats();
    poll.unregister('a');
    poll.unregister('b');
    return [log,timers,active,poll.getStats()];
  `,
  );
});

test('local market install preserves overwrite, approval and snapshot refresh order', () => {
  return compare(
    ['market-operations', 'market-install'],
    `
    const calls = [];
    let marketBusy = false, marketHighlightPluginId = '', marketLoadError = '', marketState;
    const __lastExtensionsPayload = {}, extGuideCache = new Map(), view = {};
    const getMarketView = ()=>view;
    const renderMarketPage = ()=>{}, updateSidebarMarketBadge = ()=>{}, invalidateMarketPanels = ()=>{};
    const setMarketTab = tab=>calls.push(tab);
    const showConsoleToast = msg=>calls.push(msg);
    const uiConfirm = async msg=>{calls.push(msg);return true;};
    const setTimeout = ()=>1, clearTimeout = ()=>{};
    const replies = [
      {needOverwrite:true,id:'abc',approvalId:'first'},
      {needConfirm:true,id:'abc',approvalId:'second',capabilityDetails:[{id:'store'}]},
      {ok:true,id:'abc'},
      {ok:true,extensions:[]}
    ];
    const api = async (...args)=>{calls.push(args);return replies.shift();};
    Object.assign(window,{marketBusy,marketHighlightPluginId,marketLoadError,marketState,
      __lastExtensionsPayload, extGuideCache, getMarketView, renderMarketPage, updateSidebarMarketBadge,
      invalidateMarketPanels, setMarketTab,showConsoleToast,uiConfirm,setTimeout,clearTimeout,api});
    const result = await installLocalExtension({fileName:'abc.zip',zipBase64:'AA=='});
    const ignored = ['pkg/.git/index','pkg/node_modules/a','pkg/icon.png','pkg/Thumbs.db'].map(shouldSkipBrowserUploadPath);
    return [calls,result,window.marketBusy,window.marketHighlightPluginId,ignored,window.marketState];
  `,
  );
});

test('heart panel fills 4.9.10 defaults and saves quiet hours', () => {
  return compare(
    ['hakimi-heart-panel'],
    `
    const calls = [];
    const api = async (...args)=>{
      calls.push(args);
      return {ok:true,state:{enabled:true,mood:{name:'calm'},diary:[{day:'12',line:'hello'}]}};
    };
    window.api = api;
    nodes.btnHhRefresh.click();
    for (let n=0;n<5;n++) await Promise.resolve();
    nodes.hhDndStart.value='22';
    nodes.btnHhSave.click();
    for (let n=0;n<10;n++) await Promise.resolve();
    return [calls,nodes.hhBadge.textContent,nodes.hhDiary.textContent,nodes.hhStatusMsg.textContent];
  `,
  );
});

test('whitelist draft survives refresh and preserves independent group and private modes on save', () => {
  return compare(
    ['whitelist-form'],
    `
    const calls = [];
    Object.assign(window,{
      wlSavedState:{},wlDraftDirty:false,
      parseCsvIdSet:id=>new Set(nodes[id].value.split(',').map(s=>s.trim()).filter(Boolean)),
      showConsoleToast:message=>calls.push(message),
      refresh:async()=>{},setTimeout:()=>0,
      api:async(...args)=>{calls.push(args);return {ok:true};}
    });
    const saved = {ownerQQ:12345,adminQQs:['12345',67890],allow:{groups:['1'],private:['2']},deny:{private:['3']},privateAccessMode:'blacklist'};
    applySavedWhitelistSnapshot(saved);
    const initial = computeWlDirty();
    nodes.obAllowGroups.value='1, 4';
    syncWlSaveBar();
    applySavedWhitelistSnapshot(saved);
    const draft = [wlDraftDirty,nodes.obAllowGroups.value];
    await saveWhitelistChanges();
    nodes.obOwnerQQ.value='55555';
    revertWhitelistDraft();
    return [initial,draft,calls,wlDraftDirty,nodes.obOwnerQQ.value,nodes.obAdminQQs.value];
  `,
  );
});

test('market guide renders setup checks and clears only stale panel data', () => {
  return compare(
    ['market-panels'],
    `
    const ext = {id:'example',enabled:true,hasSetupGuide:true};
    const guide = {checks:[{label:'status',status:'warn'}],steps:[{title:'Go'}],panelAction:'open'};
    window.extPanelHtmlCache = new Map([['example:open','a'],['other:open','b']]);
    invalidateMarketPanels(['example'],false);
    return [[...extPanelHtmlCache],renderSetupGuideHtml(ext,{guide}),renderSetupGuideHtml(ext,{loading:true})];
  `,
  );
});

test('diagnostics report uptime, local health and model settings', () => {
  return compare(
    ['stability-observability'],
    `
    const calls=[];
    window.api=async(...args)=>{
      calls.push(args);
      return {ok:true,diagnostics:{uptimeSec:90000,memoryHealth:{warnings:['heap'],sampleCount:2,heapGrowthMiB:1}},
        config:{fastPath:{openaiQuickModel:'alpha',geminiQuickModel:'beta'}}};
    };
    nodes.ovStabilityDiagDrawer.open=true;
    nodes.ovStabilityDiagDrawer.toggle();
    for(let n=0;n<5;n++) await Promise.resolve();
    await nodes.btnOvSaveQuickModels.click();
    return [calls,nodes.ovStabUptime.textContent,nodes.ovStabBadge.textContent,nodes.ovStabHint.textContent];
  `,
  );
});

test('empty Qzone history resets layout and clear control', () => {
  return compare(
    ['qzone-browse-history'],
    `
    const calls=[];
    window.api=async url=>{calls.push(url);return {ok:true,runs:[]};};
    await qzoneBrowseHistoryPanel.refresh();
    return [calls,nodes.qzHistoryLayout.hidden,nodes.qzHistoryCount.textContent,nodes.qzHistoryClear.disabled];
  `,
  );
});

test('bot panel stops its poller and ignores late history after leaving', () => {
  return compare(
    ['bot-chat'],
    `
    let stopped = 0;
    const panel = {request:null};
    const recorded = [];
    window.api=async url=>{recorded.push(url);return {ok:true,rows:[],rates:{}};};
    botPages.set('telegram',{panel,poll:{stop(){stopped++}}});
    const pending = renderBotHistory(panel,'/api/generic/admin/telegram');
    leaveChatBotSettings('telegram');
    leaveChatBotSettings('telegram');
    await pending;
    return [recorded,stopped,panel.request,botPages.size];
  `,
  );
});

test('NCM dashboard coalesces status reads and hydrates local settings', () => {
  return compare(
    ['ncm'],
    `
    const calls = [];
    window.api=async url=>{
      calls.push(url);
      return {ok:true,room:{active:false},config:{enabled:true,soloOpenCooldownMin:35},logs:['ready']};
    };
    await Promise.all([refreshNcmAdmin(),refreshNcmAdmin({fillForm:true})]);
    return [calls,nodes.navNcmBadge.textContent,nodes.ncmCfgSoloCdMin.value,nodes.ncmCfgEnabled.checked];
  `,
  );
});

test('sidebar minimal preset preserves disabled features and restore-all re-enables them', () => {
  return compare(
    ['sidebar-customizer'],
    `
    nodes.sbcInlinePresetMinimalBtn.click();
    nodes.sbcInlinePresetShowAllBtn.click();
    return changes;
  `,
    `
    window.addEventListener=()=>{};
    const changes=[];
    window.SidebarNavLogic={
      BUILTIN_SIDEBAR_ITEMS:[{id:'live',module:'core',label:'Live'},{id:'ncm',module:'music',label:'NCM',featureKey:'music'}],
      MINIMAL_SIDEBAR_VISIBLE_VIEWS:['live'],
      SIDEBAR_MODULES:[]
    };
    window.__catSidebarPrefs={get:()=>({disabledFeatures:['ncm']}),getActiveView:()=>'live',setHiddenAndDisabled:(...args)=>changes.push(args)};
    const load=document.getElementById;
    document.getElementById=id=>id.startsWith('sbcInlinePreset')?load(id):null;
  `,
  );
});

test('console search includes commands and installed extension settings', () => {
  return compare(
    ['console-search'],
    `
    window.__installedExtensionsMap = new Map([['id',{id:'id',name:'test',commands:['list'],settings:[{key:'offset'}]}]]);
    window.__getExtensionMarketList = ()=>[{id:'another',name:'Other',tags:['new']}];
    return ['list','offset','new'].map(query=>collectDynamicExtensionSearchMatches(query));
  `,
    `
    window.addEventListener=()=>{};
    document.querySelectorAll=()=>[];
  `,
  );
});

test('liquid toggle keeps disabled inputs passive and reuses initial checked state', () => {
  return compare(
    ['liquid-glass-toggle'],
    `
    const toggle = window.__lgToggleEngine;
    const el = {
      disabled:true,checked:true,
      closest(selector){return selector.startsWith('input') ? this : null;},
      matches(){return false;}
    };
    const state=toggle.getState(el);
    return [toggle.resolveHost(el,false),state.kind,state.p,state===toggle.getState(el),toggle.activeCount()];
  `,
    `window.addEventListener=()=>{};`,
  );
});

test('segment keyboard navigation wraps and skips disabled controls', () => {
  return compare(
    ['liquid-segmented'],
    `
    const calls = [];
    const items = [0,1,2].map(id=>({
      id,disabled:id===1,offsetParent:{},classList:{contains:()=>id===0},focus(){document.activeElement=this;}
    }));
    document.createElement=()=>({setAttribute(){}});
    const track={offsetParent:null,prepend(){},querySelectorAll:()=>items,addEventListener(type,fn){this[type]=fn;}};
    const options={itemSelector:'button',activeClass:'current',onPick:el=>calls.push(el.id)};
    mountLiquidSegmented(track,options);
    for (const key of ['ArrowRight','ArrowRight','End','Home']) track.keydown({key,preventDefault(){}});
    return [calls,mountLiquidSegmented(track,options)];
  `,
  );
});

test('market refresh shares reads and ignores stale responses after a forced refresh', () => {
  return compare(
    ['market-operations'],
    `
    const pending=[],calls=[],view={},snapshots=[];
    Object.assign(window,{
      getMarketView:()=>view,__lastExtensionsPayload:{},marketLoadError:'',
      updateSidebarMarketBadge:()=>{},syncInstalledExtensionsData:s=>snapshots.push(s),
      api:path=>new Promise(resolve=>{calls.push(path);pending.push(resolve);})
    });
    const old=refreshExtensionMarket();
    const same=old===refreshExtensionMarket();
    const fresh=refreshExtensionMarket({force:true});
    window.__extSchedulerState={interval:5};
    pending[1]({ok:true,extensions:['new']});
    await fresh;
    pending[0]({ok:true,extensions:['old']});
    await old;
    if(!same || snapshots.length!==1 || snapshots[0].extensions[0]!=='new') throw Error('stale snapshot');
    return [calls,snapshots,view.request];
  `,
  );
});

test('sidebar module ordering and plugin grouping preserve minimal and hidden views', () => {
  return compare(
    ['sidebar-nav-logic'],
    `
    const nav=SidebarNavLogic;
    const ids=nav.BUILTIN_SIDEBAR_ITEMS.map(item=>item.id);
    const plugins=[
      {id:'first',module:'daily',source:'market'},
      {id:'second',module:'channels',enabled:false},
      {id:'third',module:'unknown',source:'local'},
      {id:'fourth',module:'ops',loadFailed:true},
    ];
    return [
      nav.MINIMAL_SIDEBAR_VISIBLE_VIEWS,nav.applyModuleOrder(ids,['sessions','overview','retired']),
      nav.computeModuleVisibility(ids,{activeId:'sessions'}),nav.sanitizeHiddenViews(ids,ids),
      nav.partitionPluginCapsules(plugins,['third']),plugins.map(ext=>nav.renderPluginIconSvg(ext)),
      nav.stepSpring1D(0,0,1,0.016),nav.computeRubberBandOffset(45),nav.computeDragTiltDeg(-750)
    ];
  `,
  );
});

test('liquid glass keeps pixel displacement and shader source identical', () => {
  return compare(
    ['liquid-glass-optics'],
    `
    const optics=window.__lgOpticsMath;
    document.createElement=()=>({
      getContext(){return {
        createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)}),
        putImageData:image=>{this.pixels=Array.from(image.data);}
      };},
      toDataURL(){return this.pixels;}
    });
    return [
      optics.generateSliderDropletMapUrl(32,16,1),
      optics.generateAnalyticalSdfMapUrl(24,16,0.5,0.8,1),
      optics.generateCapsuleSnellMapUrl(18,12,1),
      optics.generateSegmentedDropletMapUrl(36,16,0.5,1),
      optics.generateDropletSquircleRimMapUrl(32,24,8,1),
      optics.VS_FULL,optics.FS_AURORA,optics.VS_LENS,optics.FS_LENS,optics.FS_WALLPAPER
    ];
  `,
  );
});

test('persona market newer selection wins a racing catalog request', () => {
  return compare(
    ['persona-soul-market'],
    `
    const pending=[],calls=[];
    window.api=path=>new Promise(resolve=>{calls.push(path);pending.push(resolve);});
    document.createElement=()=>({style:{}});
    nodes.soulMarketGrid={replaceChildren(){},appendChild(){}};
    const old=loadSoulMarketCatalog();
    const fresh=loadSoulMarketCatalog({forceRefresh:true});
    pending[1]({ok:true,cards:[],filteredCount:0,totalCount:2});
    await fresh;
    pending[0]({ok:false,error:'stale'});
    await old;
    return [calls,nodes.soulMarketCountMeta.textContent,nodes.soulMarketStatusMsg.textContent,soulMarketLoadedOnce];
  `,
  );
});

test('desktop stage restores avatar and QQ bubbles and closes event stream on exit', () => {
  return compare(
    ['pet-stage'],
    `
    events.state({data:JSON.stringify({config:{skin:'custom-avatar',fps:12},displayName:'test',workStatus:'idle'})});
    events.bubble({data:JSON.stringify({text:'hello',sender:'pet',channel:'qq',emotion:'curious'})});
    listeners.pagehide();
    return [events.url,events.closed,nodes.petNamePill.textContent,nodes.petCustomAvatar.src,
      nodes.petBubbleChannel.textContent,nodes.petBubbleText.textContent];
  `,
    `
    const listeners={};
    window.location={origin:'https://example.invalid',search:''};
    window.addEventListener=(name,cb)=>listeners[name]=cb;
    window.requestAnimationFrame=()=>1;
    window.performance={now:()=>100};
    window.fetch=async()=>({json:async()=>({ok:false})});
    let events;
    window.EventSource=class{
      constructor(url){this.url=url;events=this;}
      addEventListener(name,cb){this[name]=cb;}
      close(){this.closed=true;}
    };
  `,
  );
});

test('small model catalog keeps the selected model while filtering legacy choices', () => {
  return compare(
    ['small-model-hub'],
    `
    const select=document.getElementById('smhModelSelect');
    select.value='agy:private-option';
    window.smhAgyCatalog=[
      {id:'gemini-4-hydrogen-low',name:'Hydrogen'},
      {id:'gemini-3.8-flash',name:'Flash'},
      {id:'gemini-4-hydrogen-low',name:'Duplicate'}
    ];
    updateSmallModelCatalog();
    return [select.value,select.innerHTML];
  `,
    `
    document.readyState='loading';
    const load=document.getElementById;
    document.getElementById=id=>{
      const node=load(id);
      if (!('value' in node)) node.value='';
      return node;
    };
  `,
  );
});

test('market publication form preserves metadata, default license and imported file state', () => {
  return compare(
    ['market-publish'],
    `
    window.ensureMarketVarsInit=()=>{};
    window.upgradeMarketDynamicControls=()=>{};
    window.modPublishState={currentId:'p',busy:false};
    const restored=ensureModPublishState();
    populateModPublishForm({id:'p',name:'Example',version:'1.2.3',module:'daily',tags:['one','two']});
    document.getElementById('modPubLicense').value='';
    const patch=collectModPublishFormPatch();
    return [restored,patch];
  `,
  );
});

test('voice settings retain role-specific overrides and clamp automatic reply probabilities', () => {
  return compare(
    ['social-v2-tts'],
    `
    v2TtsRoleVoicesState={test:{engine:'edge',voice:'sample'}};
    document.getElementById('v2TtsPrivAutoVoiceProb').value='110';
    document.getElementById('v2TtsGroupAutoVoiceProb').value='-3';
    document.getElementById('v2TtsAutoVoiceMaxChars').value='77';
    return [collectTtsAutoVoiceFromForm(),collectTtsConfigFromForm().roleVoices,
      ['+120%','-100Hz','bad','20'].map(formatTtsRate),['90','-60'].map(formatTtsPitch)];
  `,
    `
    window.api=async()=>({ok:false});
    const load=document.getElementById;
    document.getElementById=id=>{
      const node=load(id);
      if (!('value' in node)) node.value='';
      return node;
    };
    document.querySelector=()=>null;
  `,
  );
});

test('console API shares in-flight reads, separates returned objects and invalidates on write', () => {
  return compare(
    ['core'],
    `
    const calls=[];
    window.fetch=async (path,opts)=>{
      calls.push([path,opts.method,opts.body]);
      return {status:200,ok:true,text:async()=>JSON.stringify({ok:true,items:['a']})};
    };
    const [first,second]=await Promise.all([api('/api/status'),api('api/status')]);
    first.items.push('b');
    if (calls.length!==1 || second.items.length!==1) throw Error('read isolation');
    await api('/api/mode',{method:'POST',body:'{"mode":"reserved"}'});
    await api('/api/status');
    safeStorageSet('temporary','value');
    const cached=safeStorageGet('temporary');
    safeStorageRemove('temporary');
    return [first,second,calls,cached,safeStorageGet('temporary'),esc('a<b'),fmtAgoMs(65000)];
  `,
    `window.location={search:''};`,
  );
});

test('WeChat discovery keeps group and owner labels, pagination and the no-match state', () => {
  return compare(
    ['onboarding-wechat'],
    `
    const list=document.getElementById('wxDualDiscoveredList');
    list.querySelectorAll=()=>[];
    renderWechatDiscoveredChats({discoveredChats:[
      {id:'12345',name:'Group',isGroup:true,whitelisted:true},
      {id:'67890',name:'Friend',isOwner:true,whitelisted:false}
    ],total:15,page:2,pageSize:10},'');
    const active=[list.innerHTML,nodes.wxDualDiscoveredSummary.textContent,
      nodes.wxDualDiscoveredPage.textContent,nodes.wxDualDiscoveredNext.disabled];
    renderWechatDiscoveredChats({discoveredChats:[],total:0,page:1,pageSize:10},'missing');
    return [active,list.innerHTML,nodes.wxDualDiscoveredSummary.textContent];
  `,
  );
});

test('sticker manager preserves kaomoji bounds, file sizes and image reuse', () => {
  return compare(
    ['sticker-manager'],
    `
    const enabled = document.getElementById('kaomojiEnabled');
    const values = [0.123,1.1,-1,'bad'].map(value=>{
      enabled.checked=value!==-1;
      syncKaomojiProbUi(value);
      return [nodes.kaomojiProbSlider.value,nodes.kaomojiSendProb.value,nodes.kaomojiProbHint.textContent];
    });
    window.stickerDataUrlCache=new Map([['id','data:image/png;base64,AA==']]);
    const image={dataset:{}};
    attachStickerImageThumb(image,'id');
    return [values,image.src,[0,1024,2048000].map(formatOfficialPackBytes)];
  `,
  );
});

test('navigation motion retains direction, span, toast style and reduced-motion fallback', () => {
  return compare(
    ['navigation-motion'],
    `
    const order=['overview','live','persona','memory'];
    const calls=[];
    transitionSubTabPanels({animate:false,applyVisibility:()=>calls.push('visible')});
    return [
      resolveTabDirection(order,'memory','live'),
      resolveTabDirection(order,'live','live'),
      resolvePrimaryNavDirection('overview','memory'),
      ['✅ OK','❌ Error','⚠️ Warn','Note'].map(inferConsoleToastKind),
      calls
    ];
  `,
    `
    window.__reducedMotionQuery={matches:true};
    document.documentElement={classList:{contains:()=>false},dataset:{}};
    document.getElementById=()=>null;
  `,
  );
});

test('usage reports preserve cache accounting, bucket values and daily billing totals', () => {
  return compare(
    ['core', 'usage'],
    `
    const bucket={t:1700000000000,cacheReadTokens:30,inputTokens:10,cacheHit:30,cacheMiss:10,
      cacheWrite:5,output:20,tokens:65,turns:2,steps:3,cost:0.0123,estimatedCost:0.0123};
    renderUsageDailyBill({
      symbol:'$',totals:{turns:2,cacheHitRatePct:75,estimatedCost:0.0123},
      days:[{...bucket,day:'2026-01-01'}],bySession:[{...bucket,sessionKey:'group:123'}]
    });
    return [usageRate(bucket),usageBucketValue(bucket,'tokens'),usageBucketValue(bucket,'cost'),
      usageBucketActiveShare(bucket,'tokens'),usageNum(12345),usageMoney(0.0123,'$'),
      nodes.usageDailyBillBox.innerHTML,nodes.usageDailySummaryStrip.textContent];
  `,
    `window.location={search:''};document.getElementById('usageDailyBillBox').childNodes=[];`,
  );
});

test('wallpaper reset retires dynamic state, releases persisted metadata and keeps one poller', () => {
  return compare(
    ['wallpaper-prism'],
    `
    window.__catWallpaperStage.onStaticUploadApplied();
    window.__catWallpaperStage.onResetToDefault();
    return [document.documentElement.dataset,removed,timers];
  `,
    `
    document.documentElement={dataset:{prismPassthrough:'1',wpWebInteractive:'1'}};
    document.getElementById=()=>null;
    window.addEventListener=()=>{};
    const removed=[];
    window.localStorage={removeItem:key=>removed.push(key)};
  `,
  );
});

test('Douyin preview, visibility and concurrent stop acknowledgements match 4.9.10', () => {
  return compare(
    ['douyin'],
    `
    const phases = [{watch:{running:null}},{watch:{running:true}},{runtime:{connected:true,state:{hasVideo:true,paused:false}}},{runtime:{connected:true,windowState:'minimized'}},{}];
    const labels=phases.map(p=>{renderDouyinNavBadge(p);return nodes.navDouyinBadge.textContent});
    dyLastConnected=true; dyLastPaused=false;nodes.dyAutoLiveFrame.checked=true;
    const sync=['hidden','visible'].map(s=>{document.visibilityState=s;return shouldSyncDouyinLive()});
    const actions=[beginDouyinWatchAction(),beginDouyinWatchAction(),dyFrameEpoch];
    const stops=['confirmed','failed','unconfirmed'].map(pauseStatus=>douyinStopText({pauseStatus,stopReason:'test'}));
    renderDouyinAudioResult({filePath:'voice.wav',durationSec:2,bytes:16384});
    return [labels,sync,actions,stops,nodes.dyAudioResultBox.innerHTML,[-1,0,65.5,3600].map(formatDouyinSec)];
  `,
  );
});

test('sidebar restores profile preferences and persists drawer changes without losing plugin visibility', () => {
  return compare(
    ['sidebar-nav-logic', 'sidebar-nav'],
    `
    const prefs=window.__catSidebarPrefs;
    prefs.applyFromRemote({mode:'drawer',activeDrawerModule:'ops',orderByModule:{daily:['memory','live'],unknown:['foo']},expandedByModule:{daily:true},hiddenPlugins:['foo','foo',' bar '],disabledFeatures:['live','slang']});
    const initial=prefs.get();
    window.setSidebarLayoutMode('list',{silent:true});
    window.onConsolePageChangedForSidebar('memory');
    window.setSidebarLayoutMode('drawer',{silent:true});
    return [initial,prefs.get(),prefs.getActiveView(),prefs.getEditGen(),saved];
  `,
    `
    const saved={};
    window.localStorage={getItem:k=>saved[k]??null,setItem:(k,v)=>{saved[k]=v}};
    window.addEventListener=()=>{};
    const MutationObserver=class {observe(){} disconnect(){}};
    const bar={dataset:{},classList:{remove(){},add(){},toggle(){}},querySelector:()=>null,querySelectorAll:()=>[],addEventListener(){}};
    document.documentElement={dataset:{}};
    document.querySelector=()=>bar;
    document.querySelectorAll=()=>[];
    document.getElementById=id=>id==='mainNav'?bar:null;
  `,
  );
});

test('operations dashboard preserves decisions, quota progress and snapshot summaries', () => {
  return compare(
    ['ops-hub'],
    `
    const hub=window.__hakimiOpsHub;
    await hub.refreshLiveOpsBar();
    await hub.refreshLiveOpsBar({includeDecisions:false});
    await hub.loadConfigSnapshots();
    return [calls,nodes.liveDecisionCount.textContent,nodes.liveDecisionList.innerHTML,
      nodes.liveActiveTurnsWrap.innerHTML,nodes.liveQuotaBadge.textContent,nodes.opsSnapshotList.innerHTML,timers];
  `,
    `
    const getNode=document.getElementById;
    document.getElementById=id=>id==='mainNav'?null:getNode(id);
    const calls=[];
    async function api(path){
      calls.push(path);
      if(path.endsWith('/config-snapshots'))return {ok:true,snapshots:[{id:'s1',createdAt:100000,bytes:2048,summary:{model:'test',role:'角色',allowGroupsCount:2}}]};
      if(path.includes('/decisions'))return {ok:true,summary:{blocked:2,degraded:1},entries:[{ts:10000,category:'image',outcome:'blocked',reason:'<limit>',actionHint:{view:'live',label:'查看'}}]};
      return {ok:true,activeTurns:[{key:'qq:group:1',taskType:'image',elapsedSec:15,canAbort:true}],quotas:{image:{limitHourPerSession:5,usedHour:2},voice:{limitHour:3}}};
    }
  `,
  );
});

test('shared memory keeps Qzone cleanup separate and ignores pre-filter responses', () => {
  return compare(
    ['studio-and-shared-ops'],
    `
    const early = refreshSharedMemory({fillForm:true});
    smCurrentFilter='qzone';
    await refreshSharedMemory({fillForm:true});
    delayed({ok:false,error:'stale'});
    await early;
    return [requests,smAdminPath('clear','qzone'),smAdminPath('clear','group_fun'),
      nodes.smEntryList.innerHTML,nodes.smEnabled.checked,nodes.smInjectMax.value,smFormInitialized];
  `,
    `
    document.querySelectorAll=()=>[];
    var smListReqSeq=0,smCurrentFilter='owner',smFormInitialized=false;
    const requests=[];
    let delayed;
    function api(path){
      requests.push(path);
      if(requests.length===1) return new Promise(resolve=>{delayed=resolve});
      return Promise.resolve({ok:true,items:[],config:{enabled:false,promptInjectMax:8}});
    }
  `,
  );
});
test('studio reassembles ordered chunks, reports missing chunks and returns inline previews', () => {
  return compare(
    ['studio-and-shared-ops'],
    `
    const image = await fetchChunkedImageDataUrl('/mock?x=1',{concurrency:2});
    const direct=await fetchChunkedImageDataUrl('/direct');
    let error='';
    try{await fetchChunkedImageDataUrl('/failed',{concurrency:1})}catch(e){error=e.message}
    return [image,direct,calls,error];
  `,
    `
    document.querySelectorAll=()=>[];
    const calls=[];
    async function api(url){
      calls.push(url);
      if(url==='/direct')return {ok:true,dataUrl:'data:image/png;base64,QUJD'};
      if(url==='/failed?chunk=1')return {ok:false,error:'missing'};
      if(url.includes('chunk='))return {ok:true,data:['QU','JD','RA=='][Number(url.at(-1))]};
      return {ok:true,chunked:true,totalChunks:3,mimeType:'image/webp'};
    }
  `,
  );
});

test('custom presets preserve editor defaults, rename state and diagnostic path redaction', () => {
  return compare(
    ['onboarding-presets-and-doctor'],
    `
    const snapshot = ()=>[v2PresetEditorState,nodes.v2PresetEditorLabel.textContent,nodes.v2PresetNameInput.value,nodes.v2PresetEditorConfirmBtn.textContent,nodes.v2PresetEditorBar.hidden];
    openV2PresetEditor();const fresh=snapshot();
    openV2PresetEditor({mode:'rename',id:'p2',initialName:'午后'});const rename=snapshot();
    closeV2PresetEditor();
    return [fresh,rename,nodes.v2PresetEditorBar.hidden,redactDoctorText('/Users/example/AGY and /home/test/data')];
  `,
    `
    document.querySelectorAll=()=>[];
    const getNode=document.getElementById;
    document.getElementById=id=>id==='doctorReportBox'?null:getNode(id);
    var v2PresetEditorState={},v2CustomPresetsCache=[{id:'p1'},{id:'p2'}];
    const requestAnimationFrame=()=>1;
  `,
  );
});

test('glass scrolling, dynamic icons and per-section save routing match 4.9.10', () => {
  return compare(
    ['liquid-glass-enhancers'],
    `
    const edge=window.__lgScrollEdge;
    const offsets=[0,2,3,17.5,37,100,-4].map(y=>[edge.sync(y),edge.getProgress(),edge.isScrolled()]);
    const hig=window.__lgAppleHig;
    const route=(sectionId,id)=>hig.resolveAutoSaveButtonId(hig.autoSaveSections.find(spec=>spec.sectionId===sectionId),{id});
    const paths=window.__lgMonochromeIcons.paths;
    return [offsets,paths['✨'],paths['🔕'],route('section-social-v2','cgEnabled'),route('section-social-v2','v2Mode'),route('section-remote-task','rtEnabled')];
  `,
    `
    document.querySelectorAll=()=>[];
    document.getElementById=()=>null;
    document.documentElement={dataset:{},style:{setProperty(){}},classList:{contains:()=>false}};
    window.addEventListener=()=>{};
    const HTMLSelectElement=class {};
    const MutationObserver=class {observe(){} disconnect(){}};
  `,
  );
});

test('companion mood meters, active schedule and desktop pet overlay use the old rendering rules', () => {
  return compare(
    ['persona-companion-and-pet'],
    `
    renderCompanionState({mood:{valence:-150,arousal:120,isLateNight:true,label:'困了'},config:{injectPrompt:false},
      schedule:{slots:[{label:'休息',rangeText:'19-20',activity:'看书'}],currentSlotIndex:0,realActivityActive:true,realActivity:{activity:'散步'}}});
    const outside=document.documentElement.dataset.petOverlay;
    window.__CAT_MCP_APP__=true;
    syncPetOverlayCompositorGuard();
    return [nodes.compMoodBadge.textContent,nodes.compValenceBar.style.width,nodes.compArousalBar.style.width,
      nodes.compInjectPrompt.checked,nodes.compRealActNote.textContent,nodes.compScheduleList.innerHTML,outside,document.documentElement.dataset.petOverlay];
  `,
    `
    const getNode=document.getElementById;
    document.getElementById=id=>id.startsWith('comp')?getNode(id):null;
    document.querySelectorAll=()=>[];
    document.documentElement={dataset:{}};
  `,
  );
});

test('slang review preserves evidence, source labels, selection and status-specific filters', () => {
  return compare(
    ['slang-security'],
    `
    slangEntriesCache=[{id:'a',content:'ABC',status:'candidate',source:'manual'},{id:'b',content:'XYZ',meaning:'释义',status:'confirmed',sources:['one','two','three','four','five','six'],evidence:[{sender:'AI提交',text:'abc'},{text:'x'.repeat(32)},{sender:'乙',text:'123'}]}];
    slangSelected=new Set(['b','missing','a']);
    nodes.slangLimitCand.value='2';nodes.slangSearchConfirmed.value='  XYZ  ';
    const limit=getSlangLimit();slangActiveTab='confirmed';
    return [slangEntriesCache.map(e=>[slangSourceLabel(e),slangEvidenceHtml(e),slangSourcesHtml(e),slangSearchFields(e)]),
      ['candidate','confirmed','rejected'].map(selectedIdsForStatus),limit,getSlangSearch(),consolePages.access];
  `,
    `document.querySelectorAll=()=>[];`,
  );
});

test('overview latency, preset resolution, DOM update caching and live reply summaries stay compatible', () => {
  return compare(
    ['overview-dashboard'],
    `
    const el={};const cfg={activePreset:'custom:p',customPresets:[{id:'p',name:'中午'}]};
    const calls=[overviewDataChanged(el,{n:1}),overviewDataChanged(el,{n:1}),overviewDataChanged(el,{n:2}),overviewDataChanged({},{n:2})];
    const args=[null,'invalid','{"messages":["","hi"]}',{text:'foo',message:'bar'},{content:'ABC'}];
    return [calls,detectOverviewPresetLabel(cfg),[-1,0,100.6,1000,10001].map(formatObsMs),[12,122,3661].map(formatObsUptime),
      args.map(extractOvToolReplyText),['ok','已标记已读','有话说'].map(isOvDivingReceipt),
      ['qq:group:123','wechat:private:abcd','slang:learner'].map(k=>summarizeOvLiveSessionName(k,{'qq:group:123':'测试群'}))];
  `,
    `document.querySelectorAll=()=>[];`,
  );
});

test('model families, per-chat overrides, fallback routing and effort support remain compatible', () => {
  return compare(
    ['external-reasoning', 'models'],
    `
    const models=[{id:'gemini-demo-high',name:'Gemini Demo High'},{id:'gemini-demo-low'},{id:'claude-example'},{id:'gpt-oss-small'}];
    msFamilies=buildModelFamilies(models,'gemini-demo-low');
    const routes=['low','medium','high','xhigh'].map(level=>resolveModelFamilyRoute('gemini-demo',level));
    msGlobalModelState.model='gemini-demo-low';
    msSessionModelOverrides={'group:42':{model:'claude-example',effort:'high'}};
    const effective=['qq:group:42','wechat:group:42','qq:private:10'].map(k=>getEffectiveModelForKey(k));
    lastKnownStatus={backend:'agy-cli',agy:{backendMode:'openai-compat',backend:'gemini-api',quotaFallbackActive:true,externalApi:{geminiModel:'g'},quotaPercent:9,quotaThresholdPercent:15}};
    return [msFamilies.map(f=>[f.baseId,getFamilySupportedEfforts(f)]),routes,effective,getQuotaFallbackMeta(),isExternalEngineActive()];
  `,
    `document.getElementById=()=>null;`,
  );
});

test('live session display, spoken replies and usage summaries preserve mixed event formats', () => {
  return compare(
    ['live'],
    `
    liveSessionNames.set('group:42','Group 42');
    const replies=[{messages:['abc',{text:'xyz'},'']},'{"text":"hello"}',{reply:'ok'}];
    return [getLiveSessionDisplayName('qq:group:42'),getLiveSessionDisplayName('wechat:group:42'),
      replies.map(a=>extractLiveSpokenEntries('qq_send_message',a)),
      [{prompt_tokens:110,completion_tokens:4,cache_read_tokens:8},{inputTokens:0,outputTokens:1},{totalTokens:300}].map(formatUsageSummary),
      ['qq_send_message','bili_send_dm','unknown'].map(normalizeLiveToolName)];
  `,
    `
    const getNode=document.getElementById;
    document.getElementById=id=>['liveViewModeGroup','liveOutcomeBar','liveExpandThinking'].includes(id)?null:getNode(id);
    document.querySelectorAll=()=>[];
    const usageNum=String;
  `,
  );
});
test('live teardown releases scheduler handles and interval timers exactly once', () => {
  const context = createContext({});
  const run = (source: string) => runInContext(source, context, { timeout: 2000 });
  run(`
    const window=globalThis;
    const document={getElementById:id=>['liveViewModeGroup','liveOutcomeBar','liveExpandThinking'].includes(id)?null:{addEventListener(){}},querySelectorAll:()=>[]};
    const stopped=[];
    const clearTimeout=()=>{};
    const clearInterval=id=>stopped.push(id);
  `);
  run(readFileSync(join('dist', 'public', 'views', 'live.js'), 'utf8'));
  assert.equal(
    run(`
    mcpLivePollTimer={stop(){stopped.push('poll')}};
    teardownLiveStream();teardownLiveStream();
    mcpLivePollTimer=5;
    teardownLiveStream();teardownLiveStream();
    stopped.join(',')
  `),
    'poll,5',
  );
});

test('onboarding canonicalizes whitelist drafts and isolates provider option keys', () => {
  return compare(
    ['external-reasoning', 'onboarding'],
    `
    const values=['0012','invalid','QQ:GROUP:008','wechat:private:19','qq:0','999999999999999999999'];
    const field=document.getElementById('testDraft');
    field.value='0012,12，QQ:GROUP:008 wechat:private:19 invalid';
    const ids=parseCsvIdSet('testDraft');
    writeCsvIdSet('testDraft',ids);
    obBaseInput.value='https://example.invalid/v1///';
    obModelInput.value=' model-a ';
    return [values.map(normalizeWhitelistDraftToken),[...ids],field.value,obTarget(),obReasoningOptions()];
  `,
    `document.querySelectorAll=()=>[];document.createElement=()=>({});`,
  );
});

test('router resolves old page aliases and suppresses stale or duplicate hydration callbacks', () => {
  function exercise(root: string) {
    const source = readFileSync(join(root, 'public', 'views', 'router.js'), 'utf8');
    const begin = source.indexOf('const consolePageAliases');
    const end = source.indexOf('function ensurePageBootLoaded');
    assert.ok(begin >= 0 && end > begin);
    const context = createContext({});
    const result: unknown = runInContext(
      `
      const window=globalThis;
      window.__installedExtensionsMap=new Map([['demo',{}]]);
      window.__extCapsuleAliases={old:'ext:demo'};
      const consolePages={sessions:[],persona:[],market:[],wechat:[],memory:[],overview:[]};
      const pending=[],visits=[];
      const setTimeout=(fn)=>pending.push(fn);
      const clearTimeout=()=>{};
      Date.now=()=>100000;
      ${source.slice(begin, end)}
      const nav=pageLifecycle;
      nav.hydrate('memory',true,false,()=>visits.push('cancelled'));
      nav.hydrate('memory',false,false,()=>visits.push('mounted'));
      nav.hydrate('memory',true,false,()=>visits.push('duplicate'));
      nav.hydrate('memory',true,true,()=>visits.push('forced'));
      pending.forEach(fn=>fn());
      JSON.stringify([visits,['roles','mem','plugins','whitelist','old','ext:demo','ext:missing','__proto__'].map(normalizeConsolePage)]);
    `,
      context,
      { timeout: 2000 },
    );
    return result;
  }
  const baseline = exercise('compat');
  assert.equal(typeof baseline, 'string');
  assert.equal(exercise('dist'), baseline);
});

test('market keeps reserved routes, installed extension aliases and scheduler state', () =>
  compare(
    ['market-operations', 'market-install', 'market'],
    `
    const extensions=[{id:'alpha',capsuleId:'settings'},{id:'beta',capsuleId:'home'},{id:'gamma',capsuleId:'tools'}];
    syncInstalledExtensionsData({extensions,scheduler:{enabled:true,allowedExtensions:['alpha'],maxAllowed:6}});
    const tabs=['current','unknown','all','installed','source'].map(normalizeMarketTabKey);
    const publishable=['test-draft','_tmp','.internal','alpha'].map(id=>isPublishablePluginItem({id}));
    const el={};
    return {tabs,publishable,aliases:__extCapsuleAliases,installed:[...__installedExtensionsMap.keys()],scheduler:getExtSched(),patches:[patchMarketHtml(el,'A'),patchMarketHtml(el,'A'),patchMarketHtml(el,'B')],sources:['gitee','custom','local','github'].map(sourceMode=>marketSourceText({sourceMode}))};
  `,
    `MKT_ICO=undefined;marketState=undefined;const consolePages={settings:{}},consolePageAliases={home:'overview'};`,
  ));

test('memory star map preserves graph physics, layer filtering, scope routing and clarity badges', () =>
  compare(
    ['memory-starmap'],
    `
    const s=memStarmapState;
    s.nodes=['group','member','fact'].map((type,i)=>({id:'n'+i,type,x:220+i*87,y:210+i*44,radius:10,anchorX:220,anchorY:210,homeHubId:i?'n0':'',vx:0,vy:0,importance:i+1,label:'Note '+i}));
    s.nodeById=new Map(s.nodes.map(n=>[n.id,n]));
    s.edges=[{source:'n0',target:'n1',kind:'relation'},{source:'n1',target:'n2',kind:'shared_topic'}];
    for(let i=0;i<12;i++)stepMemStarmapPhysics(0.32);
    const fit=computeMemStarmapFitBox();
    s.layers.peopleOnly=true;
    const visible=s.edges.map(isStarmapEdgeVisible);
    const homes=['global','wechat:group:42','qq:private:4','group:100','other'].map(scope=>resolveNodeHomeGroupId({scope}));
    const badges=['trace','clear','fuzzy','vivid'].map(clarityTier=>formatMemClarityBadgeHtml({clarityTier,retentionScore:0.619,firstEraProtected:true}));
    buildMemStarmapBgStars(720,500);
    return [s.nodes,fit,visible,homes,badges,s.bgStars.slice(0,4)];
  `,
  ));

test('memory profiles keep QQ and WeChat scopes isolated and bot tool permissions consistent', () =>
  compare(
    ['memory-formatters', 'memory'],
    `
    const names={'qq:42':'cat','wechat:42':'dog'};
    memUiState.overview={groupNames:names,groups:['42','wechat:42'],profiles:[
      {groupId:'42',userId:'12345',nickname:'friend',isFriend:true,affinity:12},
      {groupId:'wechat:42',userId:'12345',nickname:'group',platform:'wechat',affinity:31},
      {groupId:'private',userId:'12345',nickname:'dm',affinity:25}
    ]};
    const scopes=collectMemScopes(memUiState.overview);
    const selection=[...scopes.groups].map(g=>{memUiState.groupId=g;return [formatMemScopeOption(g,names),getFilteredMemProfiles().map(profileKey)]});
    const disabled=PERM_UI_ACTIONS.map(([action])=>isPermActionDisabledInSocialV2(action,{tools:{sendSticker:false,reactEmoji:false},longReplyForward:{enabled:false}}));
    return [selection,disabled,renderRecallExplainBoxHtml('demo',{ok:true,selected:[],rejected:[]})];
  `,
    `window.addEventListener=()=>{};`,
  ));

test('memory audit preserves alias notes, archived jokes, and reversible fact replacements', () =>
  compare(
    ['memory-formatters', 'memory-starmap', 'memory-audit-wiki', 'memory'],
    `
    const aliases=parseMemLgAliasesText('101，wx_a，群友，备注\\n202,wx_b,contact\\ninvalid');
    const fact={id:7,content:'likes music',fact_key:'hobby',superseded_by:9,category:'喜好',importance:4,updated_at:100000};
    return [aliases,formatMemLgAliasesText(aliases),renderJokeRowsHtml(['A','B']),renderArchivedJokeRowsHtml(['B']),renderArchivedFactRowHtml(fact),renderFactRowHtml(fact),resolveAffectionStageUi(72)];
  `,
    `window.addEventListener=()=>{};document.querySelectorAll=()=>[];`,
  ));

test('persona cards preserve front matter, versioned sections and injection limits', () =>
  compare(
    ['persona'],
    `
  const text=['---','name: "Mochi"','tags:','  - cat','  - qq','author: test','customKey: retained','---','# Intro','hello','# [v1] Classic','[SILENT]','# （二代） New','按空格分句','reply','very long additional text'].join('\\r\\n');
  const report=inspectRoleV2FilterClient(text,35);
  return [extractYamlNameFromMarkdownClient(text,'fallback'),parseRoleYamlQuickFieldsClient(text),report,roleEditorWarnings(text,report),formatYamlScalarClient('a: b'),roleAvatarInitial('Mochi')];
`,
  ));

test('social add-ons preserve TRPG attributes, macros and deterministic speaker colors', () =>
  compare(
    ['social-v2-addons'],
    `
  const cards=[{}, {attrs:{STR:45,HP:0},macros:{save:'1d100',damage:'2d6+1'}}].map(formatSheetAttrSummary);
  return [cards,['','猫猫','alice','alice','🎲'].map(pickTrpgSpeakerColor)];
`,
  ));

test('proactive schedules preserve Beijing time and friend-specific bounds', () =>
  compare(
    ['liquid-segmented', 'social-v2-proactive-and-groups'],
    `
  const fields={minMin:'45',maxMin:'5',idleMin:'-8',maxUnanswered:'70',probability:'2',remark:' hello '};
  const config=collectFpCardConfig({querySelector(selector){const k=selector.split('"')[1];return {value:fields[k],checked:k==='enabled'};}});
  return [config,[0,47000,16560000].map(formatOpRemain),[0,1000,50000000].map(formatOpBjClock),Object.keys(PAGE_SUBTAB_GROUPS)];
`,
    `document.getElementById=()=>null;document.querySelectorAll=()=>[];`,
  ));

test('social configuration keeps preset comparisons, nested tool patches and wake summaries', () =>
  compare(
    ['social-v2'],
    `
 const preset={id:'quiet',name:'night',socialV2:{wake:{recommendedProbability:0.15,preSleepWaitEnabled:true},proactive:{enabled:true,probability:0.3}},slang:{autoExtract:true}};
 const patch={tools:{sendVoice:false},voice:{tts:{engine:'test'}}};
 v2HubMergeConfigPatch(patch,{tools:{music:true},voice:{tts:{enabled:true}}});
 return [summarizeV2CustomPreset(preset),matchesV2CustomPreset(preset.socialV2,preset),matchesV2CustomPreset({},preset),patch,summarizeToolArgs('qq_set_wake_config',{mode:'diving',triggers:{keywords:['hi','hello']}}),summarizeToolArgs('qq_send_message','bad JSON'),formatWakeStatus({ok:true,wakeConfig:{mode:'active'}})];
`,
    `function sendVoiceFromConsole(){};document.querySelectorAll=()=>[];document.getElementById('slangQuickSwitches').children=[];`,
  ));

test('shared updater preserves wake, sticker and concurrency slider boundaries', () => {
  function sample(root: string): unknown {
    const src = readFileSync(join(root, 'public', 'views', 'updater-shared.js'), 'utf8');
    const start = src.indexOf('function collectWakeSlidersPayload(');
    const end = src.indexOf('let __v2WakeSlidersAutoSaveTimer', start);
    assert.ok(start >= 0 && end > start);
    return runInContext(
      src.slice(start, end) +
        `
 const sliders={v2ProbSlider:'15',v2HourLimitSlider:'91',v2StickerProbSlider:'120',v2ConcurrencySlider:'50'};
 const document={getElementById:id=>({value:sliders[id]})};
 const syncSmartChimeSliderLabels=()=>{};
 const high=collectWakeSlidersPayload('all');
 Object.assign(sliders,{v2HourLimitSlider:'2',v2StickerProbSlider:'0',v2ConcurrencySlider:'-1'});
 JSON.stringify([high,collectWakeSlidersPayload(false)]);
 `,
      createContext({}),
      { timeout: 2000 },
    );
  }
  assert.equal(sample('dist'), sample('compat'));
});

test('Bilibili share targets preserve aliases, platform scoping and QQ whitelist labels', () => {
  function exercise(root: string) {
    const source = readFileSync(join(root, 'public', 'views', 'bilibili.js'), 'utf8');
    const start = source.indexOf('function splitBiliRoamTargetInput('),
      end = source.indexOf('function renderBiliTargetPicker(', start);
    assert.ok(start >= 0 && end > start);
    const result: unknown = runInContext(
      source.slice(start, end) +
        `JSON.stringify(splitBiliRoamTargetInput('群：123；好友：456, wechat：g：123；B站私信，dm:555,微信好友:987; ；bad').map(normalizeBiliRoamTokenClient).map(token=>[token,labelForBiliShareTarget(token)]));`,
      createContext({
        biliShareCandidatesCache: [
          { key: 'qq:group:123', label: 'QQ群' },
          { key: 'wechat:group:123', label: '微信群' },
        ],
      }),
      { timeout: 2000 },
    );
    return result;
  }
  assert.equal(exercise('dist'), exercise('compat'));
});

test('sessions preserve legacy IDs, overlap across platforms, token thresholds and page clamping', () => {
  function exercise(root: string) {
    const source = readFileSync(join(root, 'public', 'views', 'sessions.js'), 'utf8');
    function section(from: string, to: string) {
      const start = source.indexOf(from),
        end = source.indexOf(to, start);
      assert.ok(start >= 0 && end > start);
      return source.slice(start, end);
    }
    const result: unknown = runInContext(
      [
        section('function fmtCtxTokens(', 'let sessionListCache'),
        section('function parseWhitelistDraftToken(', 'function readDraftIdSetSafe('),
        section('function parseUnifiedSessionKey(', 'function hasPeerPlatformEntity('),
        section('function sessionPageWindow(', 'function renderUnifiedSessionsTableCore('),
        `JSON.stringify([
['group:123','qq:group:123','wechat:group:123','private:42','bili-dm:888','123',''].map(parseUnifiedSessionKey),
['qq:private:42','wechat:123','42','invalid',''].map(t=>parseWhitelistDraftToken(t,'group')),
[0,749,750,1000,1001].map(n=>getSessionContextMeter({context:{lastPromptTokens:n}},{maxContextTokens:1000})),
[0,1,50,51,199].map(n=>sessionPageWindow({filter:'a',index:2},'a',n)),sessionPageWindow({filter:'b',index:3},'a',500)])`,
      ].join('\n'),
      createContext({}),
      { timeout: 2000 },
    );
    return result;
  }
  assert.equal(exercise('dist'), exercise('compat'));
});

test('liquid glass translates old refract levels and clamps out-of-range persisted preferences', () => {
  function exercise(root: string) {
    const source = readFileSync(join(root, 'public', 'views', 'liquid-glass.js'), 'utf8');
    const start = source.indexOf('function clampOptFloat('),
      end = source.indexOf('function getOpticsSnapshot(', start);
    assert.ok(start >= 0 && end > start);
    const result: unknown = runInContext(
      source.slice(start, end) +
        `JSON.stringify([{refract:1.32},{refract:1.33},{refract:1.58},{refract:'invalid',cardOpacity:3,svgScale:90,rim:-1,disp:0.567},{cardOpacity:500,vibrancy:0,frost:6.789}].map(p=>{ assignNormalizedOptics(p);return {...opts};}));`,
      createContext({ opts: { refract: 1.2 } }),
      { timeout: 2000 },
    );
    return result;
  }
  assert.equal(exercise('dist'), exercise('compat'));
});

test('pet renderer preserves pose motion, timed gestures and silhouette hit regions', () => {
  function exercise(root: string) {
    const context = createContext({});
    const scripts = ['util', 'rig', 'fx', 'behavior', 'styles'].map((name) =>
      readFileSync(join(root, 'sidecars', 'pet', 'renderer', name + '.js'), 'utf8'),
    );
    const result: unknown = runInContext(
      [
        `const HAGEMI={}; let clock=0; const performance={now:()=>clock}; Math.random=()=>0.25;`,
        ...scripts,
        `
const log=[], fx={setStash:value=>log.push(value),setClones:n=>log.push(n),burst:(...a)=>log.push(a)};
const animator=HAGEMI.createAnimator(fx);
animator.setState('running');
animator.setMood({subagents:2,quota:'low',stashLevel:0.25});
animator.play('hop');
const frames = [0,100,320,655,800,1100,1400].map(ms=>{
clock=ms;
if(ms===655) animator.override('sleeping',400);
return animator.update(1/30,clock/1000,{vx:70,vy:-50});
});
const contours=[0,40,85].map(value=>HAGEMI.silhouette({w:3,h:2,step:10,grid:Uint8Array.from([0,value,0,value,value,0])},25,{pad:0}));
JSON.stringify({frames,log,contours,css:HAGEMI.css.length})`,
      ].join('\n'),
      context,
      { timeout: 2000 },
    );
    return result;
  }
  assert.equal(exercise('dist'), exercise('compat'));
});

import { pathToFileURL } from 'node:url';
import * as weaver from '../sidecars/pet/lib/interop-weaver.mjs';
import * as updates from '../sidecars/pet/lib/updater.mjs';

test('pet releases and fallback tags retain normalization, old semver ordering and offline results', async () => {
  const old: typeof updates = await import(
    pathToFileURL(join('compat', 'sidecars', 'pet', 'lib', 'updater.mjs')).href
  );
  for (const a of ['v0.2.5', 'v2.03.04-alpha', '1.10.0', '1.2', 'invalid', ''])
    for (const b of ['0.2.10', '1', '1.02.0'])
      assert.equal(updates.compareHagemiSemver(a, b), old.compareHagemiSemver(a, b));
  for (const fallback of [true, false]) {
    const fixture: typeof fetch = async (url) => {
      const path = String(url);
      if (path.endsWith('/releases/latest'))
        return fallback
          ? new Response(null, { status: 404 })
          : Response.json({ tag_name: 'v0.7.1', published_at: '2026-01-03' });
      if (path.includes('/tags?'))
        return Response.json([{ name: 'v0.6.0', commit: { sha: 'a'.repeat(40) } }]);
      if (path.includes('/commits/')) return Response.json({ sha: 'b'.repeat(40) });
      throw Error('Unexpected request ' + path);
    };
    const cfg = { fetchFn: fixture, baselineVersion: '0.2.5' };
    const result = await new updates.Updater(cfg).latestRelease();
    assert.equal(result?.version, fallback ? '0.6.0' : '0.7.1');
    assert.deepEqual(result, await new old.Updater(cfg).latestRelease());
  }
});
test('pet update transformations preserve local integration hooks and protected files', async () => {
  const old: typeof weaver = await import(
    pathToFileURL(join('compat', 'sidecars', 'pet', 'lib', 'interop-weaver.mjs')).href
  );
  const source = new Map(
    [
      'lib/chat.mjs',
      'lib/settings.mjs',
      'lib/lines.mjs',
      'lib/monitor.mjs',
      'renderer/pet.js',
      'renderer/styles.js',
      'main.mjs',
    ].map((name) => {
      const p = 'sidecars/pet/' + name;
      return [p, readFileSync(join('compat', p), 'utf8')] as const;
    }),
  );
  const cfg = { localStylesSrc: source.get('sidecars/pet/renderer/styles.js')! };
  assert.deepEqual(weaver.PROTECTED_LOCAL_FILES, old.PROTECTED_LOCAL_FILES);
  assert.deepEqual(weaver.weaveHakimiInterop(source, cfg), old.weaveHakimiInterop(source, cfg));
});

import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as im from '../core/douyin-im-dom.js';
test('Douyin conversation controls and script generation preserve selector precedence', async () => {
  const old: typeof im = await import(pathToFileURL(join('compat', 'src', 'douyin-im-dom.js')).href);
  assert.deepEqual(im.DOUYIN_IM_SELECTORS, old.DOUYIN_IM_SELECTORS);
  assert.equal(im.IM_FIBER_HELPERS_JS, old.IM_FIBER_HELPERS_JS);
  assert.equal(im.buildDouyinImDomHelpersJs(), old.buildDouyinImDomHelpersJs());
});
test('Douyin legacy watch history and outbound pause persist across Beijing midnight', async (t) => {
  const now = Date.UTC(2026, 5, 5, 15, 59, 59);
  const setup = {
    allowedStartHour: 22,
    allowedEndHour: 2,
    allowedFriends: '张三, 张三，李四',
    dailyReplyLimit: 500,
  };
  const entry = {
    id: 'old',
    dateStr: '2026-06-05',
    ts: now,
    title: '猫',
    url: '',
    author: '',
    topic: '宠物',
    signal: 'like',
    comment: '',
    danmaku: ['喵'],
  };
  const saved = {
    history: [entry],
    ledger: {
      dateStr: entry.dateStr,
      replies: 3,
      comments: 1,
      commentedVideoIds: ['12345'],
      pausedReason: '手动暂停',
      records: [{ ts: now, action: 'note' }],
    },
  };
  async function exercise(root: string) {
    const watch: typeof import('../core/douyin-watch.js') = await import(
      pathToFileURL(join(root, 'src', 'douyin-watch.js')).href
    );
    const dir = mkdtempSync(join(tmpdir(), 'dy-compat-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const file = join(dir, 'douyin-state.json');
    writeFileSync(file, JSON.stringify(saved), 'utf8');
    const opts = { stateDir: dir, getConfig: () => setup };
    const m = watch.createDouyinWatchManager(opts);
    const before = m.getWatchSnapshot(now),
      after = m.getWatchSnapshot(now + 1000);
    assert.equal(before.ledger.replies, 3);
    assert.equal(after.ledger.replies, 0);
    assert.equal(after.ledger.commentedCount, 1);
    assert.equal(after.ledger.pausedReason, '手动暂停');
    return {
      before,
      after,
      report: m.generateDailyReport(entry.dateStr, now, { persist: false }),
      cfg: watch.normalizeDouyinConfig(setup),
      saved: readFileSync(file, 'utf8'),
      reopened: watch.createDouyinWatchManager(opts).getWatchSnapshot(now + 1000),
    };
  }
  assert.deepEqual(await exercise('.runtime'), await exercise('compat'));
});

import * as fmt from '../core/v5/social-video-format.js';
import ping from '../extensions/_example-ping.example.mjs';
test('video commands retain quote fallback, social link preference and container sniffing', async () => {
  const old: typeof fmt = await import(
    pathToFileURL(join('compat', 'src', 'social-video-extractor.js')).href
  );
  assert.equal(fmt.DEFAULT_MAX_EXTRACT_VIDEO_BYTES, old.DEFAULT_MAX_EXTRACT_VIDEO_BYTES);
  for (const input of [
    '/提取视频',
    '!转视频 https://example.org/sample.mov。',
    '。解析视频 https://exam.ple/a https://b23.tv/abc)',
    '#搬视频 https://x.com/clip/55',
    'just text',
  ]) {
    const quote = '转发 https://v.douyin.com/demo，';
    assert.deepEqual(
      fmt.parseDirectVideoExtractCommand(input, quote),
      old.parseDirectVideoExtractCommand(input, quote),
    );
  }
  const ts = Buffer.alloc(189);
  ts[0] = ts[188] = 0x47;
  for (const bytes of [
    ts,
    ts.subarray(0, 188),
    Buffer.from('<html>nothing here</html>'),
    Buffer.from('0000ftypqt  00000000'),
    Buffer.from('0000ftypisom00000000'),
    Buffer.from('0000moov00000000'),
    Buffer.from('1a45dfa3' + '00'.repeat(16), 'hex'),
    Buffer.from('464c5601' + '00'.repeat(16), 'hex'),
  ])
    assert.deepEqual(fmt.sniffVideoContainer(bytes), old.sniffVideoContainer(bytes));
  for (const value of [
    null,
    {},
    new Error('安全拦截'),
    { code: 'SSRF_BLOCKED' },
    { message: 'not found' },
  ])
    assert.equal(fmt.isSsrfBlockedError(value), old.isSsrfBlockedError(value));
});
test('ping example honors disabled session labels and preview prefix', async () => {
  const old: { default: typeof ping } = await import(
    pathToFileURL(join('compat', 'extensions', '_example-ping.example.mjs')).href
  );
  for (const config of [{}, { showSession: false }, { prefix: '收到', showSession: true }]) {
    const input = { config, sessionKey: 'group:42' };
    assert.deepEqual(await ping.commands['/ping'](input), await old.default.commands['/ping'](input));
    assert.deepEqual(await ping.actions.preview.run(input), await old.default.actions.preview.run(input));
  }
});
test('client guard preserves normal-session approval decisions for both policies', async () => {
  type Hook = typeof import('../hooks/client-guard.mjs');
  async function exercise(root: string) {
    const guard: Hook = await import(pathToFileURL(join(root, 'hooks', 'client-guard.mjs')).href);
    return ['conservative', 'permissive'].flatMap((normalSessionPolicy) =>
      ['view_file', 'list_dir', 'unknown_action'].map((name) =>
        guard.evaluateClientHook({ toolCall: { name } }, [], { normalSessionPolicy }),
      ),
    );
  }
  assert.deepEqual(await exercise('.runtime'), await exercise('compat'));
});

test('MCP embedded adapter, proxy envelopes and drift decisions match 4.9.10', async () => {
  const data = mkdtempSync(join(tmpdir(), 'mcp-adapter-'));
  const oldDir = process.env.QQ_CAT_DATA_DIR;
  try {
    process.env.QQ_CAT_DATA_DIR = data;
    writeFileSync(join(data, 'config.json'), JSON.stringify({ consolePort: 3279 }));
    async function snapshot(root: string) {
      const entry = pathToFileURL(join(root, 'src', 'mcp-console-app.js'));
      entry.search = '?parity';
      const m: typeof import('../core/mcp-console-app.js') = await import(entry.href);
      const html = m.buildMcpConsoleHtml();
      assert.equal(html, await m.buildLatestMcpConsoleHtml());
      const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]!);
      const adapter = scripts.find((code) => code.includes('window.__CAT_MCP_APP__'));
      assert.ok(adapter);
      assert.ok(adapter.includes('3279'));
      const version = m.readConsoleDiskFingerprint().version;
      assert.ok(version);
      const normalized = adapter
        .replaceAll(JSON.stringify(m.getConsoleUiHash()), '"hash"')
        .replaceAll(JSON.stringify(version), '"version"');
      let busy = 1;
      const transitions: string[] = [];
      const watch = m.createConsoleDriftWatchdog({
        bootFingerprint: { version: 'A', selfSha: 'a' },
        readFingerprint: () => ({ version: 'B', selfSha: 'b' }),
        getActiveCount: () => busy,
        nowFn: () => 60000,
        getLastActivityAt: () => 0,
        isUpdateInProgress: () => false,
        onRecycle: ({ current }) => {
          transitions.push(String(current.version));
        },
      });
      for (busy of [1, 1, 0, 0]) transitions.push((await watch.check()).action);
      return {
        normalized,
        transitions,
        responses: [1, 22700, 50000].map((size) =>
          m.guardMcpProxyToolPayload(
            { ok: true, status: 200, json: { text: '你'.repeat(size) } },
            120000,
          ),
        ),
      };
    }
    const old = await snapshot('compat');
    const current = await snapshot('.runtime');
    assert.deepEqual(current, old);
  } finally {
    if (oldDir === undefined) delete process.env.QQ_CAT_DATA_DIR;
    else process.env.QQ_CAT_DATA_DIR = oldDir;
    rmSync(data, { recursive: true, force: true });
  }
});

test('Dedicated Douyin browser keeps page scripts, offline pause and preview semantics', async () => {
  const stateDir = mkdtempSync(join(tmpdir(), 'douyin-player-'));
  try {
    async function snapshot(root: string) {
      const h: typeof import('../core/douyin/cdp-helpers-and-capture.js') = await import(
        pathToFileURL(join(root, 'src', 'douyin', 'cdp-helpers-and-capture.js')).href
      );
      const c: typeof import('../core/douyin-cdp.js') = await import(
        pathToFileURL(join(root, 'src', 'douyin-cdp.js')).href
      );
      const requests: string[] = [];
      const controller = c.createDouyinCdpController({
        stateDir,
        fetchImpl: async (url) => {
          requests.push(String(url));
          return new Response(null, { status: 503 });
        },
      });
      const player = await Promise.all([
        assert.rejects(controller.search('')),
        controller.pause({ onlyIfConnected: true }),
        controller.capturePreviewFrame({ onlyIfConnected: true, lite: true }),
        controller.capturePreviewFrame({ onlyIfConnected: true }),
      ]);
      assert.deepEqual(requests, []);
      const scripts = [
        h.PAGE_STATE_EXPR,
        h.PICK_ACTIVE_VIDEO_JS,
        h.buildSingleFrameCaptureExpr(455),
        h.buildStoryboardCaptureExpr(4, 5),
        h.buildLiteFrameCaptureExpr(260),
        h.buildAudioCaptureExpr(3),
      ];
      const targets = [
        { id: 'popup', url: h.DOUYIN_CHAT_POPUP_URL, type: 'page' },
        { id: 'video', url: 'https://www.douyin.com/video/3981', type: 'page' },
      ];
      const selection = ['media', 'chat'].map((role) => c.selectDouyinCdpTarget(targets, { role }));
      const mentions = c.parseMentionSegments('早上好 @{甲} 和 @{乙}！', ['甲', '丙', '丁', '戊']);
      return { player, scripts, selection, mentions };
    }
    assert.deepEqual(await snapshot('.runtime'), await snapshot('compat'));
  } finally {
    rmSync(stateDir, { recursive: true, force: true });
  }
});

test('Video duration probes retain configured binary, PATH retry and subsecond rounding', async () => {
  const source = readFileSync(join('compat', 'src', 'social-video-extractor.js'), 'utf8');
  const fn = source.slice(
    source.indexOf('function probeVideoDurationSecViaFfprobe('),
    source.indexOf('function remuxToFastStartMp4('),
  );
  type Run = NonNullable<Parameters<typeof fmt.probeVideoDurationSecViaFfprobe>[2]>;
  const sample = 'C:\\dummy path\\video.webm';
  async function snapshot(old: boolean, binary: string, values: (Error | string)[]) {
    const calls: unknown[] = [];
    const runner: Run = (exe, args, options, done) => {
      const reply = values[calls.length];
      calls.push({ exe, args, options });
      done(reply instanceof Error ? reply : null, typeof reply === 'string' ? reply : '');
    };
    const seconds = old
      ? await runInContext(
          fn + '\nprobeVideoDurationSecViaFfprobe(file, binary);',
          createContext({ file: sample, binary, execFile: runner }),
          { timeout: 1000 },
        )
      : await fmt.probeVideoDurationSecViaFfprobe(sample, binary, runner);
    return JSON.stringify({ calls, seconds });
  }
  for (const binary of ['', 'ffmpeg', '/opt/media/ffmpeg', 'C:\\Media Tools\\FFMPEG.EXE'])
    for (const values of [
      ['10.51'],
      ['0.2', '1.2'],
      ['N/A', '2.49'],
      [new Error('missing'), '   8.7\n'],
      ['0', 'Infinity'],
      ['-1', 'bad'],
    ]) {
      assert.equal(await snapshot(false, binary, values), await snapshot(true, binary, values));
    }
});

test('Douyin audio cache keeps the newest recordings without pruning unrelated files', async () => {
  const h: typeof import('../core/douyin/cdp-helpers-and-capture.js') = await import(
    pathToFileURL(join('.runtime', 'src', 'douyin', 'cdp-helpers-and-capture.js')).href
  );
  const { readdirSync, utimesSync } = await import('node:fs');
  const dir = mkdtempSync(join(tmpdir(), 'audio-save-'));
  try {
    const state = { title: 'sample' };
    assert.equal(h.saveCapturedAudio(dir, Buffer.alloc(256).toString('base64'), 4, state).ok, false);
    assert.deepEqual(readdirSync(dir), []);
    writeFileSync(join(dir, 'user-file.webm'), 'keep');
    for (let n = 0; n < 20; n++) {
      const name = join(dir, 'aud_' + String(n).padStart(16, '0') + '.webm');
      writeFileSync(name, String(n));
      utimesSync(name, 100 + n, 100 + n);
    }
    const input = Buffer.alloc(501, 13);
    const result = h.saveCapturedAudio(dir, input.toString('base64'), 4, state);
    assert.ok(result.ok);
    assert.equal(result.state, state);
    assert.equal(result.durationSec, 4);
    assert.equal(result.mimeType, 'audio/webm');
    assert.equal(result.bytes, input.length);
    assert.deepEqual(readFileSync(result.filePath), input);
    assert.equal(readFileSync(join(dir, 'user-file.webm'), 'utf8'), 'keep');
    const files = readdirSync(dir);
    assert.equal(files.length, 21);
    assert.ok(!files.includes('aud_0000000000000000.webm'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
