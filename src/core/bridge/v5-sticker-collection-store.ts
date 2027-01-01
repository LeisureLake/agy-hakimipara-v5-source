import crypto from 'node:crypto';
import type { Services, Result, HashedCollection } from './v5-sticker-collection-contracts.js';
type Stamp = (targetId: string) => void;
// The platform or local importer has committed. Preserve the scope, never retry the write.
function canContinueLearning(job: HashedCollection) {
  try {
    job.opts.checkLearning?.();
    job.assertSendAllowed();
    return true;
  } catch {
    return false;
  }
}
function finishCollection(
  job: HashedCollection, emojiId: string, via: string,
  { findSticker, getStickerEntries, stickerForScope }: Pick<Services, 'findSticker' | 'getStickerEntries' | 'stickerForScope'>,
  allowed = true,
): Result {
  const receipt = {
    emojiId, via, compressed: Boolean(job.comp.compressed), compressNote: job.comp.note || '',
  };
  if (!allowed || !canContinueLearning(job)) {
    return { ...receipt, learningSkipped: true, remark: '', entry: null };
  }
  job.recordCollectionNotes(emojiId);
  const entry = findSticker(getStickerEntries(), emojiId);
  return { ...receipt, entry: stickerForScope(entry, job.key), remark: job.cleanRemark };
}
function createOfficialWriter(services: Pick<Services,
  | 'getStickerEntries' | 'findSticker' | 'normalizeStickerEntry' | 'setStickerEntries'
  | 'saveStickerStoreSafe' | 'syncStickerLibrary' | 'stickerForScope'
>) {
  const {
    getStickerEntries,
    findSticker,
    normalizeStickerEntry,
    setStickerEntries,
    saveStickerStoreSafe,
    syncStickerLibrary,
  } = services;
  return async function commitOfficial(
    job: HashedCollection,
    emojiId: string,
    stampCollectedScope: Stamp,
  ): Promise<Result> {
    const {
      imgMd5,
      imgDhash,
      imgHashInfo,
      collectionScope,
    } = job;
    const currentEntries = getStickerEntries();
    const existingEntry = findSticker(currentEntries, emojiId);
    if (!existingEntry) {
      const seeded = normalizeStickerEntry({
        id: emojiId,
        resId: emojiId,
        md5: imgMd5,
        ...(imgDhash ? { dhash: imgDhash } : {}),
        ...(imgDhash && imgHashInfo.pixelDecoded ? { dhashVer: 2 } : {}),
        source: 'qq',
        pack: 'qq',
        pendingSync: true,
        noteScope: collectionScope !== 'global' ? collectionScope : 'global',
        ...(collectionScope !== 'global' ? { collectedScope: collectionScope } : {}),
      });
      if (seeded) {
        setStickerEntries([...currentEntries, seeded]);
        saveStickerStoreSafe();
      }
    } else {
      setStickerEntries(
        currentEntries.map((e) =>
          e && e.id === existingEntry.id
            ? {
                ...e,
                md5: e.md5 || imgMd5,
                ...(imgDhash && (!e.dhash || Number(e.dhashVer) < 2)
                  ? { dhash: imgDhash, ...(imgHashInfo.pixelDecoded ? { dhashVer: 2 } : {}) }
                  : {}),
                pendingSync: true,
                ...(collectionScope !== 'global' && !e.collectedScope
                  ? { collectedScope: collectionScope }
                  : {}),
                ...(collectionScope !== 'global' && (!e.noteScope || e.noteScope === 'global')
                  ? { noteScope: collectionScope }
                  : {}),
              }
            : e,
        ),
      );
      saveStickerStoreSafe();
    }
    stampCollectedScope(emojiId);
    const allowed = canContinueLearning(job);
    if (allowed) {
      await syncStickerLibrary(true, { afterMutation: true });
      stampCollectedScope(emojiId);
    }
    return finishCollection(job, emojiId, 'qq_official', services, allowed);
  };
}
function createLocalWriter(services: Pick<Services,
  | 'log' | 'getStickerEntries' | 'getStickerPrivacyScope' | 'USER_STICKERS_DIR'
  | 'importStickerBatchAsync' | 'importStickerBatch' | 'findSticker' | 'setStickerEntries'
  | 'mergeLocalStickersIntoLibrary' | 'saveStickerStoreSafe' | 'stickerForScope'
>) {
  const {
    log,
    getStickerEntries,
    getStickerPrivacyScope,
    USER_STICKERS_DIR,
    importStickerBatchAsync,
    importStickerBatch,
    findSticker,
    setStickerEntries,
    mergeLocalStickersIntoLibrary,
    saveStickerStoreSafe,
  } = services;
  return async function commitLocal(
    job: HashedCollection,
    officialErrMsg: string,
    stampCollectedScope: Stamp,
  ): Promise<Result> {
    const { comp, collectionScope, ffmpegPath } = job;
    if (officialErrMsg) {
      log(`[sticker] add_custom_face 未入库（${officialErrMsg}），自动降级保存到本地 collected 表情包`);
    }
    const imgSha1 = crypto.createHash('sha1').update(comp.buffer).digest('hex').slice(0, 12);
    const scopeTag =
      collectionScope !== 'global'
        ? `${crypto.createHash('sha1').update(collectionScope).digest('hex').slice(0, 8)}_`
        : '';
    const neutralStem = `collected_${scopeTag}${imgSha1}`;
    const currentEntries = getStickerEntries();
    const dedupPool =
      collectionScope !== 'global'
        ? currentEntries.filter((e) => e && getStickerPrivacyScope(e) === collectionScope)
        : currentEntries.filter((e) => e && getStickerPrivacyScope(e) === 'global');
    const batchArgs = {
      files: [{ name: `${neutralStem}${comp.ext || '.png'}`, buffer: comp.buffer }],
      pack: 'collected',
      userStickersDir: USER_STICKERS_DIR,
      existingEntries: dedupPool,
      ffmpegPath: ffmpegPath || '',
    };
    const batchRes =
      typeof importStickerBatchAsync === 'function'
        ? await importStickerBatchAsync(batchArgs)
        : importStickerBatch(batchArgs);
    let localId = batchRes.imported?.[0]?.id || '';
    if (!localId && batchRes.skipped?.[0]?.reason === 'duplicate' && batchRes.skipped?.[0]?.duplicateOf) {
      const dupEntry = findSticker(dedupPool, String(batchRes.skipped[0].duplicateOf));
      if (dupEntry) localId = dupEntry.id;
    }
    if (!localId) {
      const reason = batchRes.skipped?.[0]?.reason || 'unknown';
      throw new Error(
        `收藏到本地表情库失败（reason=${reason}${officialErrMsg ? `；QQ端=${officialErrMsg}` : ''}）`,
      );
    }
    setStickerEntries(mergeLocalStickersIntoLibrary(getStickerEntries()));
    stampCollectedScope(localId);
    saveStickerStoreSafe();
    return finishCollection(job, localId, 'local_pack', services);
  };
}
export function createCollectionStore(services: Pick<Services,
  | 'normalizeNoteScope' | 'getStickerEntries' | 'findSticker' | 'setStickerEntries' | 'saveStickerStoreSafe'
  | 'getStickerPrivacyScope' | 'shouldForkScopedSticker' | 'noteScopeVisible' | 'syncStickerLibrary' | 'normalizeStickerEntry'
  | 'stickerForScope' | 'log' | 'USER_STICKERS_DIR' | 'importStickerBatchAsync' | 'importStickerBatch'
  | 'mergeLocalStickersIntoLibrary'
>) {
  const {
    normalizeNoteScope,
    getStickerEntries,
    findSticker,
    setStickerEntries,
    saveStickerStoreSafe,
    getStickerPrivacyScope,
    shouldForkScopedSticker,
    noteScopeVisible,
  } = services;
  const commitOfficial = createOfficialWriter(services);
  const commitLocal = createLocalWriter(services);
  return async function storeCollection(job: HashedCollection): Promise<Result> {
    const { bot, cfg, comp, key, collectionScope } = job;
    let emojiId = '';
    let officialErrMsg = '';
    job.opts.checkLearning?.();
    const canTryOfficial = Boolean(bot?.isConnected || cfg.onebot?.httpUrl);
    if (canTryOfficial) {
      try {
        const file = 'base64://' + comp.buffer.toString('base64');
        const addRes = await bot.request('add_custom_face', { file });
        if (addRes && addRes.status === 'ok' && addRes.retcode === 0 && addRes.data?.emoji_id) {
          emojiId = String(addRes.data.emoji_id);
        } else {
          officialErrMsg = String(addRes?.wording || addRes?.retcode || 'empty emoji_id');
        }
      } catch (err) {
        officialErrMsg = String((err as { message?: unknown } | null)?.message ?? err);
      }
    }

    const stampCollectedScope = (targetId: string) => {
      if (!key || !targetId) return;
      const scope = normalizeNoteScope(key);
      if (!scope || scope === 'global') return;
      const currentEntries = getStickerEntries();
      const hit = findSticker(currentEntries, targetId);
      if (hit && !hit.collectedScope) {
        setStickerEntries(
          currentEntries.map((e) => (e && e.id === hit.id ? { ...e, collectedScope: scope } : e)),
        );
        saveStickerStoreSafe();
      }
    };

    if (emojiId && collectionScope !== 'global') {
      const existingSameId = findSticker(getStickerEntries(), emojiId);
      if (existingSameId) {
        const existingScope = getStickerPrivacyScope(existingSameId);
        const forkNeeded =
          typeof shouldForkScopedSticker === 'function'
            ? shouldForkScopedSticker(existingScope, key)
            : existingScope === 'global' || !noteScopeVisible(existingScope, key);
        if (forkNeeded) {
          officialErrMsg =
            existingScope === 'global'
              ? `emoji_id ${emojiId} 为既有全局收藏，本会话改为独立保存私有副本`
              : `emoji_id ${emojiId} 已属于其他会话`;
          emojiId = '';
        }
      }
    }
    if (emojiId) return commitOfficial(job, emojiId, stampCollectedScope);
    job.opts.checkLearning?.();
    return commitLocal(job, officialErrMsg, stampCollectedScope);
  };
}
