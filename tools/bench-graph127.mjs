import { DatabaseSync } from 'node:sqlite';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setImmediate as nextTurn } from 'node:timers/promises';
import { createHash } from 'node:crypto';
import { createSqliteMemoryEngine } from '../.runtime-ts/src/memory-sqlite.js';

const nowMs = 1800000000000;
const samples = 100;
const ms = n => Math.round(n * 1000) / 1000;

function seed(db, count) {
  const insert = db.prepare(`INSERT INTO memory_facts
    (scope,category,content,importance,hits,created_at,updated_at,visibility,archived)
    VALUES(?,?,?,?,?,?,?,?,?)`);
  db.exec('BEGIN');
  for (let i=1; i<=count; i++) {
    const group = i%23 + 10;
    const scope = i%13 === 0 ? 'global' : i%19 === 0 ? 'private:42'
      : (i%3 === 0 ? 'qq:' : '') + 'group:' + group;
    insert.run(scope,i%4 === 0 ? '群友画像' : '技术','合成事实 ' + i,1+i%5,i%37,
      nowMs-count,nowMs-count+i,i%29 === 0 ? 'dm' : 'public',Number(i%31 === 0));
  }
  db.exec('COMMIT');
}

function plan(graph) {
  const prepare = DatabaseSync.prototype.prepare;
  const plans = [];
  try {
    DatabaseSync.prototype.prepare = function(sql) {
      if (/FROM memory_facts/i.test(sql) && /(?:ROW_NUMBER|LIMIT 25|LIMIT 15|graph_scopes)/i.test(sql)) {
        const args = Array.from(sql.matchAll(/\?/g), (_,i) => i ? 'group:10' : 'qq:group:10');
        const details = prepare.call(this, 'EXPLAIN QUERY PLAN '+sql).all(...args).map(x => x.detail);
        plans.push(details);
      }
      return prepare.call(this,sql);
    };
    graph();
  } finally { DatabaseSync.prototype.prepare = prepare; }
  return plans;
}

async function measure(graph) {
  for (let i=0;i<8;i++) graph();
  const ids = graph().nodes.filter(x=>x.type==='fact').map(x=>x.id);
  const hash = createHash('sha256').update(ids.join(',')).digest('hex').slice(0,16);
  global.gc?.();
  const initial = process.memoryUsage();
  let rss = initial.rss;
  let heap = initial.heapUsed;
  const times = [];
  const stall = [];
  for (let i=0;i<samples;i++) {
    await nextTurn();
    const queued = nextTurn();
    const start = performance.now();
    graph();
    times.push(performance.now()-start);
    await queued;
    stall.push(performance.now()-start);
    const memory = process.memoryUsage();
    rss = Math.max(rss,memory.rss);
    heap = Math.max(heap,memory.heapUsed);
  }
  const quantiles = values => {
    values.sort((a,b)=>a-b);
    return [50,95,99,100].map(p=>ms(values[Math.ceil(p*values.length/100)-1]));
  };
  return {hash, facts:ids.length, duration:quantiles(times), nextTurn:quantiles(stall),
    peakRssMiB:ms(rss/2**20), extraHeapMiB:ms((heap-initial.heapUsed)/2**20)};
}

for (const count of [1000,10000,30000,100000]) {
  const stateDir = await mkdtemp(join(tmpdir(),'map127-'));
  const mem = createSqliteMemoryEngine({stateDir,log(){}});
  const db = new DatabaseSync(join(stateDir,'memory-v2.sqlite'));
  try {
    seed(db,count);
    const bytes = db.prepare('PRAGMA page_count').get().page_count * db.prepare('PRAGMA page_size').get().page_size;
    for (const groupId of ['', '10']) {
      const graph = ()=>mem.getStarMapGraph({groupId,nowMs});
      const plans = plan(graph);
      const summary = await measure(graph);
      console.log(JSON.stringify({count,groupId,samples,dbMiB:ms(bytes/2**20),...summary,plans}));
    }
  } finally {
    db.close();
    mem.close();
    await rm(stateDir,{recursive:true,force:true,maxRetries:5});
  }
}
