import test from 'node:test';
import assert from 'node:assert/strict';
import {evaluateTurnMicroTactic} from '../.runtime-ts/src/turn-micro-tactics.js';

const examples={
  help:['启动时崩溃','游戏启动时崩溃','进程启动后直接崩溃','怎么用','怎么配','这个插件咋用啊？','怎么打这个副本'],
  sad_advice:['我好难过，怎么打起精神','最近心累，咋打起精神来','游戏启动时崩溃，我好难受怎么办'],
  sad_stage1:['我快崩溃了','我怎么配得上你，好难过'],
  chat:['你今天怎么样啊','你好呀'],
};
for(const [mode,samples] of Object.entries(examples)){
  test('#367 startup, short questions and distress remain distinct: '+mode,()=>{
    for(const latestText of samples)assert.equal(evaluateTurnMicroTactic({latestText}).mode,mode,latestText);
  });
}
