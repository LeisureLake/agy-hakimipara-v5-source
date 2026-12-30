import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { createTurnWatcher } from '../.runtime-ts/src/v5/client-turn-poll.js';

function setup(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'poll85-'));
  const profile = path.join(home, '.gemini', 'users', 'secondary', '.gemini');
  function create(root) {
    const dir = path.join(root, 'antigravity', 'brain', 'own', '.system_generated', 'logs');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'transcript.jsonl'), '{}\n');
    return dir;
  }
  const handles = new Map();
  t.mock.method(fs, 'watch', (name, _opts, listener) => {
    const w = new EventEmitter();
    w.on('change', listener);
    w.close = () => { handles.delete(name); w.emit('close'); };
    handles.set(name, w);
    return w;
  });
  const probes = [];
  for (const key of ['existsSync', 'statSync', 'readdirSync']) {
    const original = fs[key];
    t.mock.method(fs, key, (...args) => { probes.push(key); return original(...args); });
  }
  const start = () => createTurnWatcher('own', home);
  t.after(() => {
    fs.rmSync(home, { recursive: true, force: true });
    assert.equal(handles.size, 0);
  });
  return { home, profile, handles, probes, create, start };
}

test('runtime watcher registers existing logs off the synchronous path, then wakes for live appends', async t => {
  const f = setup(t);
  const dir = f.create(f.profile);
  f.probes.length = 0;
  const w = f.start();
  try {
    assert.deepEqual(f.probes, []);
    assert.equal(await w.wait(1500), 'fs_event');
    assert.ok(f.handles.has(dir));
    const waiting = w.wait(1000);
    f.handles.get(dir).emit('change', 'change', 'transcript.jsonl');
    assert.equal(await waiting, 'fs_event');
    assert.deepEqual(f.probes, []);
  } finally { w.close(); }
});

test('a slow directory scan is single flight, never blocks RPC wake and cannot attach after close', async t => {
  const f = setup(t);
  f.create(f.profile);
  const gate = Promise.withResolvers();
  const probes = t.mock.method(fs.promises, 'access');
  const original = fs.promises.readdir;
  let scans = 0;
  t.mock.method(fs.promises, 'readdir', async (...args) => {
    if (path.basename(args[0]) === 'users') { scans++; await gate.promise; }
    return original(...args);
  });
  const w = f.start();
  try {
    const waiting = w.wait(500);
    w.wakeForRpc();
    assert.equal(await waiting, 'rpc');
    assert.equal(await w.wait(10), 'timeout');
    assert.equal(scans, 1);
    assert.equal(f.handles.size, 0);
  } finally {
    w.close();
    gate.resolve();
    await delay(30);
  }
  assert.equal(f.handles.size, 0);
  assert.equal(await w.wait(20), 'closed');
  assert.equal(probes.mock.callCount(), 0);
});

test('a profile created during a live turn is discovered without restarting the watcher', async t => {
  const f = setup(t);
  const w = f.start();
  try {
    assert.equal(await w.wait(60), 'timeout');
    const dir = f.create(f.profile);
    for (let i = 0; i < 20 && !f.handles.has(dir); i++) await w.wait(60);
    assert.ok(f.handles.has(dir));
    for (const name of f.handles.keys()) assert.ok(name.includes(path.sep + 'own' + path.sep));
  } finally { w.close(); }
});

test('simultaneous conversations share only the pending profile scan and mount their own files', async t => {
  const f = setup(t);
  const dir = f.create(f.profile);
  const peer = dir.replace(path.sep + 'own' + path.sep, path.sep + 'peer' + path.sep);
  fs.mkdirSync(peer, {recursive: true});
  fs.writeFileSync(path.join(peer, 'transcript.jsonl'), '{}\n');
  const scans = t.mock.method(fs.promises, 'readdir');
  const one = f.start();
  const two = createTurnWatcher('peer', f.home);
  try {
    assert.deepEqual(await Promise.all([one.wait(1000), two.wait(1000)]), ['fs_event', 'fs_event']);
    assert.equal(scans.mock.calls.filter(c => path.basename(c.arguments[0]) === 'users').length, 1);
    assert.ok(f.handles.has(peer));
    one.close();
    assert.ok(f.handles.has(peer));
    assert.equal(f.handles.has(dir), false);
    const again = f.start();
    try {
      assert.equal(await again.wait(1000), 'fs_event');
      assert.equal(scans.mock.calls.filter(c => path.basename(c.arguments[0]) === 'users').length, 2);
    } finally { again.close(); }
  } finally { one.close(); two.close(); }
});
