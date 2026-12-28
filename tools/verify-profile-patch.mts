import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';

const runtime = (file: string) => import(pathToFileURL(path.resolve('.runtime-ts/src', file)).href);
const { createSqliteMemoryEngine } = await runtime('memory-sqlite.js');
const { createMemoryV2Routes } = await runtime('routes/memory-v2.js');
const stateDir = mkdtempSync(path.join(tmpdir(), 'profile-patch-'));
const sqliteMemory = createSqliteMemoryEngine({ stateDir });
try {
  const handle = createMemoryV2Routes({ sqliteMemory, getCfg: () => ({}) });
  const db = new DatabaseSync(sqliteMemory.dbPath, { readOnly: true });
  try {
    const select = db.prepare('SELECT nickname, summary FROM member_profiles WHERE group_id=? AND user_id=?');
    const key = { groupId: '200001', userId: '300001' };
    async function update(patch: { nickname?: string; summary?: string }, nickname: string, summary: string) {
      const replies: unknown[] = [];
      const handled = await handle(
        { method: 'POST', headers: {} },
        {},
        new URL('http://localhost/api/memory-v2/profile'),
        {
          readBody: async () => ({ ...key, ...patch }),
          sendJson: (data: unknown, status: number) => replies.push({ data, status }),
        },
      );
      assert.equal(handled, true);
      assert.deepEqual(replies, [{ data: { ok: true }, status: 200 }]);
      assert.deepEqual({ ...select.get(key.groupId, key.userId) }, { nickname, summary });
    }
    await update({ nickname: 'first', summary: ' retained ' }, 'first', 'retained');
    await update({ nickname: 'second' }, 'second', 'retained');
    await update({ summary: '' }, 'second', '');
    console.log('SQLite profile patch: create, retain omitted summary, clear explicit empty summary passed');
  } finally {
    db.close();
  }
} finally {
  sqliteMemory.close();
  rmSync(stateDir, { recursive: true, force: true });
}
