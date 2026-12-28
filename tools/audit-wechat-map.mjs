// node --test tools/audit-wechat-map.mjs after npm run build:standalone.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { WeChatIdMap } from '../.runtime-ts/sidecars/wechat-bridge/v5-protocol.mjs';

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hakimi-map-audit-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 }));
  const file = path.join(root, 'map.json');
  fs.writeFileSync(
    file,
    JSON.stringify({
      addon: { v: 2 },
      entries: {
        'p:first': { id: 800000005, name: 'original', key: 'first', is_group: false, extra: 'preserved' },
      },
    }),
  );
  const idMap = new WeChatIdMap(file);
  const rename = fs.renameSync;
  const attempts = [];
  const failures = [];
  t.mock.method(fs, 'renameSync', (from, to) => {
    if (to === file) {
      attempts.push(from);
      if (failures.length) {
        const code = failures.shift();
        throw Object.assign(Error('simulated ' + code), { code });
      }
    }
    return rename(from, to);
  });
  return {
    idMap,
    file,
    attempts,
    failures,
    verifyClean: () => assert.deepEqual(fs.readdirSync(root), ['map.json']),
  };
}

for (const code of ['EPERM', 'EBUSY', 'EACCES']) {
  test('single atomic replacement after temporary ' + code, (t) => {
    const { idMap, file, attempts, failures, verifyClean } = fixture(t);
    failures.push(code, code);
    const group = idMap.toNumeric('first', 'group', { isGroup: true });
    assert.equal(attempts.length, 3);
    assert.equal(new Set(attempts).size, 1);
    const saved = new WeChatIdMap(file);
    assert.deepEqual(saved.fromNumeric(group), idMap.fromNumeric(group));
    assert.equal(saved.nextGroup, group + 1);
    assert.equal(saved.fromNumeric(800000005).name, 'original');
    assert.equal(saved.fromNumeric(800000005).extra, 'preserved');
    assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')).addon, { v: 2 });
    verifyClean();
  });
}

for (const [code, max] of [
  ['EPERM', 5],
  ['ENOSPC', 1],
  ['EINVAL', 1],
]) {
  for (const action of ['update', 'friend', 'group']) {
    test(action + ' persist failure ' + code + ' keeps identity and permits a clean retry', (t) => {
      const { idMap, file, attempts, failures, verifyClean } = fixture(t);
      const bytes = fs.readFileSync(file);
      const snapshot = () =>
        structuredClone({
          friends: idMap.listFriends(),
          groups: idMap.listGroups(),
          counters: [idMap.nextFriend, idMap.nextGroup],
          byId: idMap.byId,
          byKey: idMap.byKey,
        });
      const before = snapshot();
      const expected = action === 'update' ? 800000005 : action === 'group' ? idMap.nextGroup : idMap.nextFriend;
      const save = () =>
        idMap.toNumeric(action === 'update' ? 'first' : 'added', 'updated', {
          accountId: 'local-fixture',
          windowId: 'test-window',
          isGroup: action === 'group',
        });
      failures.push(...Array(8).fill(code));
      assert.throws(save, { code });
      assert.equal(attempts.length, max);
      assert.deepEqual(snapshot(), before);
      assert.deepEqual(fs.readFileSync(file), bytes);
      verifyClean();
      failures.length = 0;
      assert.equal(save(), expected);
      assert.equal(attempts.length, max + 1);
      const saved = new WeChatIdMap(file);
      assert.equal(saved.fromNumeric(expected).name, 'updated');
      assert.deepEqual(saved.fromNumeric(expected), idMap.fromNumeric(expected));
      assert.equal(saved.nextFriend, idMap.nextFriend);
      assert.equal(saved.nextGroup, idMap.nextGroup);
      verifyClean();
    });
  }
}
