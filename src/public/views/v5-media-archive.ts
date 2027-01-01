// #396 · settings use independent patches. Archive consent never defaults to enabled.
namespace StudioMedia138 {
  type Fields = Record<string, number | boolean>;
  type Config = { sticker?: { collect?: Fields }; media?: { generatedImageArchive?: Fields } & Record<string, unknown> };
  type Stats = { count?: number; totalBytes?: number; lastCleanupAt?: number; retentionDays?: number };
  type Response = Stats & { ok?: boolean; error?: string; config?: Config; stats?: Stats; removed?: number; removedOrphans?: number; freedBytes?: number };
  const configUrl = '/api/socialV2/config';
  const archiveUrl = '/api/socialV2/generated-image-archive/';
  const unit = 1048576;
  const byId = (id: string) => document.getElementById(id);
  const input = (id: string) => byId(id) as HTMLInputElement;
  const archive = 'studioGenArchive', sticker = 'stickerCollect', media = 'v2Media';
  const exact = new Map<string, { display: string; bytes: number }>();
  let revision = 0, statusRevision = 0, busy = false, loaded = false, dirty = false;

  function message(id: string, text: string) {
    const el = byId(id);
    if (el) el.textContent = text;
  }
  function lock(value: boolean) {
    for (const id of ['studioGenArchiveSaveBtn','studioGenArchivePruneBtn','stickerCollectQualitySaveBtn','v2MediaLimitsSaveBtn']) {
      const button = byId(id) as HTMLButtonElement | null;
      if (button) button.disabled = value;
    }
    for (const el of controls()) el.disabled = value;
  }
  function controls() {
    return Array.from(document.querySelectorAll<HTMLInputElement>('#studioGenImgArchiveDetails input,#stickerCollectQualityBox input,#section-media-limits input'));
  }
  function fill(id: string, n: unknown, fallback: number, bytes = false) {
    const el = input(id);
    if (!el) return;
    const value = Number(n) > 0 ? Number(n) : fallback;
    el.value = bytes ? String(Number((value / unit).toFixed(4))) : String(value);
    if (bytes) exact.set(id, { display: el.value, bytes: value });
  }
  function read(id: string, bytes = false) {
    const el = input(id), previous = exact.get(id);
    if (previous && el.value === previous.display) return previous.bytes;
    const n = el.valueAsNumber;
    if (!Number.isFinite(n) || n < Number(el.min) || n > Number(el.max) || (!bytes && !Number.isInteger(n))) {
      throw new Error('请输入允许范围内的数值（' + el.min + ' 至 ' + el.max + '）');
    }
    return bytes ? Math.round(n * unit) : n;
  }
  function render(group: string, fields: Record<string, unknown>) {
    if (group === archive) {
      const box = input(archive + 'Enabled');
      if (box) box.checked = fields.enabled === true;
      fill(archive + 'Days', fields.retentionDays, 30);
      fill(archive + 'IntervalH', fields.cleanupIntervalHours, 24);
    } else if (group === sticker) {
      fill(sticker + 'MaxEdge', fields.maxEdge, 1280);
      fill(sticker + 'MaxBytesMb', fields.maxBytes, 2 * unit, true);
      fill(sticker + 'GifMaxEdge', fields.gifMaxEdge, 480);
      fill(sticker + 'GifMaxBytesMb', fields.gifMaxBytes, Number(fields.maxBytes) || 2 * unit, true);
      message(sticker + 'EffectiveLine', '静图和动图独立设置。压缩失败或 ffmpeg 不可用时可能保留超限原图。');
    } else {
      fill(media + 'MaxBytesMb', fields.maxBytes, 8 * unit, true);
      fill(media + 'MaxLongEdge', fields.maxLongEdge, 1280);
      fill(media + 'GifFrames', fields.gifFrames, 6);
    }
  }
  function stats(r: Stats) {
    const last = r.lastCleanupAt ? new Date(r.lastCleanupAt).toLocaleString() : '尚未执行';
    message(archive + 'Stats', '已归档 ' + (Number(r.count) || 0) + ' 张 · ' + ((Number(r.totalBytes) || 0) / unit).toFixed(2) + ' MiB · 上次清理 ' + last);
  }
  async function status() {
    if (!byId(archive + 'Stats')) return;
    const id = ++statusRevision;
    try {
      const r = await api(archiveUrl + 'status') as Response;
      if (!r?.ok) throw new Error('读取失败');
      if (id === statusRevision) stats(r);
    } catch {
      if (id === statusRevision) message(archive + 'Stats', '归档统计暂不可用');
    }
  }
  const messages = [archive + 'Msg', sticker + 'QualityMsg', media + 'LimitsMsg'] as const;
  function valid(r: Response): r is Response & {config:Config} {
    return Boolean(r?.ok && r.config && typeof r.config === 'object' && !Array.isArray(r.config));
  }
  async function load() {
    if (busy || dirty || !controls().length) return;
    const id = ++revision;
    loaded = false;
    lock(true);
    try {
      const r = await api(configUrl) as Response;
      if (id !== revision) return;
      if (!valid(r)) throw new Error('配置不可用');
      render(archive, r.config.media?.generatedImageArchive ?? {});
      render(sticker, r.config.sticker?.collect ?? {});
      render(media, r.config.media ?? {});
      for (const msg of messages) message(msg, '已读取当前设置');
      loaded = true;
      lock(false);
      void status();
    } catch {
      if (id === revision) for (const msg of messages) message(msg, '配置读取失败，已禁用保存。请重新打开此页重试。');
    }
  }
  function action(id: string, msg: string, task: () => Promise<string>) {
    byId(id)?.addEventListener('click', async () => {
      if (busy || !loaded) return;
      busy = true;
      lock(true);
      message(msg, '处理中…');
      try {
        message(msg, await task());
      } catch (err) {
        message(msg, err instanceof Error ? err.message : '操作失败');
      } finally {
        busy = false;
        lock(false);
      }
    });
  }
  async function save(group: string, values: Fields) {
    const body = group === sticker ? { sticker: { collect: values } }
      : { media: group === archive ? { generatedImageArchive: values } : values };
    const r = await api(configUrl, 'POST', body) as Response;
    if (!r?.ok) throw new Error(r?.error || '保存失败');
    const echo = group === sticker ? r.config?.sticker?.collect :
      group === archive ? r.config?.media?.generatedImageArchive : r.config?.media;
    render(group, { ...values, ...echo });
    for (const el of controls()) if (el.id.startsWith(group)) delete el.dataset.pending;
    dirty = Array.from(controls()).some(el => el.dataset.pending);
    if (group === archive) void status();
    return '设置已保存';
  }
  function bind() {
    for (const el of controls()) el.addEventListener('input', () => {
      dirty = true;
      el.dataset.pending = '1';
      exact.delete(el.id);
    });
    action(archive + 'SaveBtn', messages[0], () => save(archive, {
      enabled: input(archive + 'Enabled').checked,
      retentionDays: read(archive + 'Days'), cleanupIntervalHours: read(archive + 'IntervalH'),
    }));
    action(sticker + 'QualitySaveBtn', messages[1], () => save(sticker, {
      maxEdge: read(sticker + 'MaxEdge'), maxBytes: read(sticker + 'MaxBytesMb', true),
      gifMaxEdge: read(sticker + 'GifMaxEdge'), gifMaxBytes: read(sticker + 'GifMaxBytesMb', true),
    }));
    action(media + 'LimitsSaveBtn', messages[2], () => save(media, {
      maxBytes: read(media + 'MaxBytesMb', true), maxLongEdge: read(media + 'MaxLongEdge'), gifFrames: read(media + 'GifFrames'),
    }));
    action(archive + 'PruneBtn', messages[0], async () => {
      ++statusRevision;
      const r = await api(archiveUrl + 'prune', 'POST', {}) as Response;
      if (!r?.ok) throw new Error(r?.error || '清理失败');
      if (r.stats) stats(r.stats);
      else void status();
      return '已清理过期图片 ' + ((r.removed || 0) + (r.removedOrphans || 0)) + ' 张';
    });
    Object.assign(window, { loadMediaAndStickerQualityConfig: load, loadGenImgArchiveStatus: status });
    document.addEventListener('click', ev => {
      if (ev.target instanceof Element && ev.target.closest('[data-view="operations"],[data-persona-tab="studio"],[data-persona-tab="stickers"],[data-jump-target="section-maintenance"]')) void load();
    });
    void load();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
  else bind();
}
