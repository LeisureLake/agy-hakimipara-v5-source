import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
type Entry = {
  id: string;
  url: string;
  localNote: string;
  source: string;
  pack: string;
  tags?: string[];
  useCount?: number;
  dhash?: string;
  disabled?: boolean;
  collectedScope?: string;
};
const open = (name: string) => import(pathToFileURL(path.resolve('.runtime-ts/src', name + '.js')).href);
const lib = await open('sticker-lib');
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO9eF+8AAAAASUVORK5CYII=',
  'base64',
);
const key = 'qq:private:1010010';
const mod = await open('bridge/sticker-collect-and-notes');
async function race(count: number, patch: Partial<Entry> = {}) {
  let entries: Entry[] = Array.from({ length: count }, (_, i) => ({
    id: 'test-' + i,
    url: 'https://fixture.invalid/sample' + i + '.png',
    localNote: 'old',
    source: 'qq',
    pack: 'qq',
  }));
  const updateId = entries[count - 1]!.id;
  let reads = 0,
    uploads = 0;
  const collector = mod.createStickerCollectAndNotesRuntime({
    ...lib,
    getCfg: () => ({}),
    getBot: () => ({
      isConnected: true,
      async request() {
        uploads++;
        return { status: 'ok', retcode: 0, data: { emoji_id: 'new_emoji' } };
      },
    }),
    getStickerEntries: () => entries,
    setStickerEntries: (list: Entry[]) => (entries = list),
    getVisibleStickerEntries: (list: Entry[]) => list,
    syncStickerLibrary: async () => ({ entries }),
    saveStickerStoreSafe: () => {},
    canonicalV2Key: (s: string) => s,
    captureSendGuard: () => () => {},
    getSocialV2State: () => ({ recentMessages: [{ seq: 1, media: [{ kind: 'image' }] }] }),
    fetchOneBotImage: async () => ({ buffer: png }),
    compressImageForSticker: async (buffer: Buffer) => ({ ok: true, buffer }),
    log: () => {},
    readStickerImageBuffer: async (entry: Entry) => {
      reads++;
      if (entry.id !== updateId) return null;
      entries = entries.map((e) =>
        e.id === updateId ? { ...e, localNote: 'edited', tags: ['new-tag'], useCount: 147, ...patch } : e,
      );
      return { buffer: png };
    },
  });
  const result = await collector.collectStickerV2(key, { seq: 1 });
  for (let i = 0; count > 1 && i < 200 && !entries.find((e) => e.id === updateId)!.dhash; i++)
    await new Promise((r) => setTimeout(r, 10));
  const e = entries.find((e) => e.id === updateId)!;
  return {
    reads,
    uploads,
    via: result.via,
    note: e.localNote,
    tags: e.tags,
    useCount: e.useCount,
    hash: e.dhash,
  };
}

for (const count of [1, 7]) {
  const result = await race(count);
  assert.equal(result.reads, count);
  assert.equal(result.note, 'edited');
  assert.deepEqual(result.tags, ['new-tag']);
  assert.equal(result.useCount, 147);
  assert.ok(result.hash);
  assert.equal(result.uploads, count === 1 ? 0 : 1);
}
for (const patch of [
  { disabled: true },
  { url: 'https://fixture.invalid/changed.png' },
  { collectedScope: 'group:22222' },
]) {
  const result = await race(1, patch);
  assert.equal(result.via, 'qq_official');
  if (patch.url) assert.equal(result.hash, undefined);
}
console.log(
  'Five sticker backfill checks passed: inline edits, deferred edits, disabled, replaced, scope change',
);
