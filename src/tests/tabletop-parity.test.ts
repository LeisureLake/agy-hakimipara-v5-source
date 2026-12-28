import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
type Sheets = typeof import('../core/trpg/store-and-sheets.js');
const sheets = (root: string): Promise<Sheets> =>
  import(pathToFileURL(resolve(root, 'src/trpg/store-and-sheets.js')).href);
const key = 'group:123456',
  user = '12345678';
const options = { rollDiceExpression: () => ({ total: 1 }) };
for (const [a, b] of [
  ['compat', '.runtime'],
  ['.runtime', 'compat'],
] as const) {
  test(
    a +
      ' → ' +
      b +
      ' → ' +
      a +
      ' preserves active games, spell slots, character bindings and campaign logs',
    async (t) => {
      const dir = mkdtempSync(join(tmpdir(), 'trpg-rollback-'));
      t.after(() => rmSync(dir, { recursive: true, force: true }));
      const old = await sheets(a),
        next = await sheets(b);
      const start = old.createTrpgStoreWithDeps(dir, options);
      const input = { sessionKey: key, userId: user, senderName: '安', config: { enabled: true } };
      start.createOrUpdatePcCard(
        user,
        '棋手',
        { hp: 12, maxhp: 16, thp: 4 },
        { bindSessionKey: key, macros: { 攻击: '1d20+1' } },
      );
      start.setSpellSlotLevel(key, user, 1, 2, 3);
      start.addTeamMember(key, { userId: user, name: input.senderName });
      start.setInitiative(key, input.senderName, 17);
      const log = start.logs.createAndStartLog(key, '团录', 1700000000000);
      start.logs.recordLine(key, { sender: '安', userId: user, text: '开始调查', nowMs: 1700000000123 });
      start.tabletop.handleIncomingMessage({ ...input, text: '.数字炸弹 50' });
      const before = start.tabletop.getTable(key);
      assert.equal(before?.gameType, 'number_bomb');
      start.tabletop.close();
      const update = next.createTrpgStoreWithDeps(dir, options);
      try {
        assert.deepEqual(update.getSheet(key, user), start.getSheet(key, user));
        assert.deepEqual(update.listTeamMembers(key), start.listTeamMembers(key));
        assert.deepEqual(update.listInitiative(key), start.listInitiative(key));
        assert.deepEqual(update.tabletop.getTable(key)?.players, before?.players);
        assert.equal(update.logs.readLogEntries(log.id).length, 1);
        update.logs.recordLine(key, {
          sender: '安',
          userId: user,
          text: '第二回合',
          nowMs: 1700000000223,
        });
        update.tabletop.handleIncomingMessage({
          ...input,
          userId: '88888888',
          senderName: '云',
          text: '.上桌',
        });
        update.adjustAttr(key, user, 'hp', '-6');
        update.setSpellSlotLevel(key, user, 1, 1, 3);
      } finally {
        update.tabletop.close();
      }
      const rollback = old.createTrpgStoreWithDeps(dir, options);
      try {
        assert.deepEqual(rollback.getSheet(key, user), update.getSheet(key, user));
        assert.equal(rollback.getSheet(key, user)?.attrs.hp, 10);
        assert.equal(rollback.getSpellSlots(key, user)[1]?.cur, 1);
        assert.equal(rollback.tabletop.getTable(key)?.playerCount, 2);
        assert.equal(rollback.logs.readLogEntries(log.id).length, 2);
        for (const format of ['txt', 'html', 'json'])
          assert.deepEqual(
            rollback.logs.exportLog(log.id, { format }),
            update.logs.exportLog(log.id, { format }),
          );
      } finally {
        rollback.tabletop.close();
      }
    },
  );
}
