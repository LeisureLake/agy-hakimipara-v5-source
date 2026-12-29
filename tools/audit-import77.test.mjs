import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import vm from 'node:vm';
import * as slang from '../.runtime-ts/src/slang-packs.js';
import {handleTeamCommand} from '../.runtime-ts/src/trpg-team-and-names.js';
import {parseRaCommandArgs,parseTrpgCommandPrefix} from '../.runtime-ts/src/v5/trpg-parser.js';

function pinned(file,hash) {
  const url=new URL('../compat/src/'+file+'.js',import.meta.url);
  const data=readFileSync(url);
  assert.equal(createHash('sha1').update('blob '+data.length+'\0').update(data).digest('hex'),hash);
  return {url,source:data.toString()};
}
test('v4.9.10 slang import preserves duplicate rules, boundaries, scopes and existing data',async()=>{
  const old=await import(pinned('slang-packs','fbecd2c124b57af3348b936794256ad54997d6d1').url);
  const inputs=[{content:'Rain',meaning:'雨'}, {content:'rain',meaning:'小雨'}, {content:'',meaning:'空'}, {content:'Cloud',meaning:'云',usage:'示例'}];
  for(const input of [null,'','[]',inputs,JSON.stringify(inputs),{items:inputs},'Rain\t雨\nCloud\t云','{invalid',
    {Rain:'雨',Cloud:{meaning:'云'},extra:0,ok:true},{content:'term',meaning:'说明'},
    {data:JSON.stringify(inputs)},'\ufeff词条,释义\n"Rain","下雨"\n#忽略\n**明天**：次日（用法：时间）',
    '- Rain：雨（例：小雨）\n1. Cloud — 云\n// comment']) {
    assert.deepEqual(slang.parseImportedSlangPayload(input),old.parseImportedSlangPayload(input));
  }
  for(const scope of ['global','group:10','group:20']) for(const overwrite of [true,false]) {
    const apply=api=>{
      const rows=[];
      const first=api.mergeImportedSlangEntries(rows,inputs,{scope:'group:10'});
      const next=api.mergeImportedSlangEntries(rows,inputs,{scope,overwrite});
      const fields=rows.map(({content,meaning,scope,status,usage,count,source})=>({content,meaning,scope,status,usage,count,source}));
      return {first,next,fields};
    };
    assert.deepEqual(apply(slang),apply(old));
  }
  const batch=Array.from({length:1501},(_,i)=>({content:'term'+i,meaning:'示例'}));
  const rows=[];
  assert.deepEqual(slang.mergeImportedSlangEntries(rows,batch),old.mergeImportedSlangEntries([],batch));
  assert.equal(rows.length,1500);
});
test('team actions preserve legacy replies and roster mutations across sessions',async()=>{
  const old=await import(pinned('trpg-team-and-names','85ea50645b8f5f914eaaa65c88ca870e40ff5c9c').url);
  function play(run) {
    const lists={a:[],b:[]};
    const store={
      listTeamMembers:k=>lists[k],addTeamMember:(k,member)=>lists[k].push(member),
      removeTeamMember:(k,id)=>{const i=lists[k].findIndex(m=>m.userId===id);if(i>=0)return lists[k].splice(i,1)[0];},
      clearTeam:k=>{lists[k]=[];},
      getSheet:(k,id)=>id==='2'?{customName:'Bee'}:null,
    };
    return ['list','help','join','draw','add','list','call now','ra','rm','clear','rm'].map(cleanedRest=>{
      const targets=['add','rm'].includes(cleanedRest)?[{userId:'2',name:'B'}]:[];
      const result=run({cleanedRest,userId:'1',sessionKey:'a',senderName:'A',targets,store});
      return {result,rows:structuredClone(lists)};
    });
  }
  assert.deepEqual(play(handleTeamCommand),play(old.handleTeamCommand));
});
test('legacy dice grammar handles difficulty, repeats, bonus limits and modifiers',()=>{
  const {source}=pinned('trpg-dice','3c337a92077c84a7ac30c092d81323a77a9ec53a');
  const match=source.match(/^function parseRaCommandArgs\(cmd, rest\) \{[\s\S]*?^\}/m);
  assert.ok(match);
  const original=vm.runInNewContext('('+match[0]+')');
  for(const cmd of ['ra','rc','rah','rch','rap','rcb','rab','rcp'])
    for(const rep of ['','0#','1#','10#','11#'])
      for(const arg of ['','聆听','困难聆听50','普通技能+2','极难敏捷-5','b3 侦查','p6 敏捷','侦查,b2','5 技能','?']) {
        const rest=rep+arg;
        assert.deepEqual(parseRaCommandArgs(cmd,rest),structuredClone(original(cmd,rest)),cmd+' '+rest);
      }
});

test('every legacy prefix agrees on adjacent arguments, aliases, ASCII words and whitespace',()=>{
  const {source}=pinned('trpg-dice','3c337a92077c84a7ac30c092d81323a77a9ec53a');
  const body=source.slice(source.indexOf('const KNOWN_TRPG_COMMANDS ='),source.indexOf('function extractMentionsFromRest'));
  const [commands,parse]=vm.runInNewContext(body+'\n;[KNOWN_TRPG_COMMANDS,parseTrpgCommandPrefix]');
  assert.ok(commands.length>=55);
  for(const cmd of commands) for(const suffix of ['',' ',' a','1','0','2d6','d12','D6','f','#','1#','1a3','1c3','+3','-5','&','聆听','STR','DEX+1','b2','P1','net','ing','work','3环','0abc','\tfoo']) {
    const input=cmd.toUpperCase()+suffix;
    assert.deepEqual(parseTrpgCommandPrefix(input),structuredClone(parse(input)),input);
  }
});
