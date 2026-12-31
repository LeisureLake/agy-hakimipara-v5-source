import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as tick } from 'node:timers/promises';
import { createChatBots, settings } from '../.runtime-ts/src/chat-bots.js';

for (const platform of ['telegram', 'discord']) {
  test(platform+' voice disable retires old downloads, ASR, and queued voice without restarting text',async t=>{
    const cfg=settings(platform,{enabled:true,token:(platform==='telegram'?'1:':'')+'a'.repeat(32),
      users:'42',dm:true,voice:true,persist:true});
    const sent=[],transcripts=[],archive=[],prompts=[];
    const asr=Promise.withResolvers();
    let receive,downloadSignal,starts=0;
    const bots=createChatBots({
      connect:{[platform]:async (_,signal,deliver)=>{
        starts++;
        receive=deliver;
        await new Promise(resolve=>signal.addEventListener('abort',resolve,{once:true}));
      }},
      archive:{read:()=>[],clear(){},write:(_,__,rows)=>archive.push(JSON.stringify(rows))},
      transcribe:async audio=>{
        const id=audio.toString().slice(4);
        transcripts.push(id);
        return id==='1'?asr.promise:'current';
      },
      reply:async ({text})=>{prompts.push(text);return {ok:true,replyText:text};},
    });
    t.after(()=>{asr.resolve('late');bots.close();});
    bots.apply(platform,cfg);
    const voice=id=>receive({id,chat:42,user:42,bot:9,text:'[语音]',loadVoice:async signal=>{
      downloadSignal=signal;
      return Buffer.from('OggS'+id);
    }},text=>sent.push(text));
    voice(1);
    await tick();
    assert.deepEqual(transcripts,['1']);
    voice(2);
    bots.apply(platform,{...cfg,voice:false});
    bots.apply(platform,cfg);
    const retired=downloadSignal.aborted;
    asr.resolve('retired-private-transcript');
    receive({id:3,chat:42,user:42,bot:9,text:'text survives'},text=>sent.push(text));
    voice(4);
    await tick();
    assert.equal(starts,1);
    assert.deepEqual(prompts,['text survives','[语音] current']);
    assert.deepEqual(sent,prompts);
    assert.deepEqual(transcripts,['1','4']);
    assert.ok(retired);
    const rows=bots.history(platform);
    assert.ok(rows.every(row=>row.status!=='等待回复'));
    assert.doesNotMatch(JSON.stringify(rows),/retired-private-transcript/);
    bots.close();
    assert.doesNotMatch(archive.join(''),/retired-private-transcript/);
  });
}
