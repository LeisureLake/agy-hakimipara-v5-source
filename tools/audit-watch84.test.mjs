import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import { join } from 'node:path';
import { createTranscriptFileWatcher } from '../.runtime-ts/src/client-ls/transcript-and-trajectory.js';

function fixture(t, early) {
  const home = fs.mkdtempSync(join(os.tmpdir(), 'watch84-'));
  const parent = join(home, '.gemini', 'antigravity', 'brain', 'conv', '.system_generated');
  const logs = join(parent, 'logs');
  const file = join(logs, 'transcript.jsonl');
  function create() {
    fs.mkdirSync(logs, { recursive: true });
    fs.writeFileSync(file, '{}\n');
  }
  fs.mkdirSync(parent, { recursive: true });
  if (early) create();
  const handles = new Map();
  t.mock.method(fs, 'watch', (target, _opts, change) => {
    const handle = new EventEmitter();
    handle.on('change', change);
    handle.close = () => { handles.delete(target); handle.emit('close'); };
    handles.set(target, handle);
    return handle;
  });
  const watcher = createTranscriptFileWatcher('conv', home);
  t.after(() => {
    watcher.close();
    fs.rmSync(home, { recursive: true, force: true });
    assert.equal(handles.size, 0);
  });
  return { logs, file, handles, watcher, create };
}

test('a stream of known transcript changes wakes readers without probing alternate directories', async t => {
  const { logs, handles, watcher } = fixture(t, true);
  const exists = t.mock.method(fs, 'existsSync');
  const directory = handles.get(logs);
  for (let i = 0; i < 128; i++) {
    directory.emit('change', 'change', 'transcript.jsonl');
    assert.equal(await watcher.wait(50), 'fs_event');
  }
  assert.equal(exists.mock.callCount(), 0);
});

test('a missed directory notification still wakes a pending parent watcher on the first file', async t => {
  const { watcher, create, handles, file } = fixture(t, false);
  const time = Date.now();
  t.mock.method(Date, 'now', () => time + 501);
  create();
  assert.equal(await watcher.wait(25), 'fs_event');
  assert.ok(handles.has(file));
  assert.equal(await watcher.wait(5), 'timeout');
});

test('a rotated transcript is reattached and late notifications from the old handle are ignored', async t => {
  const { file, handles, watcher } = fixture(t, true);
  const old = handles.get(file);
  old.emit('change', 'rename', 'transcript.jsonl');
  assert.equal(await watcher.wait(30), 'fs_event');
  assert.notEqual(handles.get(file), old);
  old.emit('change', 'change', 'transcript.jsonl');
  assert.equal(await watcher.wait(5), 'timeout');
  const wait = watcher.wait(100);
  handles.get(file).emit('change', 'change', 'transcript.jsonl');
  assert.equal(await wait, 'fs_event');
});
