import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createAsyncAtomicJsonWriter } from '../.runtime-ts/src/v5/atomic-json-writer.js';
import { createSocialStateStorage, setupPersistence } from '../.runtime-ts/src/v5/social-state-storage.js';

function sandbox(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'social70-'));
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  const file = path.join(dir, 'social-v2.json');
  return {file, read: () => JSON.parse(fs.readFileSync(file, 'utf8'))};
}

test('a late async serialization cannot overwrite a newer synchronous flush', async t => {
  const {file, read} = sandbox(t);
  const started = Promise.withResolvers(), resume = Promise.withResolvers();
  const writer = createAsyncAtomicJsonWriter(file, {
    async serializeOffThread(value) {
      started.resolve();
      await resume.promise;
      return JSON.stringify(value);
    }
  });
  writer.schedule({revision: 1});
  const draining = writer.flushAsync();
  await started.promise;
  assert.equal(writer.flushSync({revision: 2}), true);
  resume.resolve();
  await draining;
  assert.deepEqual(read(), {revision: 2});
  assert.equal(writer.isPending(), false);
});

test('overlapping async flushes drain the latest queued state and ignore a stale rejection', async t => {
  const {file, read} = sandbox(t);
  const started = Promise.withResolvers(), resume = Promise.withResolvers();
  const writer = createAsyncAtomicJsonWriter(file, {
    async serializeOffThread(value) {
      if (value.revision === 1) {
        started.resolve();
        await resume.promise;
        throw Error('older worker disconnected');
      }
      return JSON.stringify(value);
    }
  });
  writer.schedule({revision: 1});
  const first = writer.flushAsync();
  await started.promise;
  writer.schedule({revision: 2});
  writer.schedule({revision: 3});
  const last = writer.flushAsync();
  resume.resolve();
  await Promise.all([first, last]);
  assert.deepEqual(read(), {revision: 3});
  assert.equal(writer.isPending(), false);
});

test('failed publication preserves old bytes, removes temp files and remains retryable', async t => {
  const {file, read} = sandbox(t);
  fs.writeFileSync(file, '{"revision":1}');
  const rename = fs.promises.rename;
  const writer = createAsyncAtomicJsonWriter(file);
  const reject = t.mock.method(fs.promises, 'rename', async (from,to) => {
    if (to === file) throw Object.assign(Error('injected failure'), {code:'EIO'});
    return rename(from,to);
  });
  writer.schedule({revision: 2});
  await writer.flushAsync();
  assert.equal(writer.isPending(), true);
  assert.equal(fs.readFileSync(file, 'utf8'), '{"revision":1}');
  assert.deepEqual(fs.readdirSync(path.dirname(file)), ['social-v2.json']);
  reject.mock.restore();
  await writer.flushAsync();
  assert.deepEqual(read(), {revision: 2});
  assert.equal(writer.isPending(), false);
});

test('failed SQLite commit keeps compatible JSON and retries a complete current snapshot', t => {
  const {file, read} = sandbox(t);
  const previous = globalThis.__qqCatFlushSocialV2State;
  t.after(() => {
    if (previous === undefined) delete globalThis.__qqCatFlushSocialV2State;
    else globalThis.__qqCatFlushSocialV2State = previous;
  });
  const key = 'group:101';
  const rows = Array.from({length: 205}, (_,seq) => ({seq}));
  const state = {recentMessages:rows, unread:rows, wakeTimes:[], sendTimes:[], lastUnreadSeq:204};
  const commits = [];
  const input = setupPersistence({
    socialV2File:file, seenForwardIds:new Map([[key, new Set(['abc'])]]),
    socialV2:{paused:false, conversations:new Map([[key,state]]), quarantinedConversations:new Map()},
    atomicWriteJson(target,data,options) {
      assert.equal(options.allowInPlace,false);
      fs.writeFileSync(target,JSON.stringify(data));
    },
    runtimeDb:{upsertSessionStatesBatch(data,meta,_now,options) {
      commits.push({data,meta,options});
      if (commits.length === 1) throw Error('injected SQLite busy');
      return Object.keys(data).length;
    }}
  });
  const storage = createSocialStateStorage(input);
  t.after(() => clearTimeout(input.tracked.retryTimer));
  storage.saveSocialV2State({immediate:true});
  assert.equal(input.tracked.baseline,null);
  assert.ok(input.tracked.retryTimer);
  const row = read().conversations[key];
  assert.deepEqual(row.recentMessages, rows.slice(-200));
  assert.deepEqual(row.unread, rows.slice(-100));
  assert.deepEqual(row.seenForwardIds,['abc']);
  state.lastUnreadSeq = 205;
  input.socialV2.paused = true;
  globalThis.__qqCatFlushSocialV2State();
  assert.equal(commits.length,2);
  assert.equal(commits[1].options.pruneMissing,true);
  assert.equal(commits[1].data[key].lastUnreadSeq,205);
  assert.equal(commits[1].meta.paused,true);
  assert.equal(read().conversations[key].lastUnreadSeq,205);
  assert.equal(input.tracked.retryTimer,null);
  assert.equal(input.getPersistenceStats().fullCommits,1);
});

test('sync commit revokes the source of a blocked async rename', async t => {
  const {file, read} = sandbox(t);
  const started = Promise.withResolvers(), resume = Promise.withResolvers();
  const rename = fs.promises.rename;
  t.mock.method(fs.promises, 'rename', async (from,to) => {
    if (to === file) {
      started.resolve();
      await resume.promise;
    }
    return rename(from,to);
  });
  const writer = createAsyncAtomicJsonWriter(file);
  writer.schedule({revision: 1});
  const pending = writer.flushAsync();
  await started.promise;
  assert.equal(writer.flushSync({revision: 2}), true);
  resume.resolve();
  await pending;
  assert.deepEqual(read(), {revision: 2});
  assert.equal(writer.isPending(), false);
  assert.deepEqual(fs.readdirSync(path.dirname(file)), ['social-v2.json']);
});
