import assert from 'node:assert/strict';
import fs from 'node:fs';
import { runInNewContext } from 'node:vm';
import { inflateRawSync } from 'node:zlib';
import { pathToFileURL } from 'node:url';

const read = (file: string) => fs.readFileSync(file, 'utf8');
const root = '.runtime-ts/public/';
const { buildMcpConsoleHtml } = await import(pathToFileURL('.runtime-ts/src/mcp-console-app.js').href);
const html: string = buildMcpConsoleHtml();
const page = read(root + 'console.html').replace(
  /<!-- @include (partials\/[\w-]+\.html) -->/g,
  (_, file: string) => read(root + file),
);
const ids = (s: string) => Array.from(s.matchAll(/\sid="([^"]+)"/g), (m) => m[1]);
for (const id of ['section-douyin-social', 'section-semantic-aux', 'section-shared-memory']) {
  const tag = html.split('id="' + id + '"')[1]!.split('>')[0]!;
  const bytes = inflateRawSync(Buffer.from(tag.match(/data-mcp-html="([^"]+)"/)![1]!, 'base64'));
  assert.equal(bytes.length, Number(tag.match(/data-mcp-size="(\d+)"/)![1]));
  const source = page.split('id="' + id + '"')[1]!.split('</section>')[0]!;
  assert.ok(ids(source).length > 0);
  assert.deepEqual(ids(bytes.toString()), ids(source));
  console.log(id, ids(source).length, 'controls restored');
}

// The web console loads deferred scripts. The MCP console embeds those same scripts in one scope.
const memoryViews = ['memory-formatters', 'memory-avatars', 'memory', 'v5-memory-groups', 'memory-audit-wiki'];
const orderedViews = [...page.matchAll(/<script src="\/views\/([\w-]+)\.js" defer><\/script>/g)]
  .map(match => match[1]!).filter(name => memoryViews.includes(name));
assert.deepEqual(orderedViews, memoryViews);
for (const name of ['memoryGroupChoices', 'fetchMemGroupDetail', 'saveSelectedGroupSummary']) {
  assert.equal(html.split('function ' + name + '(').length, 2, name + ' must be embedded exactly once');
}
console.log('Memory group scripts loaded in order and embedded once');

const views = ['sidebar-nav-logic', 'v5-sidebar-reorder', 'sidebar-nav'];
let last = -1;
for (const name of views) {
  const pos = page.indexOf('/views/' + name + '.js');
  assert.ok(pos > last, name);
  last = pos;
}
const scripts = views.slice(0, 2).map((name) => read(root + 'views/' + name + '.js'));
runInNewContext(
  [
    ...scripts,
    `
const events = {};
const navEl = {addEventListener(name, listener){events[name]=listener},querySelectorAll(){return []}};
const sidebarEl = {classList:{remove(){}}};
window.addEventListener = navEl.addEventListener;
const group = {dataset:{navModule:'daily'}};
const calls = [];
const buttons = ['A','B','C'].map((id,i)=>({
  id,hidden:i===1,focus(){calls.push(id)},
  closest(sel){return sel==='.nav-drag-handle'?null:sel.startsWith('#')?this:group}
}));
const state = {orderByModule:{},drag:null};
bindSidebarReordering({LONG_PRESS_MS:320,MOVE_CANCEL_PX:8,logic:SidebarNavLogic,state,navEl,sidebarEl},
  {getCapsuleId:el=>el.id,isBaseHiddenCapsule:()=>false,getGroupCapsules:()=>buttons,getGroupListEl:()=>({})},
  {persistState(){calls.push('save')}},{renderSidebar(){calls.push('render')}});
const target = buttons[0];
events.keydown({altKey:true,key:'ArrowDown',target,preventDefault(){}});
assert.equal(state.orderByModule.daily.join(''),'BCA');
assert.equal(calls.join(','),'save,render,A');
events.pointerdown({target,pointerId:1,pointerType:'touch',clientX:1,clientY:1});
assert.equal(state.drag.timer,42);
events.pointercancel({pointerId:1});
assert.equal(state.drag,null);
assert.equal(calls.join(','),'save,render,A,clear');
function setTimeout(fn,ms){assert.equal(ms,320);return 42}
function clearTimeout(id){assert.equal(id,42);calls.push('clear')}
`,
  ].join('\n'),
  { assert, window: {}, document: { documentElement: { removeAttribute() {} } } },
);
console.log('Sidebar load order, keyboard reordering and long-press cancellation passed');
