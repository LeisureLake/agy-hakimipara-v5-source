type Media = Record<string, unknown>;
export type MediaRecord = { media: Record<string, string>; until: number };
type ForwardSources = {
  seenForwardIds: Map<string, Set<string>>;
  forwardMediaRefs: Map<string, Map<string, MediaRecord>>;
  sanitizeForwardId(id: unknown): string;
  canonicalV2Key(key: string): string | null;
};
export function createForwardCache({
  sanitizeForwardId,
  seenForwardIds,
  canonicalV2Key,
  forwardMediaRefs,
}: Pick<ForwardSources, 'sanitizeForwardId' | 'seenForwardIds' | 'canonicalV2Key' | 'forwardMediaRefs'>) {
  const FORWARD_MEDIA_TTL_MS = 10 * 60 * 1000;
  const MAX_FORWARD_MEDIA_REFS = 1000;

  function rememberSeenForwardIds(key: string, forwardIds: unknown[]) {
    const safeForwardIds = (Array.isArray(forwardIds) ? forwardIds : []).map(sanitizeForwardId).filter(Boolean);
    if (!safeForwardIds.length || !key) return safeForwardIds;
    let set = seenForwardIds.get(key);
    if (!set) {
      set = new Set();
      seenForwardIds.set(key, set);
    }
    for (const fid of safeForwardIds) set.add(fid);
    if (set.size > 1000) {
      for (const old of set) {
        set.delete(old);
        if (set.size <= 1000) break;
      }
    }
    return safeForwardIds;
  }

  const ALLOWED_FORWARD_MEDIA_KINDS = new Set(['image', 'face', 'sticker', 'video', 'audio']);
  function normalizeForwardMediaKind(rawKind: unknown) {
    const k = String(rawKind ?? '')
      .trim()
      .toLowerCase();
    return ALLOWED_FORWARD_MEDIA_KINDS.has(k) ? k : 'image';
  }

  function forwardMediaKey(item: Media) {
    if (!item || typeof item !== 'object') return '';
    const kind = normalizeForwardMediaKind(item.kind);
    const values = ['file', 'url', 'faceId', 'fileId'].map((name) => (item[name] == null ? '' : String(item[name])));
    if (!values.some(Boolean)) return '';
    if (values.some((v) => v.length > 8192)) return '';
    return JSON.stringify([kind, ...values]);
  }

  function rememberForwardMedia(key: string, messages: { media?: Media[] }[]) {
    const canonical = canonicalV2Key(key);
    if (!canonical) return;
    const now = Date.now();
    for (const [owner, refs] of forwardMediaRefs) {
      for (const [ref, record] of refs) if (record.until <= now) refs.delete(ref);
      if (!refs.size) forwardMediaRefs.delete(owner);
    }
    const refs = forwardMediaRefs.get(canonical) ?? new Map<string, MediaRecord>();
    for (const message of Array.isArray(messages) ? messages : []) {
      for (const item of message?.media ?? []) {
        const ref = forwardMediaKey(item);
        if (!ref) continue;
        const media: Record<string, string> = { kind: normalizeForwardMediaKind(item.kind) };
        for (const name of ['file', 'url', 'faceId', 'fileId', 'emojiId', 'summary']) {
          if (item[name] != null && String(item[name]) !== '') media[name] = String(item[name]);
        }
        refs.set(ref, { media, until: now + FORWARD_MEDIA_TTL_MS });
      }
    }
    while (refs.size > MAX_FORWARD_MEDIA_REFS) refs.delete(refs.keys().next().value!);
    forwardMediaRefs.set(canonical, refs);
  }

  return { rememberSeenForwardIds, forwardMediaKey, rememberForwardMedia };
}
