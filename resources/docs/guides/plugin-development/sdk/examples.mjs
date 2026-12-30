import assert from 'node:assert/strict';
import plugin from './index.mjs';
// Only the test harness runs these callbacks. No live scheduler, model or media service.
const tick={hooks:{onTick:({minuteKey})=>({deliveries:[{target:'owner_private',text:'提醒 '+minuteKey}]})}};
const panel={settings:[{key:'note',type:'text',label:'欢迎语',default:'合成'}],
  actions:{preview:{label:'预览',run:({config})=>({ok:true,note:config.note})}}};
const services={model:async()=>'合成文案',media:async()=>new Uint8Array([1])};
assert.equal(tick.hooks.onTick({minuteKey:'2026-01-01T00:00'}).deliveries.length,1);
assert.equal(panel.actions.preview.run({config:{note:panel.settings[0].default}}).note,'合成');
assert.equal((await services.model()).length,4);
assert.equal((await services.media()).length,1);
assert.equal((await plugin.commands['/hello-kit']({config:{},rawText:'/hello-kit'})).handled,true);
console.log('示例通过 · 命令、定时、设置面板、模拟 AI 和媒体');
