// Independent control. Never compensate benchmark samples or rerun failed tests.
import {availableParallelism} from 'node:os';
import {performance} from 'node:perf_hooks';
import {setTimeout as wait} from 'node:timers/promises';

const start=performance.now(), cpu=process.cpuUsage(), event=performance.eventLoopUtilization();
const ticks=[start];
const timer=setInterval(()=>ticks.push(performance.now()),10);
try{await wait(400)}finally{clearInterval(timer)}
const gaps=ticks.slice(1).map((tick,i)=>tick-ticks[i]).sort((a,b)=>a-b);
const pct=p=>gaps[Math.ceil(gaps.length*p)-1]??null;
const {user,system}=process.cpuUsage(cpu);
console.log(JSON.stringify({kind:'idle-control',node:process.version,platform:process.platform,
  cores:availableParallelism(),samples:gaps.length,elapsedMs:performance.now()-start,
  p95:pct(.95),p99:pct(.99),max:pct(1),cpuMs:(user+system)/1000,
  utilization:performance.eventLoopUtilization(event).utilization}));
