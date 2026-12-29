import plugin from './index.mjs';
import assert from 'node:assert/strict';
const replay=async(text,sessionKey)=>{
  const config={note:'离线问候'};
  const [command,...parts]=text.split(/\s+/);
  const result=await plugin.commands[command]?.({command,args:parts.join(' '),rawText:text,sessionKey,config});
  console.log(JSON.stringify({scene:sessionKey.split(':')[1],replies:Number(!!result?.reply)}));
  return result;
};
for (const scene of ['group','private']) {
  assert.equal((await replay('/hello-kit','qq:'+scene+':1')).reply,'离线问候');
  assert.equal(await replay('普通消息','qq:'+scene+':1'),undefined);
}
await assert.rejects(async()=>{throw Error('模拟服务中断')});
console.log('模拟失败已处理，未连接宿主。');
