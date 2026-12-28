import { loadRoles } from './roles.js';
import { createServer } from 'node:http';
import { OneBotClient } from '../core/onebot-client.js';
import { once } from 'node:events';
import { join } from 'node:path';

import { existsSync, readFileSync } from 'node:fs';
import { createBasicChat, type Config } from './chat.js';
import { textModel } from './model.js';
type Text = { type: 'text'; data: { text: string } };

const json = (file: string) => JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, '')) as unknown;
export async function startLite(
  root: string,
  options: { port?: number; request?: typeof fetch; env?: NodeJS.ProcessEnv } = {},
) {
  const cfg = json(join(root, 'config.json')) as Config;
  const bot = new OneBotClient({ ...cfg.onebot, strictReversePath: true, reconnect: true });
  const roleFor = loadRoles(root);
  const overrides = join(root, 'lite.json');
  const optionsFile = existsSync(overrides) ? (json(overrides) as Pick<Config, 'agy' | 'allow'>) : {};
  const runtime: Config = {
    ...cfg,
    ...(optionsFile.allow ? { allow: optionsFile.allow, allowAllWhenEmpty: false } : {}),
    ...(optionsFile.agy ? { agy: optionsFile.agy } : {}),
  };
  let reply: ReturnType<typeof textModel> | undefined;
  try {
    reply = textModel(runtime, '', options.request, options.env);
  } catch {
    console.warn('简洁模式等待配置。请填写模型和白名单，保存后重启。配置文件', overrides);
  }
  const canReceive = !!(
    runtime.allow?.private?.length ||
    runtime.allow?.groups?.length ||
    runtime.allowAllWhenEmpty === true
  );
  const ready = Boolean(reply && canReceive);
  let sent = 0,
    overloaded = 0,
    errors = 0;
  const chat = createBasicChat(runtime, {
    reply(lines, signal, target) {
      if (!reply) throw Error('未配置模型');
      const role = roleFor(target.kind, target.id);
      return (role ? textModel(runtime, role, options.request, options.env) : reply)(lines, signal);
    },
    async send({ kind, id, self }, text) {
      const peer = bot.getActivePeerIdentity();
      if (!peer || (peer.selfId && peer.selfId !== self)) throw Error('QQ 连接已切换');
      const msg: Text[] = [{ type: 'text', data: { text } }];
      if (kind === 'group') await bot.sendGroupMessage(id, msg);
      else await bot.sendPrivateMessage(id, msg);
      sent++;
    },
    overloaded() {
      overloaded++;
    },
    fault() {
      errors++;
      console.warn('QQ 文字回复失败，请检查模型与 OneBot 连接。');
    },
  });
  const off = bot.onEvent((e) => {
    if (!ready) return;
    const peer = bot.getActivePeerIdentity();
    if (!peer || (peer.selfId && String(e.self_id) !== peer.selfId)) return;
    void chat.receive(e).catch(() => {
      errors++;
    });
  });
  const server = createServer((req, res) => {
    if (req.method !== 'GET' || req.url !== '/') {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'",
    });
    res.end(`<!doctype html><html lang="zh"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="refresh" content="10"><title>哈基米 · QQ 简洁模式</title>
  <style>body{background:#f4f6f9;color:#1a2838;font:16px/1.8 system-ui;margin:10vh auto;max-width:32rem;padding:1rem}main{background:white;padding:2rem;border-radius:24px;box-shadow:0 8px 30px #192d4610}b{color:#087467}small{color:#536279}h1{margin:.4em 0}hr{border:0;border-top:1px solid #e1e8ef;margin:1.4em auto}</style>
  <main><small>HAKIMI☆PARA　/　5.0</small><h1>QQ 简洁模式</h1><b>● ${!ready ? '未启用回复' : bot.isConnected ? 'OneBot 已连接' : '等待 OneBot 连接'}</b><p>${!reply ? '等待配置模型。将 lite.example.json 复制到启动时显示的数据目录，命名为 lite.json，填入所用模型和白名单，保存后重启。' : !canReceive ? '请填写私聊 QQ 号或群号白名单，保存后重启。' : '支持白名单私聊、群聊 @ 和文字回复。'}</p><hr>已发送 ${sent}　处理中 ${chat.pending()}　失败 ${errors}　过载拒绝 ${overloaded}<p><small>仅保留本次运行的短期对话。每 10 秒自动刷新。</small></p></main></html>`);
  });
  server.on('upgrade', (req, socket, head) => {
    if (!ready || req.headers.origin || !bot.handleUpgrade(req, socket, head)) socket.destroy();
  });
  const close = () => {
    off();
    chat.close();
    bot.close();
    server.close();
    server.closeAllConnections();
  };
  try {
    server.listen(options.port ?? cfg.consolePort ?? 35120, '127.0.0.1');
    await once(server, 'listening');
    if (ready) await bot.connect();
    const address = server.address();
    if (!address || typeof address === 'string') throw Error('无法获取监听地址');
    return { port: address.port, close };
  } catch (e) {
    close();
    throw e;
  }
}
