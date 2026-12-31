type Platform = 'telegram' | 'discord';
type Id = string | number;
type Fields = Record<string, unknown>;
type Rate = { daily: number; passive: number };
type Rates = Record<string, Rate>;
type Config = ReturnType<typeof settings>;
type Avatar = (id: string, signal: AbortSignal) => Promise<unknown>;
type Inbound = {
  bot: Id;
  id: Id;
  group: boolean;
  chat: Id;
  thread?: number | undefined;
  user: Id;
  title?: string | undefined;
  name: string;
  photo?: string | undefined;
  audio?: string | undefined;
  guild?: string | null;
  text: string;
  addressed: boolean;
  avatar?: Avatar;
  loadVoice?: ((signal: AbortSignal) => Promise<Buffer>) | undefined;
  loadImage?: ((signal: AbortSignal) => Promise<unknown>) | undefined;
};
type Media = { name: string; buffer: Buffer; method: string };
type Sender = (text: string, quote: boolean, media?: Media) => Promise<unknown>;
type Receive = (data: Inbound, send: Sender) => void;
type Status = (text: string) => void;
type Cursor = { offset?: number };
import type { TelegramMessage, TelegramReplyMessage, Account, DiscordMessage } from './chat-wire.js';
export type { TelegramMessage, TelegramReplyMessage, Account, DiscordMessage } from './chat-wire.js';
type LogRow = {
  sessionKey: string;
  bot: string;
  title: string;
  user: string;
  proactive: boolean;
  time: number;
  sender: string;
  text: string;
  thinking: string;
  model: string;
  answer: string;
  status: string;
  prediction: string;
};
type State = {
  controller: AbortController;
  voiceController: AbortController;
  config: Config;
  status: string;
  error: string;
  rows: LogRow[];
  token: string;
  finished?: boolean;
  flush(): void;
  setRates(rates: Rates): void;
  senders: Map<string, Sender>;
  avatar(id: string): Promise<unknown> | string;
};
type Quota = { day?: string; counts?: Record<string, number> };
interface Options {
  reply: (
    input: Fields & {
      sessionKey: string;
      channelId: string;
      senderName: string;
      isGroup: boolean;
      text: string;
      owner?: string;
      row: LogRow;
      threadId?: number | undefined;
      loadImage: (() => Promise<unknown>) | null;
    },
    options: { token: string; injectSharedMemoryPublic: boolean },
  ) => Promise<{ ok: boolean; replyText?: string; silent?: boolean; delivered?: (text: string) => void }>;
  predict: (input: Fields) => Promise<{ speak: boolean; confidence: number; reason: string } | null>;
  archive?: {
    clear(key: string): void;
    write(key: string, config: Config, rows: Fields[]): void;
    read(key: string, config: Config): LogRow[];
  };
  stickers?: ReturnType<typeof import('./bot-stickers.js').botStickerShelf>;
  transcribe: (audio: Buffer) => Promise<string>;
  synthesize: (text: string, signal: AbortSignal) => Promise<Media | undefined>;
  currentOwner?: () => Id;
  redact?: (s: string) => string;
  connect?: Record<
    Platform,
    (config: Config, signal: AbortSignal, receive: Receive, status: Status, cursor: Cursor) => Promise<void>
  >;
  loadQuota?: () => Quota;
  saveQuota?: (quota: Quota) => void;
}
interface Live {
  subscribeLive?(
    listener: (event: {
      sessionId: string;
      type: string;
      turnId: string;
      model?: string;
      delta?: string;
    }) => void,
  ): () => void;
}

import { allowsBackground } from './v5/lite-runtime-mode.js';
import { fallbackChannel } from './runtime-error-telemetry.js';
import { botConversation, channelMessage } from './channel-message.js';
import { setTimeout as delay } from 'node:timers/promises';
import { proxyAwareFetch } from './system-proxy.js';
import { botDownload, botImage, telegramImage, telegramPhoto, telegramAlbums } from './bot-images.js';

export const platforms: Platform[] = ['discord', 'telegram'];

export function botRates(input: Rates = {}) {
  const rates: Rates = {};
  for (const [id, value] of Object.entries(input)) {
    if (
      !/^ext:bot~(telegram|discord):\d+:(dm|group):-?\d+(:\d+)?(\/\d+)?$/.test(id) ||
      !Number.isInteger(value?.daily) ||
      value.daily < 0 ||
      value.daily > 24 ||
      !Number.isInteger(value.passive) ||
      value.passive < 0 ||
      value.passive > 100
    )
      throw Error('频率参数无效');
    rates[id] = { daily: value.daily, passive: value.passive };
  }
  return rates;
}

export function settings(
  platform: Platform,
  input: Fields & { rates?: Rates },
  previous: { token?: string; rates?: Rates } = {},
) {
  if (!platforms.includes(platform)) throw Error('未知平台');
  const token = input.clearToken ? '' : String(input.token || '').trim() || previous.token || '';
  const enabled = input.enabled === true;
  const valid = platform === 'telegram' ? /^\d+:[\w-]{20,}$/ : /^[\w.-]{24,}$/;
  if ((enabled || token) && !valid.test(token)) throw Error('请检查 Bot Token 格式');
  const ids = (key: string) => {
    const list = String(input[key] || '')
      .split(/[\s,，]+/)
      .filter(Boolean);
    if (
      list.some(
        (id) => !(platform === 'telegram' && key === 'groups' ? /^-\d{1,20}$/ : /^\d{1,20}$/).test(id),
      )
    )
      throw Error('请检查白名单数字 ID，Telegram 群 ID 应包含负号');
    return [...new Set(list)];
  };
  const users = ids('users'),
    groups = ids('groups'),
    guilds = platform === 'discord' ? ids('guilds') : [];
  const dm = input.dm === true;
  if (enabled && !(dm && users.length) && !groups.length) throw Error('请允许至少一个私聊用户或群组频道');
  const proxy = platform === 'telegram' ? String(input.proxy || '').trim() : '';
  if (proxy && !/^http:\/\/[\w.-]+:\d{1,5}$/.test(proxy))
    throw Error('请输入 HTTP 代理地址，例如 http://127.0.0.1:7890');
  if (proxy && !(Number(proxy.split(':').pop()) > 0 && Number(proxy.split(':').pop()) <= 65535))
    throw Error('代理端口无效');
  const rates = token === previous.token ? previous.rates : input.rates;
  const ownerUser = String(input.ownerUser || '').trim();
  const ownerQQ = ownerUser ? String(input.ownerQQ || '').trim() : '';
  if (ownerUser && (!dm || !users.includes(ownerUser) || !/^\d{5,24}$/.test(ownerQQ)))
    throw Error('绑定前请设置 QQ 主人，并将本人平台 ID 加入私聊白名单');
  return {
    enabled,
    token,
    users,
    groups,
    guilds,
    dm,
    proxy,
    rates: botRates(rates),
    ownerUser,
    ownerQQ,
    persist: input.persist === true,
    images: input.images === true,
    quote: input.quote === true,
    voice: input.voice === true,
    speak: input.speak === true,
    mention: input.mention !== false,
    preview: input.preview === true,
  };
}

async function telegramApi(config: Config, signal: AbortSignal) {
  const { Api } = await import('grammy');
  signal.throwIfAborted();
  return new Api(config.token, {
    fetch: (url, init) =>
      proxyAwareFetch(url, init, {
        proxyUrl: config.proxy,
        fallbackDirect: !config.proxy,
      }),
  });
}

export async function probe(platform: Platform, config: Config) {
  if (!config.token) throw Error('请填写 Token');
  const signal = AbortSignal.timeout(12000);
  if (platform === 'telegram') return (await (await telegramApi(config, signal)).getMe(signal)).username;
  const r = await fetch('https://discord.com/api/v10/users/@me', {
    headers: { Authorization: 'Bot ' + config.token },
    signal,
  });
  if (!r.ok) throw Error('认证失败');
  return (await r.json()).username;
}

function telegramContent(m: TelegramMessage | undefined, images: boolean, voice: boolean) {
  const audio = voice ? m?.voice : undefined;
  if (m && audio && audio.duration <= 120 && !(audio.file_size > 8388608)) m = { ...m, text: '[语音]' };
  const photo = images && m ? telegramPhoto(m) : undefined;
  if (images && m && (photo || (m.caption && (m.photo || m.sticker || m.document)))) m = { ...m, text: m.caption || '', entities: m.caption_entities };
  return { m, audio, photo };
}

function replyMediaTag(reply: TelegramReplyMessage) {
  if (reply.photo) return '[图片]';
  if (reply.sticker) return `[贴纸${reply.sticker.emoji ? ' ' + reply.sticker.emoji : ''}]`;
  return reply.voice ? '[语音]' : reply.document ? '[文件]' : '';
}

/** 提取 Telegram 被引用消息摘要与按需复用的引用图片，跳过超级群话题根消息。 */
function telegramReplyContext(m: TelegramMessage, images: boolean) {
  const reply = m.reply_to_message;
  const isTopicRoot = Boolean(m.is_topic_message && reply && (reply.message_id === m.message_thread_id || reply.forum_topic_created));
  if (!reply || isTopicRoot) return { prefix: '', replyPhoto: undefined };
  const sender = String(reply.from?.first_name || '对方').replace(/[\r\n\]]+/g, ' ').trim().slice(0, 32) || '对方';
  const quoted = String(m.quote?.text || reply.text || reply.caption || '').replace(/\s+/g, ' ').trim();
  const body = [replyMediaTag(reply), quoted].filter(Boolean).join(' ').trim().slice(0, 200);
  return { prefix: body ? `[引用 ${sender}：${body}] ` : '', replyPhoto: images ? telegramPhoto(reply) : undefined };
}

export function telegramMessage(
  message: TelegramMessage | undefined,
  bot: { id: Id; username: string },
  images = false,
  voice = false,
): Inbound | undefined {
  const { m, audio, photo: ownPhoto } = telegramContent(message, images, voice);
  if (
    !m ||
    (!m.text && !ownPhoto) ||
    !m.from ||
    m.from.is_bot ||
    m.sender_chat ||
    !['private', 'group', 'supergroup'].includes(m.chat.type)
  )
    return;
  const at = '@' + bot.username.toLowerCase();
  const mentioned = m.entities?.some((e) => {
    const value = m.text!.slice(e.offset, e.offset + e.length).toLowerCase();
    return (e.type === 'mention' && value === at) || (e.type === 'bot_command' && value.endsWith(at));
  });
  const { prefix, replyPhoto } = telegramReplyContext(m, images && !ownPhoto);
  const photo = ownPhoto || replyPhoto;
  const textBody = (photo ? '[图片] ' : '') + prefix + m.text!;
  return {
    bot: bot.id,
    id: m.message_id,
    group: m.chat.type !== 'private',
    chat: m.chat.id,
    thread: m.is_topic_message ? m.message_thread_id : undefined,
    user: m.from.id,
    title: m.chat.title,
    name: m.from.first_name,
    photo: photo?.file_id,
    audio: audio?.file_id,
    text: textBody,
    addressed: mentioned || m.reply_to_message?.from?.id === bot.id,
  };
}

async function telegram(
  config: Config,
  signal: AbortSignal,
  receive: Receive,
  status: Status,
  cursor: Cursor,
) {
  const api = await telegramApi(config, signal);
  const bot = await api.getMe(signal);
  signal.throwIfAborted();
  if ((await api.getWebhookInfo(signal)).url) {
    status('已有 Webhook，请使用独立 Bot');
    return;
  }
  signal.throwIfAborted();
  status('已认证 · 等待首轮轮询');
  const albums = telegramAlbums(signal, receive);
  try {
    while (!signal.aborted) {
      const updates = await api.getUpdates(
        { offset: cursor.offset, timeout: 20, allowed_updates: ['message'] },
        signal,
      );
      signal.throwIfAborted();
      status('在线 · @' + bot.username);
      for (const update of updates) {
        const m = telegramMessage(update.message, bot, config.images, config.voice);
        if (m?.audio)
          m.loadVoice = async (abort) => {
            const file = await api.getFile(m.audio!, abort);
            if (!file.file_path || file.file_size > 8388608) throw Error('语音不可用');
            return botDownload(
              'https://api.telegram.org/file/bot' + config.token + '/' + file.file_path,
              config,
              abort,
              8388608,
            );
          };
        if (m?.photo) m.loadImage = (abort) => telegramImage(api, config, abort, m.photo!);
        if (m)
          m.avatar = async (id, abort) => {
            const photos = await api.getUserProfilePhotos(Number(id), { limit: 1 }, abort);
            const file = photos.photos[0]?.[0];
            return file ? telegramImage(api, config, abort, file.file_id, true) : '';
          };
        if (m)
          albums.collect(m, async (text, quote, media) => {
            const opts: Fields = { message_thread_id: m.thread };
            if (quote) opts.reply_parameters = { message_id: m.id, allow_sending_without_reply: true };
            if (!media) return api.sendMessage(m.chat, text, opts, signal);
            const { InputFile } = await import('grammy');
            signal.throwIfAborted();
            const file = new InputFile(media.buffer, media.name);
            return api[
              media.method as 'sendVoice' | 'sendSticker' | 'sendPhoto' | 'sendAnimation' | 'sendDocument'
            ](m.chat, file, opts, signal);
          }, update.message?.media_group_id);
        cursor.offset = update.update_id + 1;
      }
    }
  } finally {
    albums.drain();
    albums.close();
  }
}

export function discordMessage(
  m: DiscordMessage,
  bot: Account,
  images = false,
  voice = false,
): Inbound | undefined {
  const audio =
    voice &&
    m.attachments?.find((a) => /^audio\/ogg/.test(a.contentType) && a.size <= 8388608 && a.duration <= 120);
  const image =
    images && m.attachments?.find((a) => /^image\/(jpeg|png|webp)$/.test(a.contentType) && a.size <= 4194304);
  if ((!m.content && !image && !audio) || m.author.bot || m.webhookId || m.system) return;
  const tag = new RegExp('<@!?' + bot.id + '>', 'g');
  const opts = { size: 64, extension: 'png', forceStatic: true };
  const urls = new Map([m.author, bot].map((u) => [u.id, u.displayAvatarURL?.(opts)]));
  return {
    bot: bot.id,
    id: m.id,
    group: !!m.guildId,
    chat: m.channelId,
    guild: m.guildId,
    title: m.channel?.name,
    user: m.author.id,
    name: m.author.username,
    addressed: tag.test(m.content) || m.mentions.repliedUser?.id === bot.id,
    text: (audio ? '[语音] ' : '') + (image ? '[图片] ' : '') + (m.content || '').replace(tag, '').trim(),
    loadVoice: audio ? (abort) => botDownload(audio.url, {}, abort, 8388608) : undefined,
    loadImage: image ? (abort) => botImage(image.url, {}, abort) : undefined,
    avatar: (id, abort) => botImage(urls.get(id)!, {}, abort, true),
  };
}

async function discord(config: Config, signal: AbortSignal, receive: Receive, status: Status) {
  const { Client, Events, GatewayIntentBits: I, Partials } = await import('discord.js');
  signal.throwIfAborted();
  const intents = [I.Guilds, I.GuildMessages, I.DirectMessages];
  if (!config.mention && config.groups.length) intents.push(I.MessageContent);
  const client = new Client({
    intents,
    partials: [Partials.Channel],
    allowedMentions: { parse: [], repliedUser: false },
  });
  const ended = Promise.withResolvers<void>();
  let retired = false;
  const stop = () => ended.resolve();
  signal.addEventListener('abort', stop, { once: true });
  try {
    const online = () => status('在线 · ' + client.user.username);
    client.on(Events.ClientReady, online);
    client.on(Events.ShardResume, online);
    client.on(Events.ShardReconnecting, () => status('重连中'));
    client.on(Events.Error, () => status('连接异常'));
    client.on(Events.ShardDisconnect, (e) => {
      if ([4004, 4013, 4014].includes(e.code)) ended.reject(Error('Gateway'));
    });
    client.on(Events.MessageCreate, (m) => {
      const event = discordMessage(m, client.user, config.images, config.voice);
      if (!event) return;
      receive(event, (content, quote, media) => {
        if (retired || signal.aborted) throw Error('Discord 连接已关闭');
        return m.channel.send({
          ...(media ? { files: [{ attachment: media.buffer, name: media.name }] } : { content }),
          ...(quote ? { reply: { messageReference: m.id, failIfNotExists: false } } : {}),
        });
      });
    });
    client.login(config.token).catch(ended.reject);
    await ended.promise;
  } finally {
    retired = true;
    signal.removeEventListener('abort', stop);
    client.removeAllListeners(Events.MessageCreate);
    try {
      await client.destroy();
    } finally {
      client.removeAllListeners();
    }
  }
}

export function watchBotTurn(api: Live, sessionId: string, row: Pick<LogRow, 'model' | 'thinking'>, onTurn?: (id: string) => void) {
  let turn: string | undefined;
  return api.subscribeLive?.((event) => {
    if (event.sessionId !== sessionId) return;
    if (event.type === 'turn_start' || event.type === 'init') turn ??= event.turnId;
    if (!turn || event.turnId !== turn) return;
    onTurn?.(turn);
    if (event.model) row.model = event.model;
    if (event.type === 'thinking_delta') {
      row.thinking = (row.thinking + String(event.delta || '')).slice(0, 12000);
    }
  });
}

function createBotServices({
  reply,
  predict,
  archive,
  stickers,
  transcribe,
  synthesize,
  currentOwner = () => '',
  redact = (s) => s,
  connect = { telegram, discord },
  loadQuota = () => ({}),
  saveQuota = () => {},
}: Options) {
  const running = new Map<Platform, State>();
  let lastOwnerActivity: { sessionKey: string; id: string } | null = null;
  let quota: Quota | undefined;
  function reserve(scope: string, limit: number, now: Date) {
    const day = now.toDateString();
    quota ??= loadQuota();
    if (quota.day !== day) quota = { day, counts: {} };
    const used = quota.counts![scope] || 0;
    if (used >= limit) return false;
    quota.counts![scope] = used + 1;
    saveQuota(quota);
    return true;
  }
  function stop(key: Platform) {
    running.get(key)?.flush();
    running.get(key)?.controller.abort();
    running.delete(key);
  }
  function history(key: Platform) {
    const state = running.get(key);
    if (!state) return [];
    return state.rows.map((row) =>
      Object.fromEntries(
        Object.entries(row).map(([k, v]) => [
          k,
          typeof v === 'string' ? redact(v.replaceAll(state.token, '[已隐藏]')) : v,
        ]),
      ),
    );
  }

  return {
    history,
    reply,
    predict,
    archive,
    stickers,
    transcribe,
    synthesize,
    currentOwner,
    redact,
    connect,
    running,
    transports: new Map<Platform, Promise<void>>(),
    reserve,
    stop,
    owner: {
      get last() {
        return lastOwnerActivity;
      },
      set last(value: typeof lastOwnerActivity) {
        lastOwnerActivity = value;
      },
    },
  };
}
type BotServices = ReturnType<typeof createBotServices>;
function createConnection(key: Platform, config: Config, { archive, running, history }: BotServices) {
  const controller = new AbortController();
  const { signal } = controller;
  const state: State = {
    controller,
    voiceController: new AbortController(),
    config,
    status: '连接中',
    error: '',
    rows: [],
    token: config.token,
    senders: new Map(),
    flush,
    avatar,
    setRates,
  };
  running.set(key, state);
  let saveTimer: NodeJS.Timeout | undefined;
  function flush() {
    clearTimeout(saveTimer);
    if (!archive || signal.aborted) return;
    try {
      if (config.persist)
        archive.write(
          key,
          config,
          history(key).map(({ thinking, ...row }) => row),
        );
      else archive.clear(key);
    } catch {
      state.error = '会话记录保存失败';
    }
  }
  const dirty = () => {
    if (signal.aborted || !config.persist) return;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(state.flush, 300);
    saveTimer.unref?.();
  };
  if (archive && config.persist) {
    try {
      state.rows = archive
        .read(key, config)
        .slice(-100)
        .map((r) => ({
          ...r,
          thinking: '',
          prediction: r.prediction === '预判中…' ? '预判中断' : r.prediction,
          status: r.status === '等待回复' ? '已中断' : r.status,
        }));
    } catch {
      state.error = '会话记录读取失败';
    }
  }
  const status: Status = (s) => {
    state.status = s;
  };
  const seen = new Set<string>(),
    cursor: Cursor = {};
  const timers = new Map<string, NodeJS.Timeout>(),
    active = new Map<string, string>();
  const queues = new Map<string, Promise<void>>();
  const { senders } = state;
  const avatars = new Map<string, { load: Avatar; expires?: number; pending?: Promise<unknown> }>();
  const avatarSlots = Array.from({ length: 4 }, () => Promise.resolve());
  function avatar(id: string) {
    const entry = avatars.get(id);
    if (!entry) return '';
    if (!entry.pending || Date.now() > entry.expires!) {
      entry.expires = Date.now() + 600000;
      const slot = avatarSlots.shift()!;
      entry.pending = slot
        .then(() => {
          if (signal.aborted || avatars.get(id) !== entry) return '';
          return entry.load(id, AbortSignal.any([signal, AbortSignal.timeout(9000)]));
        })
        .catch(() => '');
      avatarSlots.push(entry.pending.then(() => {}));
    }
    return entry.pending;
  }
  signal.addEventListener('abort', () => {
    timers.forEach(clearTimeout);
    timers.clear();
    active.clear();
    senders.clear();
    avatars.clear();
  }, { once: true });
  function setRates(rates: Rates) {
    for (const id of new Set([...Object.keys(config.rates), ...Object.keys(rates)])) {
      if (JSON.stringify(config.rates[id]) === JSON.stringify(rates[id])) continue;
      const session = id.split('/')[0]!;
      clearTimeout(timers.get(session));
      timers.delete(session);
      active.delete(session);
    }
    config.rates = rates;
  }

  return {
    state,
    key,
    config,
    signal,
    status,
    cursor,
    dirty,
    seen,
    timers,
    active,
    queues,
    senders,
    avatars,
    requests: [] as number[],
    pending: 0,
  };
}
type BotConnection = ReturnType<typeof createConnection>;
function acceptInbound(
  connection: BotConnection,
  services: BotServices,
  m: Inbound,
  send: Sender,
  proactive: boolean,
  receive: (m: Inbound, send: Sender, proactive: boolean) => void,
) {
  const { state, key, signal, config, seen, timers, active } = connection;
  const { reserve, currentOwner } = services;
  if (signal.aborted || !m.text.trim()) return;
  if (m.group) {
    if (!config.groups.includes(String(m.chat))) return;
    if (config.guilds.length && (!m.guild || !config.guilds.includes(m.guild))) return;
  } else if (!config.dm || !config.users.includes(String(m.user))) return;
  const { channelId, sessionKey } = botConversation(key, m);
  const bound = !m.group && config.ownerUser && config.ownerUser === String(m.user);
  const owner = bound && config.ownerQQ === String(currentOwner()) ? config.ownerQQ : '';
  if (bound && !owner) {
    state.error = '主人配置已变化，请重新确认绑定';
    return;
  }
  if (!proactive && m.group && config.mention && !m.addressed) {
    clearTimeout(timers.get(sessionKey));
    timers.delete(sessionKey);
    active.delete(sessionKey);
    return;
  }
  const member = sessionKey + '/' + m.user;
  const scope = config.rates[member] ? member : sessionKey;
  const rate = config.rates[scope] || { daily: 0, passive: 100 };
  const id = channelId + ':' + m.id + ':' + proactive;
  if (seen.has(id)) return;
  seen.add(id);
  if (seen.size > 2000) seen.delete(seen.values().next().value!);
  if (!proactive) {
    if (owner) services.owner.last = { sessionKey, id };
    clearTimeout(timers.get(sessionKey));
    timers.delete(sessionKey);
    active.delete(sessionKey);
  }
  connection.requests = connection.requests.filter((t) => Date.now() - t < 60000);
  if (connection.requests.length >= 20 || connection.pending >= 8) {
    state.error = '消息过多，已限流';
    return;
  }
  connection.requests.push(Date.now());
  if (!proactive) {
    if (rate.daily) {
      const timer = setTimeout(() => {
        timers.delete(sessionKey);
        receive(m, send, true);
      }, 3600000);
      timer.unref?.();
      timers.set(sessionKey, timer);
    }
  } else {
    if (owner && services.owner.last?.sessionKey !== sessionKey) return;
    const now = new Date();
    if (now.getHours() < 9 || now.getHours() >= 22 || !rate.daily) return;
    if (state.rows.some((r) => r.sessionKey === sessionKey && r.status === '等待回复')) return;
    try {
      if (!reserve(scope, rate.daily, now)) return;
    } catch {
      state.error = '主动发言计数不可用，已跳过';
      return;
    }
    active.set(sessionKey, id);
  }

  return { channelId, sessionKey, owner, id, m, send, proactive, rate, voiceSignal: state.voiceController.signal };
}
type Accepted = NonNullable<ReturnType<typeof acceptInbound>>;
function recordInbound(
  { avatars, config, state, senders, dirty }: BotConnection,
  { redact }: BotServices,
  { m, sessionKey, send, proactive, rate }: Accepted,
) {
  const clean = (value: string) => redact(value.replaceAll(config.token, '[已隐藏]'));
  if (m.avatar)
    for (const id of [String(m.user), String(m.bot)]) {
      const entry = avatars.get(id) || { load: m.avatar };
      avatars.delete(id);
      entry.load = m.avatar;
      avatars.set(id, entry);
      if (avatars.size > 101) avatars.delete(avatars.keys().next().value!);
    }
  const row = {
    sessionKey,
    bot: String(m.bot),
    title: clean(m.title || ''),
    user: String(m.user),
    proactive,
    time: Date.now(),
    sender: clean(m.name || String(m.user)),
    text: clean(m.text.slice(0, 8000)),
    thinking: '',
    model: '',
    answer: '',
    status: '等待回复',
    prediction: config.preview ? '预判中…' : '未开启小模型预判',
  };
  const recentMessages = state.rows
    .filter((r) => r.sessionKey === sessionKey && !r.proactive)
    .slice(-5)
    .flatMap((r) => [
      { sender: r.sender, plain: r.text },
      ...(r.answer ? [{ isSelf: true, plain: clean(r.answer) }] : []),
    ]);
  state.rows.push(row);
  senders.delete(sessionKey);
  senders.set(sessionKey, send);
  if (senders.size > 100) senders.delete(senders.keys().next().value!);
  dirty();
  if (state.rows.length > 100) state.rows.shift();
  if (proactive) {
    row.text = '';
    row.prediction = '主动发言';
  } else if (!m.addressed && Math.random() * 100 >= rate.passive) {
    row.status = '频率设置跳过';
    row.prediction = '被动回复概率 ' + rate.passive + '%，本轮未触发';
    return;
  }

  return { row, recentMessages, clean };
}
type Recorded = NonNullable<ReturnType<typeof recordInbound>>;
async function decodeVoice(voice: NonNullable<Accepted["m"]["loadVoice"]>, text: string, { signal, config }: Pick<BotConnection, "signal" | "config">, { transcribe }: BotServices, { row, clean }: Recorded) {
  try {
    if (!config.voice || signal.aborted) throw Error();
    const audio = await voice(AbortSignal.any([signal, AbortSignal.timeout(15000)]));
    if (signal.aborted || audio.toString('ascii', 0, 4) !== 'OggS') throw Error();
    const transcript = await transcribe(audio);
    signal.throwIfAborted();
    if (!transcript?.trim()) throw Error();
    text = text.replace('[语音]', '[语音] ' + transcript).slice(0, 8000);
    row.text = clean(text);
    return text;
  } catch {
    row.prediction = row.status = signal.aborted ? '语音识别已取消' : '语音识别失败，请检查 ASR 配置';
    return;
  }
}

async function processReply(
  { state, config, signal: channelSignal, active, dirty }: BotConnection,
  services: BotServices,
  { m, sessionKey, send, owner, id, channelId, proactive, voiceSignal }: Accepted,
  { row, recentMessages, clean }: Recorded,
) {
  const { predict, reply, currentOwner, synthesize, stickers } = services;
  if (channelSignal.aborted) return;
  let text = proactive ? '' : m.text.slice(0, 8000);
  const voice = !proactive && m.loadVoice;
  const signal = voice ? AbortSignal.any([channelSignal, voiceSignal]) : channelSignal;
  if (voice) {
    const decoded = await decodeVoice(voice, text, { signal, config }, services, { row, clean, recentMessages });
    if (decoded === undefined) return;
    text = decoded;
  }
  if (signal.aborted || (proactive && active.get(sessionKey) !== id)) return;
  if (!proactive && config.preview) {
    Promise.resolve()
      .then(() => predict({ key: sessionKey, text: row.text, recentMessages }))
      .then((p) => {
        row.prediction = p
          ? [
              p.speak ? '建议回复' : '建议静默',
              '置信度 ' + Math.round(p.confidence * 100) + '%',
              p.reason,
            ].join(' · ')
          : '请先在小模型中枢启用语义辅助';
      })
      .catch(() => {
        row.prediction = '预判失败，未影响正常回复';
      })
      .finally(dirty);
  }
  const buildReplyContext = () => ({
    channelMessage: proactive ? null : channelMessage(sessionKey, row.text),
    channelId,
    threadId: m.thread,
    isGroup: m.group,
    loadImage:
      !proactive && config.images && m.loadImage
        ? () => m.loadImage!(AbortSignal.any([signal, AbortSignal.timeout(15000)]))
        : null,
    sessionKey: owner ? sessionKey + '~owner~' + owner : sessionKey,
    owner,
    row,
    proactive,
    senderId: String(m.user),
    senderName: m.name,
    text,
  });
  const result = await reply(
    buildReplyContext(),
    { token: config.token, injectSharedMemoryPublic: false },
  );
  if (!result.ok) {
    row.status = state.error = 'AI 未就绪或回复被拦截';
    return;
  }
  row.status = '未发言';
  if (!result.replyText || result.silent || result.replyText.includes(config.token)) return;
  if (
    owner &&
    (String(currentOwner()) !== owner || (proactive && services.owner.last?.sessionKey !== sessionKey))
  )
    return;
  const chars = Array.from(result.replyText);
  const canSpeak = () => voice && config.speak && !signal.aborted;
  if (chars.length <= 300 && canSpeak()) {
    let media;
    try {
      media = await synthesize(result.replyText, signal);
    } catch (cause) {
      fallbackChannel.publish('chat-bots:fallback:receive.synthesize', cause);
    }
    if (media && canSpeak()) {
      await send('', config.quote && m.group, media);
      result.delivered?.(result.replyText);
      row.answer = result.replyText;
      row.status = '已发送语音';
      return;
    }
  }
  for (let i = 0; i < chars.length && !signal.aborted; i += 1000) {
    if (proactive) {
      const hour = new Date().getHours();
      if (active.get(sessionKey) !== id || hour < 9 || hour >= 22) return;
    }
    const part = chars.length <= 1000 ? result.replyText : chars.slice(i, i + 1000).join('');
    if (part.trim()) {
      await send(part, config.quote && m.group && !proactive && !row.answer);
      result.delivered?.(part);
      row.answer += part;
      row.status = '已发送';
    }
  }
  if (!proactive && stickers && row.answer && !signal.aborted) {
    try {
      const media = stickers.match(sessionKey, row.answer);
      if (media) {
        await send('', false, media);
        row.status = '已发送文字和表情';
      }
    } catch {
      row.status = '文字已发送，表情发送失败';
    }
  }
  state.error = '';
}
function startBot(connection: BotConnection, services: BotServices) {
  const { queues, active, dirty, state, signal, key, config, status, cursor } = connection;
  const { connect, transports } = services;
  function receive(m: Inbound, send: Sender, proactive = false) {
    const accepted = acceptInbound(connection, services, m, send, proactive, receive);
    if (!accepted) return;
    const turn = recordInbound(connection, services, accepted);
    if (!turn) return;
    const { sessionKey, id } = accepted;
    const { row } = turn;
    connection.pending++;
    const task = (queues.get(sessionKey) || Promise.resolve())
      .then(() => processReply(connection, services, accepted, turn))
      .catch(() => {
        row.status = state.error = '回复失败，请检查发送权限';
      })
      .finally(() => {
        if (queues.get(sessionKey) === task) queues.delete(sessionKey);
        if (active.get(sessionKey) === id) active.delete(sessionKey);
        dirty();
        connection.pending--;
      });
    queues.set(sessionKey, task);
  }
  // Serialize transport retirement per platform. Preserve synchronous first
  // registration, including connectors which call back during startup.
  const previous = transports.get(key);
  const retired = Promise.withResolvers<void>();
  transports.set(key, retired.promise);
  void (async () => {
    if (previous) await previous;
    let backoff = 3000;
    while (!signal.aborted) {
      try {
        await connect[key](config, signal, receive, status, cursor);
        state.finished = true;
        return;
      } catch {
        if (signal.aborted) return;
        status('连接失败，自动重试中 · 请检查网络、Token 和权限');
        await delay(backoff, undefined, { signal, ref: false }).catch((cause) => {
          if (!signal.aborted) fallbackChannel.publish('chat-bots:fallback:startBot.delay', cause);
        });
        backoff = Math.min(60000, backoff * 2);
      }
    }
  })().finally(() => {
    if (transports.get(key) === retired.promise) transports.delete(key);
    retired.resolve();
  });
}

export function createChatBots(options: Options) {
  const services = createBotServices(options);
  const { running, archive, stop, history, stickers } = services;
  function apply(key: Platform, config: Config) {
    if (!allowsBackground()) return stop(key);
    const current = running.get(key);
    if (config.enabled && current && !current.finished) {
      const { images, quote, preview, persist, voice, speak } = config;
      const toggles = { images, quote, preview, persist, voice, speak };
      if (JSON.stringify({ ...current.config, ...toggles }) === JSON.stringify(config)) {
        if (voice !== current.config.voice) {
          current.voiceController.abort();
          current.voiceController = new AbortController();
        }
        Object.assign(current.config, toggles);
        current.flush();
        return;
      }
    }
    stop(key);
    if (!config.persist || !config.token) archive?.clear(key);
    if (!config.enabled) return;
    startBot(createConnection(key, structuredClone(config), services), services);
  }
  async function manageSticker(
    key: Platform,
    {
      scope,
      action,
      id,
      data,
      keyword,
    }: { scope: string; action: string; id: string; data: string; keyword: string },
  ) {
    const state = running.get(key);
    if (!stickers || !state?.rows.some((r) => r.sessionKey === scope)) throw Error('会话已失效');
    if (action === 'add') stickers.add(scope, data, keyword);
    if (action === 'remove') stickers.remove(scope, id);
    if (action === 'preview') return stickers.preview(scope, id);
    if (action === 'send') {
      const send = state.senders.get(scope);
      if (!send) throw Error('重启后需先收到该会话的新消息');
      const attachment = stickers.attachment(scope, id);
      try {
        await send('', false, attachment);
      } catch {
        throw Error('发送失败，请检查附件权限');
      }
    }
    return stickers.list(scope);
  }
  return {
    apply,
    history,
    manageSticker,
    avatar: (key: Platform, id: string) => running.get(key)?.avatar(id) || '',
    setRates: (key: Platform, rates: Rates) => running.get(key)?.setRates(rates),
    close: () => platforms.forEach(stop),
    status(key: Platform) {
      const s = running.get(key);
      return s ? [s.status, s.error].filter(Boolean).join(' · ') : '未启用';
    },
  };
}
