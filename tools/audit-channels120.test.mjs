import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {EventEmitter} from 'node:events';
import {setImmediate as tick} from 'node:timers/promises';
import {createChatBots, settings} from '../.runtime-ts/src/chat-bots.js';

const config = (platform, user='42') => settings(platform, {
  enabled:true, users:user, dm:true, token:(platform==='telegram'?'1:':'')+'a'.repeat(32),
});

test('adapter replacement waits for the old transport and skips superseded starts without blocking peers', async t => {
  const starts=[], drain=Promise.withResolvers(), connections=[];
  const connect=platform=>async (cfg,signal,receive)=>{
    starts.push(platform+'/'+cfg.users[0]);
    connections.push({signal,receive});
    await new Promise(resolve=>signal.addEventListener('abort',resolve,{once:true}));
    if(platform==='telegram')await drain.promise;
  };
  const sent=[];
  const bots=createChatBots({connect:{telegram:connect('telegram'),discord:connect('discord')},
    reply:async()=>({ok:true,replyText:'hi'})});
  t.after(()=>{drain.resolve();bots.close()});
  bots.apply('telegram',config('telegram'));
  bots.apply('telegram',{...config('telegram'),images:true});
  assert.deepEqual(starts,['telegram/42']);
  bots.apply('telegram',settings('telegram',{}));
  assert.equal(connections[0].signal.aborted,true);
  bots.apply('telegram',config('telegram','43'));
  bots.apply('telegram',config('telegram','44'));
  bots.apply('discord',config('discord'));
  await tick();
  assert.deepEqual(starts,['telegram/42','discord/42']);
  drain.resolve();
  await tick();
  assert.deepEqual(starts,['telegram/42','discord/42','telegram/44']);
  assert.equal(connections[1].signal.aborted,false);
  connections[0].receive({text:'test',id:1,user:42,chat:42,bot:9},s=>sent.push(s));
  await tick();
  assert.deepEqual(sent,[]);
  bots.close();
  assert.ok(connections.every(item=>item.signal.aborted));
});

test('in-place disabling cannot leave a bot running or deliver an in-flight answer', async t=>{
  let receiver,active;
  const answer=Promise.withResolvers(),sent=[];
  const bots=createChatBots({connect:{telegram:async(_,signal,receive)=>{
    active=signal; receiver=receive;
    await new Promise(resolve=>signal.addEventListener('abort',resolve,{once:true}));
  }},reply:()=>answer.promise});
  t.after(()=>bots.close());
  const cfg=config('telegram');
  bots.apply('telegram',cfg);
  receiver({text:'hi',id:1,user:42,chat:42,bot:9},s=>sent.push(s));
  await tick();
  cfg.enabled=false;
  bots.apply('telegram',cfg);
  answer.resolve({ok:true,replyText:'stale'});
  await tick();
  assert.equal(active.aborted,true);
  assert.deepEqual(sent,[]);
  assert.equal(bots.status('telegram'),'未启用');
});

test('SDK imports are demand-driven, stop during import cancels authentication and old Discord listeners retire',async t=>{
  const events=[],clients=[];
  class Api {
    constructor(){events.push('telegram-new')}
    async getMe(){events.push('telegram-auth');return {id:1,username:'test'}}
    async getWebhookInfo(){return {url:'https://example.invalid'}}
  }
  class Client extends EventEmitter {
    constructor(){super();clients.push(this)}
    async login(){events.push('discord-auth')}
    async destroy(){events.push('discord-destroy')}
  }
  globalThis.__testBot120={Api,Client};
  const hooks=registerHooks({resolve(spec,ctx,next){
    if(spec!=='grammy'&&spec!=='discord.js')return next(spec,ctx);
    events.push(spec);
    const code=spec==='grammy'?'export const Api=globalThis.__testBot120.Api;':
      'export const Client=globalThis.__testBot120.Client,GatewayIntentBits={},Partials={},Events={ClientReady:"ready",ShardResume:"resume",ShardReconnecting:"reconnect",Error:"error",ShardDisconnect:"disconnect",MessageCreate:"messageCreate"};';
    return {url:'data:text/javascript,'+encodeURIComponent(code),shortCircuit:true};
  }});
  const answer=Promise.withResolvers(),sent=[];
  const bots=createChatBots({reply:()=>answer.promise});
  t.after(()=>{bots.close();hooks.deregister();delete globalThis.__testBot120});
  for (const key of ['telegram','discord']) bots.apply(key,settings(key,{}));
  assert.deepEqual(events,[]);
  bots.apply('telegram',config('telegram'));
  bots.apply('telegram',settings('telegram',{}));
  await tick();
  assert.ok(!events.includes('discord.js'));
  assert.ok(!events.includes('telegram-auth'));
  bots.apply('discord',config('discord'));
  await tick();
  assert.ok(events.includes('discord-auth'));
  clients[0].user={id:'9',username:'bot'};
  clients[0].emit('messageCreate',{id:'5',channelId:'42',author:{id:'42',username:'tester'},
    content:'hello',mentions:{},channel:{send:data=>sent.push(data)}});
  await tick();
  assert.equal(bots.history('discord').length,1);
  clients[0].emit('disconnect',{code:4014});
  await tick();
  answer.resolve({ok:true,replyText:'stale'});
  await tick();
  assert.deepEqual(sent,[]);
  assert.equal(clients[0].listenerCount('messageCreate'),0);
  assert.equal(events.filter(x=>x==='discord-destroy').length,1);
  bots.close();
});
