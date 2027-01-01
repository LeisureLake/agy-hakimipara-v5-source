import test from 'node:test';
import assert from 'node:assert/strict';
import { createGracefulShutdownController } from '../.runtime-ts/src/bridge/v5-shutdown.js';
import { createResourceScope } from '../.runtime-ts/src/bridge/v5-resource-scope.js';

test('shutdown requested from a stop hook joins the same stop and lock release', async () => {
  const events = [];
  let nested;
  const ctrl = createGracefulShutdownController({
    getStopHooks: () => [() => {
      events.push('stop');
      if (events.length === 1) nested = ctrl.exitBridgeGracefully();
    }],
    closeRuntimeDb: () => { events.push('db'); },
    saveState: () => { events.push('save'); },
    releaseLock: () => { events.push('release'); },
    exitFn: code => events.push('exit:' + code),
  });
  const first = ctrl.exitBridgeGracefully('', 1);
  await first;
  assert.equal(nested, first);
  assert.deepEqual(events, ['stop', 'db', 'save', 'release', 'exit:1']);
});

test('partial teardown can be upgraded to full exit without closing workers twice', async () => {
  const events = [];
  const ctrl = createGracefulShutdownController({
    getStopHooks: () => [() => { events.push('worker'); }],
    closeConsoleServers: async () => { await Promise.resolve(); events.push('server'); },
    closeRuntimeDb: () => { events.push('db'); },
    releaseLock: () => { events.push('release'); },
    exitFn: () => events.push('exit'),
  });
  const first = ctrl.gracefulStopAllSubsystems({ closeServers: false });
  assert.equal(first, ctrl.gracefulStopAllSubsystems({ closeServers: false }));
  await first;
  assert.deepEqual(events, ['worker', 'db']);
  await Promise.all([ctrl.exitBridgeGracefully(), ctrl.gracefulStopAllSubsystems()]);
  assert.deepEqual(events, ['worker', 'db', 'server', 'release', 'exit']);
});

test('repeated scope close waits for async disposal, late registration still frees its resource', async () => {
  const scope = createResourceScope(), gate = Promise.withResolvers();
  let released = 0;
  scope.register('workers', {}, async () => { await gate.promise; released++; });
  const first = scope.close();
  assert.equal(scope.close(), first);
  gate.resolve();
  await first;
  assert.throws(() => scope.register('workers', {}, async () => { released++; throw Error('late'); }), /已停止/);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(released, 2);
});

test('startup failure waits for both extension shutdowns even if one fails', async () => {
  const { createExtensionStopHook } = await import('../.runtime-ts/src/bridge/v5-bridge-bootstrap.js');
  const events = [], opening = Promise.withResolvers(), closing = Promise.withResolvers();
  const stop = createExtensionStopHook({
    close() { events.push('manager'); throw Error('init failed'); },
    stopWatch() { events.push('watch'); },
  }, () => opening.promise);
  const ctrl = createGracefulShutdownController({
    getStopHooks: () => [stop],
    releaseLock: () => { events.push('release'); },
    exitFn: code => events.push('exit:' + code),
  });
  const exit = ctrl.exitBridgeGracefully('', 1);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(events, ['manager', 'watch']);
  opening.resolve({ async close() { events.push('provider'); await closing.promise; } });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(events, ['manager', 'watch', 'provider']);
  closing.resolve();
  await exit;
  await stop();
  assert.deepEqual(events, ['manager', 'watch', 'provider', 'release', 'exit:1']);
});
