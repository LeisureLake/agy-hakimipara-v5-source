import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createLorebookManager } from '../.runtime-ts/src/lorebook.js';

function fixture(t) {
  const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lore85-'));
  t.after(() => fs.rmSync(stateDir, { recursive: true, force: true }));
  return createLorebookManager({ stateDir });
}

test('async lore snapshot keeps sync ordering and applies sticky only at render', async t => {
  const store = fixture(t);
  store.saveEntriesForRole('cat', [{ keys: ['moon'], content: 'cat lore', sticky: 2 }]);
  store.saveEntriesForRole('global', [{ constant: true, content: 'global lore' }]);
  const opts = { roleName: 'cat', query: 'moon', sessionState: {} };
  const calls = ['readFileSync', 'statSync'].map(name => t.mock.method(fs, name));
  const render = await store.preparePromptInjection('cat');
  assert.deepEqual(opts.sessionState, {});
  const text = render(opts);
  assert.match(text, /cat lore/);
  assert.match(text, /global lore/);
  assert.deepEqual(opts.sessionState.loreStickyState, { r_1: 2 });
  for (const call of calls) {
    assert.equal(call.mock.callCount(), 0);
    call.mock.restore();
  }
  assert.equal(text, store.buildPromptInjection({ ...opts, sessionState: {} }));
});

test('missing, external replacement with preserved timestamps, malformed and deleted lore', async t => {
  const store = fixture(t);
  const read = async () => (await store.preparePromptInjection('cat'))({ roleName: 'cat' });
  assert.equal(await read(), '');
  store.saveEntriesForRole('cat', [{ constant: true, content: 'old' }]);
  const file = store.getLoreFilePath('cat');
  const time = new Date(1700000000000);
  fs.utimesSync(file, time, time);
  assert.match(await read(), /old/);
  fs.writeFileSync(file + '.new', fs.readFileSync(file, 'utf8').replace('old', 'new'));
  fs.utimesSync(file + '.new', time, time);
  fs.renameSync(file + '.new', file);
  assert.match(await read(), /new/);
  fs.writeFileSync(file, '{');
  assert.match(await read(), /new/);
  fs.unlinkSync(file);
  assert.equal(await read(), '');
});

test('a delayed old read cannot undo a concurrent save or contaminate another role', async t => {
  const store = fixture(t);
  store.saveEntriesForRole('cat', [{ constant: true, content: 'old' }]);
  store.saveEntriesForRole('dog', [{ constant: true, content: 'dog' }]);
  const read = fs.promises.readFile;
  let replaced = false;
  t.mock.method(fs.promises, 'readFile', async (...args) => {
    const text = await read(...args);
    if (!replaced && args[0] === store.getLoreFilePath('cat')) {
      replaced = true;
      store.saveEntriesForRole('cat', [{ constant: true, content: 'new' }]);
    }
    return text;
  });
  const [cat, dog] = await Promise.all(['cat', 'dog'].map(name => store.preparePromptInjection(name)));
  assert.equal(replaced, true);
  assert.match(cat({ roleName: 'cat' }), /new/);
  assert.match(dog({ roleName: 'dog' }), /dog/);
  assert.match(store.buildPromptInjection({ roleName: 'cat' }), /new/);
});

import { createWakePromptAndScheduler, assembleWakePromptAndScheduler } from '../.runtime-ts/src/bridge/wake-prompt-and-scheduler.js';
import { waitForWakeInputs } from '../.runtime-ts/src/v5/send-chain-utils.js';

test('wake cancellation releases pending lore, skips rendering, and never reads provider lore', async t => {
  const store = fixture(t);
  store.saveEntriesForRole('cat', [{ constant: true, content: 'cat' }]);
  const ports = { cfg: {}, lorebookManager: store, resolveSessionRole: () => 'cat' };
  assert.equal('prepareWakePromptV2' in createWakePromptAndScheduler(ports), false);
  const scheduler = assembleWakePromptAndScheduler({
    wakeServices: ports, wakeTurnState: ports, wakeIdentity: ports,
    wakeIntake: ports, promptFormatting: ports, wakeDispatch: ports,
  });
  const prepare = t.mock.method(store, 'preparePromptInjection');
  assert.equal(await scheduler.prepareWakePromptV2('private:1', true), scheduler.buildWakePromptV2);
  assert.equal(prepare.mock.callCount(), 0);
  const read = fs.promises.readFile;
  const started = Promise.withResolvers();
  const gate = Promise.withResolvers();
  t.mock.method(fs.promises, 'readFile', async (...args) => {
    started.resolve();
    await gate.promise;
    return read(...args);
  });
  const abort = new AbortController();
  const pending = scheduler.prepareWakePromptV2('private:1', false);
  const joined = waitForWakeInputs(null, null, abort.signal, pending);
  await started.promise;
  abort.abort();
  try {
    assert.deepEqual(await joined, []);
  } finally {
    gate.resolve();
  }
  assert.equal(typeof await pending, 'function');
  assert.equal(prepare.mock.callCount(), 1);
  assert.deepEqual(await waitForWakeInputs(null, null), [undefined, undefined]);
  assert.deepEqual(await waitForWakeInputs(null, null, undefined, pending), [undefined, undefined, await pending]);
});
