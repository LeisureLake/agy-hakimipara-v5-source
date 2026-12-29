import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import vm from 'node:vm';

function source(name,start='',end=''){
  const text=readFileSync(new URL('../src/public/views/'+name+'.ts',import.meta.url),'utf8');
  const i=text.indexOf(start), j=end?text.indexOf(end,i):text.length;
  assert.ok(i>=0 && j>i,name);
  return stripTypeScriptTypes(text.slice(i,j));
}

function setup(){
  const listeners=new Map();
  const window={
    addEventListener(name,fn){const group=listeners.get(name)??new Set();group.add(fn);listeners.set(name,group)},
    removeEventListener(name,fn){listeners.get(name)?.delete(fn)},
  };
  const context=vm.createContext({window,performance,setTimeout,clearTimeout});
  vm.runInContext(source('v5-route-layout'),context);
  const fire=(type,options={})=>{
    const ev={type,pointerType:'touch',pointerId:1,clientX:40,clientY:40,detail:1,button:0,
      preventDefault(){this.blocked=true},stopImmediatePropagation(){this.stopped=true},...options};
    for(const fn of listeners.get(type)??[])fn(ev);
    return ev;
  };
  return {window,context,fire};
}
test('a canceled gesture, scroll, multi-touch and out-and-back movement suppress the matching touch click',()=>{
  for(const [name,extra] of [['pointercancel',{}],['scroll',{}],['blur',{}],['pointermove',{clientY:80}],
    ['pointermove',{clientX:54}],['pointerdown',{pointerId:2,isPrimary:false}]]){
    const {fire}=setup();
    fire('pointerdown');
    fire(name,extra);
    fire('pointerup');
    const click=fire('click');
    assert.ok(click.blocked&&click.stopped,name);
    assert.ok(fire('click',{pointerType:''}).blocked,'WebView MouseEvent');
    assert.ok(!fire('click',{pointerType:'mouse'}).blocked);
    assert.ok(!fire('click',{pointerType:'',detail:0}).blocked);
    fire('pointerdown');fire('pointerup',{clientY:43});
    assert.ok(!fire('click').blocked,'fresh tap');
  }
});

test('touch test-send confirms before using a fixed payload, with no network calls',async()=>{
  const {context,fire}=setup();
  const calls=[],confirmations=[];
  let action,answer=false;
  const nodes={tsSend:{addEventListener(_,fn){action=fn}},tsMsg2:{},tsKind:{value:'group'},tsId:{value:'100'},tsMsg:{value:'synthetic'}};
  Object.assign(context,{document:{getElementById:id=>nodes[id]},uiConfirm:async text=>{
    confirmations.push(text);
    nodes.tsId.value='200';
    return answer;
  },api:async(_,dataType,payload)=>{calls.push(payload);return {ok:true}}});
  vm.runInContext(source('v5-session-editors',"document.getElementById('tsSend')","(document.getElementById('restartBtn')"),context);
  fire('pointerdown');fire('pointerup');await action(fire('click'));
  assert.equal(calls.length,0);
  answer=true;nodes.tsId.value='100';
  fire('pointerdown');fire('pointerup');await action(fire('click'));
  assert.equal(calls[0].id,'100');
  await action(fire('click',{pointerType:'mouse'}));
  assert.equal(confirmations.length,2);
  assert.equal(calls.length,2);
});

test('vertical scrolling and cancellation never select a tab, horizontal drags still work',()=>{
  const {context,fire}=setup();
  let down,picks=0;
  const track={classList:{add(){},remove(){}},setPointerCapture(){},
    addEventListener(name,fn){if(name==='pointerdown')down=fn}};
  const nearest={classList:{contains:()=>false}};
  context.startSegmentGesture=()=>({follow(){},nearest});
  vm.runInContext(source('liquid-segmented','function bindSegmentDrag(','function startSegmentGesture('),context);
  context.bindSegmentDrag({track,st:{ready:true},items:()=>[nearest],isBypassed:()=>true,
    pending:{},isNoMag:()=>true},{},{sync(){},wake(){}},{onPick(){picks++}});
  for(const outcome of ['pointercancel','vertical','horizontal']){
    down(fire('pointerdown'));
    fire('pointermove',{clientX:72});
    if(outcome==='vertical')fire('pointermove',{clientY:110});
    fire('pointerup',{pointerId:2});
    assert.equal(picks,0);
    fire(outcome==='pointercancel'?'pointercancel':'pointerup',{clientX:72});
    assert.equal(picks,outcome==='horizontal'?1:0);
  }
});
