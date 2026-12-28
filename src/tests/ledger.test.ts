import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import * as ledger from '../core/token-ledger.js';
import * as prices from '../core/model-prices.js';
const legacy: typeof ledger = await import(pathToFileURL(resolve('compat/src/token-ledger.js')).href);
const v4: typeof prices = await import(pathToFileURL(resolve('compat/src/model-prices.js')).href);
const time = Date.UTC(2026, 9, 12, 3);
const sessionId = 'synthetic-session',
  key = 'qq:private:11111';

test('every built-in price and alias preserves peak, off-peak, holiday and override calculations', () => {
  for (const [a, b] of [
    [v4.DEFAULT_PRICE_TABLE, prices.DEFAULT_PRICE_TABLE],
    [v4.GOOGLE_OFFICIAL_PRICE_TABLE, prices.GOOGLE_OFFICIAL_PRICE_TABLE],
  ] as const) {
    assert.deepEqual(a, b);
    const override = { models: { custom: { off: { cacheMiss: 0.25 } } } };
    const old = v4.resolvePriceTable(override, a),
      next = prices.resolvePriceTable(override, b);
    assert.deepEqual(next, old);
    for (const model of [
      ...Object.keys(old.models),
      '',
      'unknown',
      'flash',
      'google/gemini-4-neon-high-preview',
      'custom',
    ]) {
      for (const at of [time, time + 36000000, Date.UTC(2026, 9, 1, 3)]) {
        const counts = { cacheHit: 4412, cacheMiss: 159, cacheWrite: 262, output: 23, reasoning: 129 };
        assert.deepEqual(
          prices.priceUsage(counts, { model, at, table: next }),
          v4.priceUsage(counts, { model, at, table: old }),
        );
      }
    }
  }
});

test('4.9.10 journal survives retry, eviction, reconnect, v5 compaction and reopening in both versions', () => {
  const root = mkdtempSync(join(tmpdir(), 'ledger-v5-')),
    file = join(root, 'ledger.jsonl'),
    copy = join(root, 'copy.jsonl');
  const options = { file, now: () => time, maxLines: 7, resolveKey: () => key };
  const open = (api: typeof ledger, target = file) => api.createTokenLedger({ ...options, file: target });
  const original = open(legacy);
  const message = (seq: number, turn = seq) => ({
    sessionId,
    event: {
      type: 'assistant/message',
      seq,
      time: time - 60000 + seq,
      data: { turn, step: 1, model: 'deepseek-flash', usage: { inputTokens: 30, outputTokens: 10 } },
    },
  });
  for (let i = 1; i <= 5; i++) original.ingestEvent(message(i));
  writeFileSync(copy, readFileSync(file));
  const a = open(legacy),
    b = open(ledger, copy);
  const view = (x: typeof a) => [x.summary(), x.conversation(key), x.series({ hours: 2 }), x.recent()];
  assert.deepEqual(view(b), view(a));
  for (const x of [a, b]) {
    x.ingestEvent({
      sessionId,
      event: { type: 'llm/retry-started', seq: 6, data: { turn: 5, step: 1, retry: 1 } },
    });
    assert.equal(x.ingestEvent(message(7, 5)), true);
    assert.equal(x.ingestEvent(message(7, 5)), false);
    for (let i = 8; i <= 26; i++) x.ingestEvent(message(i));
    x.ingestBaseline({
      sessionId,
      projection: { asOfSeq: 26, values: { tokenUsage: { inputTokens: 750, outputTokens: 250 } } },
    });
    x.ingestSnapshotRecords({ sessionId, records: [{ type: 'event', event: message(27).event }] });
    x.compact();
  }
  assert.deepEqual(view(b), view(a));
  assert.equal(readFileSync(copy, 'utf8'), readFileSync(file, 'utf8'));
  assert.deepEqual(view(open(legacy, copy)), view(open(ledger, file)));
});
