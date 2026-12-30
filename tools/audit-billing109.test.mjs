import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as pause } from 'node:timers/promises';
import { promisify } from 'node:util';
import { createRuntimeDb } from '../.runtime-ts/src/runtime-db.js';
import { createAccounting, createUsageLedger } from '../.runtime-ts/src/bridge/v5-lifecycle-accounting.js';

// The real lifecycle writes usage to JSONL first and projects receipts into runtime.db.
function fixture(t) {
  const stateDir = mkdtempSync(join(tmpdir(), 'billing109-'));
  const file = join(stateDir, 'token-usage.jsonl');
  const writer = new DatabaseSync(join(stateDir, 'runtime.db'));
  const logs = [];
  let db;
  t.after(async () => {
    writer.close();
    await db?.close();
    await rm(stateDir, { recursive: true, force: true, maxRetries: 5 });
  });
  const open = () => {
    const log = text => logs.push(text);
    db = createRuntimeDb({ stateDir, log });
    const ports = {
      runtimeDb: db, TOKEN_USAGE_FILE: file, log, getCfg: () => ({}),
      getApi: () => null, getIsAgyBackend: () => false,
      reverse: new Map([['first', 'qq:group:101'], ['second', 'qq:group:102']]),
      learnerSessions: new Set(), getSlangLearnerSessionId: () => '',
    };
    const state = createUsageLedger(ports);
    const accounting = createAccounting(ports, state);
    return { ...accounting, ledger: state.tokenLedger, db };
  };
  const journal = () => readFileSync(file, 'utf8').trim().split('\n').map(line => JSON.parse(line));
  const totals = () => writer.prepare(`SELECT session_key, turns, input_tokens, output_tokens
    FROM token_daily_rollups ORDER BY session_key`).all()
    .map(row => [row.session_key, row.turns, row.input_tokens, row.output_tokens]);
  const receipts = () => writer.prepare('SELECT sample_id,seq FROM token_bill_receipts').all();
  return { writer, logs, file, open, journal, totals, receipts };
}

function message(turn, seq = turn, inputTokens = 64) {
  return { type: 'assistant/message', seq, time: 1798502400000,
    data: { turn, step: 1, text: 'private-fixture-never-log',
      usage: { model: 'deepseek-chat', inputTokens, outputTokens: 12 } } };
}

async function until(check, label) {
  const limit = performance.now() + 4500;
  while (!check()) {
    assert.ok(performance.now() < limit, label);
    await pause(10);
  }
}

test('window 131: journal survives process exit under writer lock, partial replay and repeated restart', async t => {
  const f = fixture(t);
  const seed = f.open();
  for (let n = 1; n <= 26; n++) seed.recordSessionUsage('first', message(n));
  assert.deepEqual(f.totals(), [['qq:group:101',26,1664,312]]);
  await seed.db.close();

  f.writer.exec('BEGIN IMMEDIATE');
  const src = new URL('../.runtime-ts/src/', import.meta.url);
  const child = `
    import { createRuntimeDb } from '${src}runtime-db.js';
    import { createAccounting,createUsageLedger } from '${src}bridge/v5-lifecycle-accounting.js';
    import { dirname } from 'node:path';
    const file = process.argv[1];
    const runtimeDb = createRuntimeDb({stateDir:dirname(file)});
    const ports = { runtimeDb, TOKEN_USAGE_FILE:file, log:()=>{}, getCfg:()=>({}),
      getIsAgyBackend:()=>false, getApi:()=>null, reverse:new Map([['first','qq:group:101']]),
      learnerSessions:new Set(), getSlangLearnerSessionId:()=>'' };
    const state = createUsageLedger(ports);
    const account = createAccounting(ports,state);
    const event = ${JSON.stringify(message(27))};
    const start = performance.now();
    account.recordSessionUsage('first',event);
    account.recordSessionUsage('first',event);
    if (performance.now()-start >= 2500 || !state.tokenLedger.stats().pendingBills) process.exit(2);
    process.exit(0);
  `;
  await promisify(execFile)(process.execPath, ['--input-type=module','-e',child,f.file],
    { timeout: 12000, windowsHide: true });
  assert.equal(f.journal().length,27);
  assert.equal(f.receipts().length,26);

  // Boot under the same lock, correct an old turn and replay stale snapshot rows.
  const replay = f.open();
  const correction = message(1,28,128);
  replay.recordSessionUsage('first',correction);
  replay.recordSessionSnapshot('first',{records:[message(1),message(27),correction]});
  replay.recordSessionUsage('second',message(27,27,32));
  assert.equal(f.journal().length,29);
  assert.deepEqual(f.totals(), [['qq:group:101',26,1664,312]]);
  assert.equal(replay.db.getRawDb().isTransaction,false);
  f.writer.exec('ROLLBACK');
  for (let pass = 0; pass < 3; pass++) {
    const account = pass === 0 ? replay : f.open();
    await until(()=>account.ledger.stats().pendingBills === 0, 'replay did not drain');
    assert.deepEqual(f.totals(), [['qq:group:101',27,1792,324],['qq:group:102',1,32,12]]);
    assert.equal(f.receipts().length,28);
    assert.equal(f.receipts().find(row=>row.sample_id==='first|1|1|0')?.seq,28);
    assert.equal(f.journal().length,29);
    await account.db.close();
  }
  assert.ok(!JSON.stringify([f.logs,f.journal(),f.receipts()]).includes('private-fixture-never-log'));
});

test('a second writer between replay batches does not lose or double a pending turn', async t => {
  const f = fixture(t);
  const { db, ledger, recordSessionUsage } = f.open();
  f.writer.exec('BEGIN IMMEDIATE');
  for (let turn = 1; turn <= 48; turn++) recordSessionUsage('first',message(turn));
  assert.equal(f.journal().length,48);
  assert.equal(f.receipts().length,0);
  const apply = db.recordTokenTurn;
  let projected = 0;
  t.mock.method(db,'recordTokenTurn',(...args)=>{
    const ok = apply(...args);
    if (ok !== false && ++projected === 17) f.writer.exec('BEGIN IMMEDIATE');
    return ok;
  });
  f.writer.exec('COMMIT');
  await until(()=>f.writer.isTransaction, 'failed to establish second write lock');
  assert.equal(f.receipts().length,17);
  recordSessionUsage('first',message(48));
  recordSessionUsage('first',message(49));
  assert.equal(f.journal().length,49);
  assert.equal(ledger.stats().pendingBills,32);
  assert.equal(db.getRawDb().isTransaction,false);
  f.writer.exec('ROLLBACK');
  await until(()=>ledger.stats().pendingBills === 0, 'replay did not resume after second lock');
  assert.equal(f.receipts().length,49);
  assert.deepEqual(f.totals(), [['qq:group:101',49,3136,588]]);
  assert.equal(projected,49);
});
