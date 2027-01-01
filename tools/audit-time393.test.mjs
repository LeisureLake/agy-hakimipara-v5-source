import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createAgyDailySchedule} from '../.runtime-ts/src/agy-daily-schedule.js';

test('#393 schedule identity excludes only the display clock, including cache hits and edits',async t=>{
  const rootDir=await mkdtemp(join(tmpdir(),'slot393-'));
  t.after(()=>rm(rootDir,{recursive:true,force:true,maxRetries:4}));
  const schedule=createAgyDailySchedule({rootDir});
  const key='qq:private:10003',date='2026-12-28';
  const at=Date.parse(date+'T10:11:00+08:00');
  schedule.updateConfig({enabled:true,injectInPrivate:true});
  const save=activity=>schedule.saveDay(date,{date,dayTypeId:'chill',dayTypeName:'休息日',slots:[
    {start:'09:00',end:'12:00',activity},{start:'12:00',end:'18:00',activity:'午饭'},
  ]});
  for(const compact of [true,false]){
    save('周五 10:11 出发');
    const read=minute=>{
      const scheduleMeta={};
      const text=schedule.buildPromptInjection(key,at+minute*60000,{compact,scheduleMeta});
      return {text,id:scheduleMeta.slotText};
    };
    const first=read(0),next=read(1);
    assert.match(next.text,/10:12/);
    assert.match(next.text,/周五 10:11 出发/);
    assert.match(first.id,/09:00-12:00/);
    assert.equal(next.id,first.id);
    assert.deepEqual(read(1),next);
    save('周五 10:12 出发');
    assert.notEqual(read(1).id,first.id);
    assert.match(read(120).id,/午饭/);
  }
  assert.ok(schedule.listRecentDays().some(day=>day.date===date));
  const scheduleMeta={slotText:'private'};
  schedule.updateConfig({enabled:false});
  assert.equal(schedule.buildPromptInjection(key,at,{scheduleMeta}),'');
  assert.equal(scheduleMeta.slotText,undefined);
});
