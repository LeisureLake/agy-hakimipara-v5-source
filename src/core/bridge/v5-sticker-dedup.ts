import { fallbackChannel } from '../runtime-error-telemetry.js';
import type { Sticker } from '../sticker-lib.js';
import crypto from 'node:crypto';
import { isBuiltinStickerEntry, isSamePlatformGroupScope } from '../sticker-lib.js';
import {
  computeImageDHashDetailed,
  computeImageDHashDetailedAsync,
  hammingDistanceHex,
} from '../sticker-ops.js';
import type { Services, Result, CollectionJob, HashedCollection } from './v5-sticker-collection-contracts.js';
const SYNC_BACKFILL_CAP = 6;
const BG_BACKFILL_CAP = 24;

function isPixelTrustedStickerHash(entry: Sticker): entry is Sticker & { dhash: string } {
  if (!entry?.dhash || !/^[0-9a-f]{16}$/i.test(String(entry.dhash))) return false;
  if (Number(entry.dhashVer) >= 2) return true;
  const ref = `${entry.url || ''} ${entry.id || ''}`;
  return /\.(?:png|gif|bmp)(?:\?|#|$)/i.test(ref);
}
type HashPatch = { source: Sticker; hashes: Pick<Sticker, 'md5' | 'dhash' | 'dhashVer'> };
function createHashWriter({ getStickerEntries, setStickerEntries, saveStickerStoreSafe }: Pick<Services, 'getStickerEntries' | 'setStickerEntries' | 'saveStickerStoreSafe'>) {
  return function writeHashes(patches: Map<string, HashPatch>) {
    if (!patches.size) return;
    let changed = false; // Image reads can overlap edits. Keep live metadata and discard results for replaced images.
    const entries = (getStickerEntries() || []).map((entry) => {
      const patch = entry && patches.get(entry.id);
      if (!patch) return entry;
      const { source, hashes } = patch;
      if (
        entry.url !== source.url ||
        entry.filePath !== source.filePath ||
        entry.md5 !== source.md5 ||
        entry.dhash !== source.dhash ||
        entry.dhashVer !== source.dhashVer
      )
        return entry;
      changed = true;
      return { ...entry, ...hashes };
    });
    if (changed) {
      setStickerEntries(entries);
      saveStickerStoreSafe();
    }
  };
}
function createMatcher(job: HashedCollection, getStickerPrivacyScope: Services['getStickerPrivacyScope']) {
  const { cfg, collectionScope, opts, key, imgMd5, rawMd5, imgDhash, rawDhash } = job;
  const shareAcrossGroups = cfg.socialV2?.sticker?.collect?.shareAcrossGroups === true;
  const isGroupScope = collectionScope.startsWith('group:') || collectionScope.startsWith('wechat:group:');
  const parsedMaxDist = Number(opts.maxDistance ?? cfg.socialV2?.sticker?.collect?.dedupMaxDistance);
  const dedupThreshold = Math.min(
    16,
    Math.max(0, Math.round(Number.isFinite(parsedMaxDist) ? parsedMaxDist : 6)),
  );
  const isEligiblePreDedupEntry = (e: Sticker) => {
    if (!e || e.disabled === true || isBuiltinStickerEntry(e)) return false;
    const esc = getStickerPrivacyScope(e);
    if (esc === collectionScope) return true;
    if (!isGroupScope && esc === 'global') return true;
    if (isGroupScope && shareAcrossGroups && (esc === 'global' || isSamePlatformGroupScope(esc, key)))
      return true;
    return false;
  };
  const matchPreDedupCandidate = (e: Sticker) => {
    const emd5 = String(e?.md5 || '')
      .trim()
      .toUpperCase();
    if (emd5 && (emd5 === imgMd5 || emd5 === rawMd5)) {
      return { entry: e, reason: 'md5_exact', distance: 0 };
    }
    if (isPixelTrustedStickerHash(e)) {
      const d1 = imgDhash ? hammingDistanceHex(imgDhash, e.dhash) : 64;
      const d2 = rawDhash && rawDhash !== imgDhash ? hammingDistanceHex(rawDhash, e.dhash) : 64;
      const dist = Math.min(d1, d2);
      if (dist <= dedupThreshold) {
        return { entry: e, reason: dist === 0 ? 'dhash_exact' : 'dhash_similar', distance: dist };
      }
    }
    return null;
  };
  return { isEligiblePreDedupEntry, matchPreDedupCandidate };
}
type MatchCandidate = ReturnType<typeof createMatcher>['matchPreDedupCandidate'];
type BackfillServices = Parameters<typeof createHashWriter>[0] & Pick<Services, 'readStickerImageBuffer'>;

function createHashBackfill(services: BackfillServices) {
  const { readStickerImageBuffer } = services;
  const writeHashes = createHashWriter(services);
  let bgBackfillRunning = false;
  if (typeof readStickerImageBuffer !== 'function') return null;
  return async function backfill(
    preCandidates: Sticker[],
    matchPreDedupCandidate: MatchCandidate,
    ffmpegPath: string | null,
  ) {
    let dupMatch: ReturnType<MatchCandidate> = null;
    const allPendingBackfill = preCandidates.filter(
      (e) => e.url && (!e.dhash || !isPixelTrustedStickerHash(e)),
    );
    const backfillTargets = allPendingBackfill.slice(0, SYNC_BACKFILL_CAP);
    const backfillOne = async (target: Sticker) => {
      const source = { ...target };
      const media = await readStickerImageBuffer(target);
      if (!media?.buffer || !Buffer.isBuffer(media.buffer)) return null;
      const bfMd5 = source.md5 || crypto.createHash('md5').update(media.buffer).digest('hex').toUpperCase();
      const bfInfo = await computeImageDHashDetailedAsync(media.buffer, {
        ffmpegPath: ffmpegPath || '',
      });
      if (!bfInfo.hash) return null;
      return {
        source,
        hashes: { md5: bfMd5, dhash: bfInfo.hash, ...(bfInfo.pixelDecoded ? { dhashVer: 2 } : {}) },
      };
    };
    if (backfillTargets.length > 0) {
      const patchById = new Map<string, HashPatch>();
      for (const target of backfillTargets) {
        try {
          const upgraded = await backfillOne(target);
          if (!upgraded) continue;
          patchById.set(target.id, upgraded);
          const hit = matchPreDedupCandidate({ ...upgraded.source, ...upgraded.hashes });
          if (hit) {
            dupMatch = hit;
            break;
          }
        } catch (cause) {
          fallbackChannel.publish('bridge.sticker-collect-and-notes:fallback:finalizeCollect.backfillOne', cause);
        }
      }
      writeHashes(patchById);
    }
    const deferredTargets = allPendingBackfill.slice(SYNC_BACKFILL_CAP, SYNC_BACKFILL_CAP + BG_BACKFILL_CAP);
    if (!dupMatch && deferredTargets.length > 0 && !bgBackfillRunning) {
      bgBackfillRunning = true;
      setImmediate(async () => {
        try {
          const bgPatches = new Map<string, HashPatch>();
          for (const item of deferredTargets) {
            try {
              const up = await backfillOne(item);
              if (up) bgPatches.set(item.id, up);
            } catch (cause) {
              fallbackChannel.publish(
                'bridge.sticker-collect-and-notes:fallback:finalizeCollect.backfillOne', cause,
              );
            }
          }
          writeHashes(bgPatches);
        } finally {
          bgBackfillRunning = false;
        }
      });
    }
    return dupMatch;
  };
}
export function createCollectionFinalizer(
  services: BackfillServices & Pick<Services,
    | 'computeImageDHashAsync' | 'computeImageDHash' | 'syncStickerLibrary'
    | 'getStickerPrivacyScope' | 'log' | 'findSticker' | 'stickerForScope'
  >,
  store: (job: HashedCollection) => Promise<Result>,
) {
  const {
    computeImageDHashAsync,
    computeImageDHash,
    syncStickerLibrary,
    getStickerEntries,
    getStickerPrivacyScope,
    log,
    findSticker,
    stickerForScope,
  } = services;
  const backfill = createHashBackfill(services);
  return async function finalizeCollect(input: CollectionJob): Promise<Result> {
    const {
      comp,
      rawBuf,
      rawMd5,
      ffmpegPath,
      opts,
      collectionScope,
      recordCollectionNotes,
      key,
      cleanRemark,
    } = input;
    const imgMd5 =
      comp.buffer === rawBuf
        ? rawMd5
        : crypto.createHash('md5').update(comp.buffer).digest('hex').toUpperCase();

    const hashDetailed = async (buf: Buffer) => {
      try {
        if (typeof computeImageDHashDetailedAsync === 'function' && !computeImageDHashAsync?.__isCustomMock) {
          return await computeImageDHashDetailedAsync(buf, { ffmpegPath: ffmpegPath || '' });
        }
        const h =
          typeof computeImageDHashAsync === 'function'
            ? (await computeImageDHashAsync(buf, { ffmpegPath: ffmpegPath || '' })) || ''
            : (typeof computeImageDHash === 'function'
                ? computeImageDHash(buf, { ffmpegPath: ffmpegPath || '' })
                : computeImageDHashDetailed(buf, { ffmpegPath: ffmpegPath || '' }).hash) || '';
        return { hash: h, pixelDecoded: Boolean(h) };
      } catch {
        return { hash: '', pixelDecoded: false };
      }
    };
    const imgHashInfo = await hashDetailed(comp.buffer);
    const imgDhash = imgHashInfo.hash;
    const rawHashInfo = comp.buffer === rawBuf ? imgHashInfo : await hashDetailed(rawBuf);
    const rawDhash = rawHashInfo.hash;
    const job = { ...input, imgMd5, imgHashInfo, imgDhash, rawDhash }; // ── 前置查重（拦截 QQ add_custom_face 重复上传与跨压缩格式撞车） ──
    if (opts.forceDuplicate !== true) {
      if (typeof syncStickerLibrary === 'function') {
        await syncStickerLibrary(false).catch(() => null);
      }
      const { isEligiblePreDedupEntry, matchPreDedupCandidate } = createMatcher(job, getStickerPrivacyScope);
      const preCandidates = (getStickerEntries() || []).filter(isEligiblePreDedupEntry);
      let dupMatch = null;
      for (const cand of preCandidates) {
        dupMatch = matchPreDedupCandidate(cand);
        if (dupMatch) break;
      }
      if (!dupMatch && backfill) {
        const hit = await backfill(preCandidates, matchPreDedupCandidate, ffmpegPath);
        if (hit) {
          const current = findSticker(getStickerEntries(), hit.entry.id);
          if (current && isEligiblePreDedupEntry(current)) dupMatch = matchPreDedupCandidate(current);
        }
      }
      opts.checkLearning?.();
      if (dupMatch?.entry?.id) {
        const dupId = dupMatch.entry.id;
        const dupScope = getStickerPrivacyScope(dupMatch.entry);
        if (dupScope === collectionScope || (!dupMatch.entry.localNote && !dupMatch.entry.desc)) {
          recordCollectionNotes(dupId);
        }
        log(
          `[sticker] 前置查重命中已有库存 ${dupId} (${dupMatch.reason}, dist=${dupMatch.distance})，跳过重复上传收藏`,
        );
        const latestDup = findSticker(getStickerEntries(), dupId) || dupMatch.entry;
        return {
          emojiId: dupId,
          entry: stickerForScope(latestDup, key),
          remark: cleanRemark,
          compressed: Boolean(comp.compressed),
          compressNote: comp.note || '',
          via: 'dedup_existing',
          deduplicated: true,
          duplicateOf: dupId,
          matchReason: dupMatch.reason,
          matchDistance: dupMatch.distance,
        };
      }
    }
    return store(job);
  };
}
