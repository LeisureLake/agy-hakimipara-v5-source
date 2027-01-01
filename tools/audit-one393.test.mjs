import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { OneBotClient } from '../.runtime-ts/src/onebot-client.js';
import { probeGroupSendRecovery, createConfirmedGroupMessageRegistry } from '../.runtime-ts/src/onebot/group-send-recovery.js';

test('#393 late history never consumes a receipt after the shared deadline', async t => {
  t.mock.timers.enable({apis:['Date'], now:1800000000000});
  const registry = createConfirmedGroupMessageRegistry();
  const deadlineMs = Date.now() + 100;
  let probes = 0;
  const hit = await probeGroupSendRecovery({
    deadlineMs, registry, groupId:456, sentMessage:'late',
    getSelfId(deadline) { assert.equal(deadline, deadlineMs); return '23'; },
    config: {delaysMs:[50,50]}, sleepImpl:async ms => t.mock.timers.tick(ms),
    async fetchHistory({timeoutMs}) {
      probes++;
      assert.equal(timeoutMs,50);
      t.mock.timers.tick(51);
      return [{group_id:456,user_id:23,message_id:98,time:Date.now(),message:'late'}];
    },
  });
  assert.equal(hit,null);
  assert.equal(probes,1);
  assert.equal(registry.has('23',456,98),false);
});

test('#393 a completed large frame no longer pins the receive allocation while idle', t => {
  const bot = new OneBotClient({mode:'ws-reverse'});
  t.after(() => bot.close());
  const socket = Object.assign(new EventEmitter(), {write(){},end(){},destroy(){}});
  const headers = {'x-client-role':'event','sec-websocket-key':'aaaaaaaaaaaaaaaaaaaaaa=='};
  bot.handleUpgrade({url:'/onebot/v11/ws/event',headers},socket,Buffer.alloc(0));
  const conn = [...bot._reverseClients][0].conn;
  const header = Buffer.alloc(14);
  header[0]=0x81;
  header[1]=0xff;
  header.writeBigUInt64BE(65536n,2);
  const received=[];
  bot.on('raw',message=>received.push(message.length));
  socket.emit('data',header);
  for(let i=0;i<32;i++) socket.emit('data',Buffer.alloc(2048,120));
  assert.deepEqual(received,[65536]);
  assert.equal(conn._partialFrame,null);
  assert.equal(conn._buffer.buffer.byteLength,0);
  socket.emit('close');
});
