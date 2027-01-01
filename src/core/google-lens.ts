// An opt-in visual search runs in a fresh sandbox, with one authorized upload.
import { stat } from 'node:fs/promises';
import type { Browser, LaunchOptions, Locator, Page } from 'playwright-core';
import { shouldBypassProxy } from './system-proxy.js';
import { imageExtension, formatDetection, GoogleWebDetectionError, validateSearchImage } from './google-web-detection.js';

type Options = {
  buffer?: unknown;
  maxResults?: number;
  timeoutMs?: number;
  current?: () => boolean;
  signal?: AbortSignal | undefined;
  launch?: (options: LaunchOptions) => Promise<Browser>;
};
type Match = { url: string; pageTitle: string };
type Result = { verification: true } | { matches: Match[] };
type Request = { url: string; method: string };
type Guard = {
  current: () => boolean;
  stop: (error: LensFailure) => void;
  ready: boolean;
  uploaded: boolean;
};

class LensFailure extends GoogleWebDetectionError {}
const challenge = () => Object.assign(new LensFailure('Google Lens 需要人工验证或登录，已停止本次网页搜索。'), { code: 'LENS_VERIFICATION' });
const HOME = 'https://www.google.com/?hl=en';
const STATIC = new Set([
  'www.gstatic.com', 'ssl.gstatic.com', 'fonts.gstatic.com', 'fonts.googleapis.com',
  'encrypted-tbn0.gstatic.com', 'encrypted-tbn1.gstatic.com', 'encrypted-tbn2.gstatic.com', 'encrypted-tbn3.gstatic.com',
]);

async function launchBrowser(options: LaunchOptions) {
  const { browserBinaryCandidates } = await import('./douyin/cdp-helpers-and-capture.js');
  for (const executablePath of browserBinaryCandidates()) {
    if (!(await stat(executablePath).catch(() => null))?.isFile()) continue;
    const { chromium } = await import('playwright-core');
    return chromium.launch({ ...options, executablePath });
  }
  throw new LensFailure('未找到本机 Chrome、Edge 或 Chromium，请安装浏览器或改用 Cloud Vision。');
}

function launchOptions(timeout: number): LaunchOptions {
  const env: Record<string, string> = {};
  for (const name of ['PATH', 'HOME', 'USER', 'LANG', 'TMPDIR', 'TEMP', 'TMP', 'SystemRoot', 'WINDIR',
    'LOCALAPPDATA', 'APPDATA', 'USERPROFILE', 'ProgramFiles', 'ProgramFiles(x86)', 'XDG_RUNTIME_DIR']) {
    const value = process.env[name];
    if (value) env[name] = value;
  }
  // The host has already populated its proxy settings at startup.
  const server = process.env.HTTPS_PROXY || process.env.https_proxy || process.env.HTTP_PROXY || process.env.http_proxy;
  const bypass = process.env.NO_PROXY || process.env.no_proxy;
  const proxy = server && !shouldBypassProxy(HOME, bypass) ? { server } : undefined;
  return {
    headless: true, chromiumSandbox: true, ...(proxy && { proxy }),
    env, timeout, handleSIGINT: false, handleSIGTERM: false, handleSIGHUP: false,
  };
}

function isChallenge(u: URL) {
  return ['consent.google.com', 'accounts.google.com'].includes(u.hostname)
    || (u.hostname === 'www.google.com' && u.pathname.startsWith('/sorry'));
}

function googleAction(u: URL, method: string) {
  if (method === 'POST' && u.hostname === 'lens.google.com' && /^\/(?:v\d+\/)?upload\/?$/.test(u.pathname)) return 'upload';
  return method === 'GET' || method === 'OPTIONS' ? 'allow' : 'block';
}

export function lensRequestPolicy({ url, method }: Request, type: string) {
  if (!URL.canParse(url)) return 'block';
  const u = new URL(url);
  if (u.protocol !== 'https:' || u.port || u.username || u.password) return 'block';
  if (type === 'Document' && isChallenge(u)) return 'verify';
  if (u.hostname === 'lens.google.com' || u.hostname === 'www.google.com') return googleAction(u, method);
  return type !== 'Document' && method === 'GET' && STATIC.has(u.hostname) ? 'allow' : 'block';
}

// Context routing covers new targets. CDP additionally pauses redirects before
// any POST can be replayed. Never attempt login, consent or challenge resolution.
async function protectPage(page: Page, guard: Guard) {
  const context = page.context();
  let routedUpload = false;
  await context.route('**/*', route => {
    const request = route.request();
    const action = lensRequestPolicy({ url: request.url(), method: request.method() }, request.isNavigationRequest() ? 'Document' : '');
    if (action === 'verify') guard.stop(challenge());
    try {
      if (request.frame() !== page.mainFrame()) return route.abort();
      if (action === 'allow') return route.continue();
      if (action === 'upload' && guard.ready && !routedUpload && guard.current()) {
        routedUpload = true;
        return route.continue();
      }
    } catch {
      // Worker requests and targets created before frame initialization have no trusted frame.
      return route.abort();
    }
    return route.abort();
  });
  await context.routeWebSocket('**/*', socket => socket.close());
  const session = await context.newCDPSession(page);
  session.on('Fetch.requestPaused', async ({ request, requestId, resourceType }) => {
    try {
      const action = lensRequestPolicy(request, resourceType);
      if (action === 'verify') guard.stop(challenge());
      const upload = action === 'upload' && guard.ready && !guard.uploaded && guard.current();
      if (upload) guard.uploaded = true;
      if (upload || action === 'allow') await session.send('Fetch.continueRequest', { requestId });
      else await session.send('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' });
    } catch {
      guard.stop(new LensFailure('Google Lens 网页请求失败。'));
    }
  });
  await session.send('Fetch.enable');
}

function readLensPage(): Result | false {
  function verificationRequired() {
    return document.querySelector('form#captcha-form, #recaptcha, iframe[src*="/recaptcha/"]')
      || /unusual traffic|not a robot|异常流量|人机验证/i.test(document.body?.innerText.slice(0, 800) ?? '');
  }
  if (verificationRequired()) return { verification: true };
  if (location.hostname !== 'lens.google.com' && (location.hostname !== 'www.google.com'
      || location.pathname !== '/search')) return false;
  const root = document.querySelector<HTMLElement>('#search, #rso, main, [role=main]') || document.body;
  if (!root) return false;

  function externalLink(href: string) {
    try {
      let u = new URL(href);
      if (u.hostname === 'www.google.com' && u.pathname === '/url') {
        u = new URL(u.searchParams.get('q') || u.searchParams.get('url') || '');
      } else if (u.hostname === 'www.google.com' && u.pathname === '/imgres') {
        u = new URL(u.searchParams.get('imgrefurl') || '');
      }
      if (!/^https?:$/.test(u.protocol) || u.href.length > 400 ||
          /(^|\.)(google\.[a-z.]+|gstatic\.com|googleusercontent\.com|googleadservices\.com|doubleclick\.net)$/i.test(u.hostname)) return '';
      return u.href;
    } catch {
      return '';
    }
  }

  function asMatch(a: HTMLAnchorElement) {
    if (a.closest('nav, header, footer, [role=navigation], [aria-hidden=true]') || !a.getClientRects().length) return null;
    const url = externalLink(a.href);
    if (!url) return null;
    const img = a.querySelector('img');
    const pageTitle = (a.getAttribute('aria-label')?.trim() || a.querySelector('h3')?.innerText ||
      a.innerText?.trim() || img?.alt || a.title || '').slice(0, 256);
    return img || pageTitle ? { card: !!img, item: { url, pageTitle } } : null;
  }

  const cards: Match[] = [], links: Match[] = [];
  const anchors = root.querySelectorAll<HTMLAnchorElement>('a[href]');
  for (let i = 0; i < Math.min(250, anchors.length) && cards.length < 20; i++) {
    const hit = asMatch(anchors.item(i));
    if (hit) (hit.card ? cards : links).push(hit.item);
  }
  if (cards.length || links.length) return { matches: [...cards, ...links].slice(0, 20) };
  return /no (?:visual )?matches|no results|did not match|未找到|没有找到/i.test(root.innerText)
    ? { matches: [] } : false;
}

type PoolOptions = Pick<Options, 'launch' | 'timeoutMs'> & { idleMs?: number };
type Picker = { page: Page; file: Locator };
const unavailable = () => new LensFailure('Google Lens 网页暂时不可用，请检查浏览器和网络或稍后重试。');
const safeError = (cause: unknown) => cause instanceof LensFailure ? cause : unavailable();

class LensSlot implements Guard {
  ready = false;
  uploaded = false;
  private authorized: (() => boolean) | undefined;
  private browser?: Browser;
  private closing?: Promise<void>;
  private timer: NodeJS.Timeout;
  private readonly interrupted = Promise.withResolvers<null>();
  private readonly picker: Promise<Picker | null>;
  readonly warmed: Promise<boolean>;

  constructor(
    launch: NonNullable<Options['launch']>, private readonly timeout: number, idleMs: number,
    private readonly onStop: (slot: LensSlot, error?: LensFailure) => void,
    private readonly onClose: (slot: LensSlot) => void,
  ) {
    this.timer = setTimeout(this.expire, timeout);
    this.picker = Promise.race([this.open(launch), this.interrupted.promise]);
    this.warmed = this.picker.then(picker => {
      if (this.closing || !picker) return false;
      if (!this.authorized) {
        clearTimeout(this.timer);
        this.timer = setTimeout(() => this.stop(), idleMs);
        this.timer.unref();
      }
      return true;
    }, async cause => { await this.stop(safeError(cause)); return false; });
  }

  private expire = () => this.stop(new LensFailure('Google Lens 搜索超时，请稍后再试。'));
  current = () => !this.closing && this.authorized?.() === true;

  stop = (error?: LensFailure): Promise<void> => {
    if (this.closing) return this.closing;
    clearTimeout(this.timer);
    this.authorized = undefined;
    this.closing = Promise.resolve().then(() => this.browser?.close()).catch(() => undefined)
      .finally(() => this.onClose(this));
    this.onStop(this, error);
    if (error) this.interrupted.reject(error);
    else this.interrupted.resolve(null);
    return this.closing;
  };

  private async open(launch: NonNullable<Options['launch']>) {
    const browser = await launch(launchOptions(this.timeout));
    if (this.closing) { await browser.close(); return null; }
    this.browser = browser;
    const disconnected = () => { void this.stop(unavailable()); };
    browser.once('disconnected', disconnected);
    const page = await browser.newPage({ locale: 'en-US', serviceWorkers: 'block', acceptDownloads: false });
    page.once('crash', disconnected);
    page.once('close', disconnected);
    await protectPage(page, this);
    await page.goto(HOME, { waitUntil: 'load' });
    await checkChallenge(page);
    const button = page.locator('[aria-label="Search by image"], [aria-label="按图搜索"]').first();
    await button.click({ timeout: 5000 });
    const file = page.locator('input[type=file][name=encoded_image]').first();
    await file.waitFor({ state: 'attached', timeout: 8000 });
    return { page, file };
  }

  private async submit(buffer: Buffer, limit: number) {
    const picker = await this.picker;
    if (!picker || !this.current()) return null;
    const { page, file } = picker;
    await checkChallenge(page);
    if (new URL(page.url()).origin !== new URL(HOME).origin || !this.current()) return null;
    const ext = imageExtension(buffer);
    this.ready = true;
    await file.setInputFiles({ name: 'image.' + ext, mimeType: 'image/' + ext, buffer });
    const handle = await page.waitForFunction(readLensPage, undefined, { polling: 250 });
    const data = await handle.jsonValue();
    if (!data || !this.current()) return null;
    if ('verification' in data) throw challenge();
    if (!this.uploaded) return null;
    return formatDetection({ pagesWithMatchingImages: data.matches }, '', limit, 'Google Lens');
  }

  async claim(buffer: Buffer, { current = () => true, signal, maxResults }: Options) {
    this.authorized = () => !signal?.aborted && current();
    clearTimeout(this.timer);
    this.timer = setTimeout(this.expire, this.timeout);
    const cancel = () => { void this.stop(); };
    signal?.addEventListener('abort', cancel, { once: true });
    const limit = Math.min(5, Math.max(1, Math.round(Number(maxResults) || 3)));
    try {
      return await Promise.race([this.submit(buffer, limit), this.interrupted.promise]);
    } catch (cause) {
      throw safeError(cause);
    } finally {
      signal?.removeEventListener('abort', cancel);
      await this.stop();
    }
  }
}

async function checkChallenge(page: Page) {
  const state = await page.evaluate(readLensPage);
  if (state && 'verification' in state) throw challenge();
}

// Idle slots never contain an image or callback. Claims detach synchronously
// and discard the entire browser (including cookies) on every outcome.
export function createLensPool({ launch = launchBrowser, timeoutMs, idleMs = 90_000 }: PoolOptions = {}) {
  const timeout = Math.min(30000, Math.max(1, Number(timeoutMs) || 25000));
  const active = new Set<LensSlot>();
  let idle: LensSlot | null = null;
  let failure: { error: LensFailure; expires: number } | null = null;
  function prepare() {
    const slot = new LensSlot(launch, timeout, idleMs, (stopped, error) => {
      if (idle !== stopped) return;
      idle = null;
      if (error) failure = { error, expires: Date.now() + idleMs };
    }, closed => active.delete(closed));
    active.add(slot);
    return slot;
  }
  function prewarm() {
    failure = null;
    idle ??= prepare();
    return idle.warmed;
  }
  async function search(options: Options = {}) {
    const { buffer, current = () => true, signal } = options;
    validateSearchImage(buffer);
    if (signal?.aborted || !current()) { await idle?.stop(); return null; }
    const previous = failure;
    failure = null;
    if (previous && previous.expires > Date.now()) throw previous.error;
    const slot = idle ?? prepare();
    idle = null;
    return slot.claim(buffer, options);
  }
  async function close() {
    failure = null;
    await Promise.all(Array.from(active, slot => slot.stop()));
  }
  return { prewarm, search, close };
}

export function searchGoogleLens(options: Options = {}) {
  return createLensPool(options).search(options);
}
