import { McpServer, ResourceTemplate } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ConsoleServices } from '../mcp-console-app-contracts.js';
import { z } from 'zod';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import type { ConsoleStatus } from '../mcp-console-app-contracts.js';
import { validateExternalHttpUrl, launchSystemBrowserUrl } from './console-browser.js';

export const CONSOLE_APP_URI = 'ui://qq-cat/console.html';

export const STABLE_HAKIMI_APP_URI = 'ui://hakimipara/console.html';

export function registerConsoleResources(
  server: McpServer,
  uiHash: string,
  { withTrackedRpc, buildLatestMcpConsoleHtml }: ConsoleServices,
) {
  const versionedAppUri = `ui://hakimipara/console-${uiHash}.html`;
  const uiResourceMeta = {
    ui: {
      prefersBorder: false,
    },
    'com.google.antigravity/ui': {
      appOrigin: 'agy-mcp-app',
    },
  };

  // 1. 注册恒定不变的主入口 URI 与兼容固定 URI（确保热更新 RefreshMcpServers 后客户端缓存的 URI 永远有效）
  for (const [resName, resUri] of [
    ['qq-cat-console-ui', CONSOLE_APP_URI],
    ['hakimipara-console-ui', STABLE_HAKIMI_APP_URI],
    [`hakimipara-console-ui-${uiHash}`, versionedAppUri],
  ] as const) {
    server.registerResource(
      resName,
      resUri,
      {
        title: 'AGY哈基米控制台',
        description:
          'AGY哈基米控制台（作者：Bilibili 陆嘉静）—— 可视化管理面板，支持 OneBot 机器人接入、B站扫码接入、白名单、角色卡与实时思考围观。',
        mimeType: 'text/html;profile=mcp-app',
        _meta: uiResourceMeta,
      },
      withTrackedRpc(async () => ({
        contents: [
          {
            uri: resUri,
            mimeType: 'text/html;profile=mcp-app',
            text: await buildLatestMcpConsoleHtml(),
            _meta: uiResourceMeta,
          },
        ],
      })),
    );
  }

  // 2. 通配兼容任意历史版本缓存的 ui://hakimipara/console-<oldHash>.html，免重启客户端原地无缝恢复！
  server.registerResource(
    'hakimipara-console-ui-wildcard',
    new ResourceTemplate('ui://hakimipara/{entry}', { list: undefined }),
    {
      title: 'AGY哈基米控制台 (兼容路由)',
      description: '兼容热更新前客户端已缓存的历史版本化控制台 URI。',
      mimeType: 'text/html;profile=mcp-app',
      _meta: uiResourceMeta,
    },
    withTrackedRpc(async (uri: URL) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: 'text/html;profile=mcp-app',
          text: await buildLatestMcpConsoleHtml(),
          _meta: uiResourceMeta,
        },
      ],
    })),
  );
}

export function registerConsoleEntry(
  server: McpServer,
  { withTrackedRpc, forwardToLocalBridgeLatest, guardMcpProxyToolPayload }: ConsoleServices,
) {
  const PAGE_ALIASES: Record<string, string> = {
    roles: 'persona',
    role: 'persona',
    v2: 'social-v2',
    v1: 'social-v1',
    bili: 'bilibili',
    b站: 'bilibili',
    dy: 'douyin',
    douyin: 'douyin',
    抖音: 'douyin',
  };

  server.registerTool(
    'open_qq_cat_console',
    {
      title: 'AGY哈基米控制台',
      description:
        '在客户端打开 AGY哈基米控制台（配置 OneBot 机器人、B 站扫码接入、勾选白名单、编辑角色卡与实时围观思考流）。',
      inputSchema: z.object({
        page: z
          .string()
          .optional()
          .describe('可选初始页面，如 overview / onboarding / bilibili / douyin / live / persona'),
      }),
      _meta: {
        ui: {
          resourceUri: STABLE_HAKIMI_APP_URI,
          visibility: ['model', 'app'],
        },
        'com.google.antigravity/ui': {
          entrypoints: [{ type: 'global', title: 'AGY哈基米控制台' }],
        },
      },
    },
    withTrackedRpc(async ({ page }: { page?: string | undefined } = {}): Promise<CallToolResult> => {
      const rawPage = String(page || '')
        .trim()
        .toLowerCase();
      const resolvedPage = PAGE_ALIASES[rawPage] || rawPage || 'overview';
      const statusRes = await forwardToLocalBridgeLatest({ reqPath: 'api/status', method: 'GET' });
      const st = (statusRes.json || {}) as ConsoleStatus;
      const summary = {
        opened: true,
        page: resolvedPage,
        onebotConnected: Boolean(st.onebot?.connected),
        bilibiliLoggedIn: Boolean(st.bilibili?.loggedIn),
        mode: st.mode || 'reserved2',
        role: st.role || '默认人格',
        engine: st.agy?.backend || 'client-ls',
      };
      return {
        content: [
          {
            type: 'text',
            text: `已打开 AGY哈基米控制台（OneBot: ${summary.onebotConnected ? '已连接' : '待连接'}，B站: ${summary.bilibiliLoggedIn ? '已连接' : '待接入'}，引擎: ${summary.engine}，模式: ${summary.mode}）。你也可以随时从客户端左侧主栏直接点击「AGY哈基米控制台」全屏打开。`,
          },
        ],
        structuredContent: summary,
      };
    }),
  );

  server.registerTool(
    'qq_cat_api_proxy',
    {
      title: 'QQ Cat Console Internal API Proxy',
      description: 'Internal app-only RPC bridge for the QQ Cat Console UI.',
      inputSchema: z.object({
        path: z.string(),
        method: z.string().optional(),
        body: z.string().optional(),
      }),
      _meta: {
        ui: {
          visibility: ['app'],
        },
      },
    },
    withTrackedRpc(
      async ({
        path: reqPath,
        method,
        body,
      }: {
        path: string;
        method?: string | undefined;
        body?: string | undefined;
      }) => {
        const res = await forwardToLocalBridgeLatest({ reqPath, method, rawBody: body });
        return guardMcpProxyToolPayload(res);
      },
    ),
  );
}

export function registerBrowserActions(
  server: McpServer,
  { withTrackedRpc, openExternalBrowserConsole }: ConsoleServices,
) {
  server.registerTool(
    'qq_cat_open_browser',
    {
      title: 'Open Console in System Browser',
      description:
        'Internal app-only helper to open the passwordless full-screen console in the system browser.',
      inputSchema: z.object({
        clientHandlesOpen: z.boolean().optional(),
      }),
      _meta: {
        ui: {
          visibility: ['app'],
        },
      },
    },
    withTrackedRpc(
      async ({
        clientHandlesOpen = false,
      }: { clientHandlesOpen?: boolean | undefined } = {}): Promise<CallToolResult> => {
        const res = await openExternalBrowserConsole({ clientHandlesOpen });
        return {
          content: [{ type: 'text', text: JSON.stringify(res) }],
          structuredContent: res,
        };
      },
    ),
  );

  server.registerTool(
    'qq_cat_open_external_url',
    {
      title: 'Open External HTTPS URL',
      description: 'Internal app-only helper to open an external HTTPS link in the system browser.',
      inputSchema: z.object({
        url: z.string(),
      }),
      _meta: {
        ui: {
          visibility: ['app'],
        },
      },
    },
    withTrackedRpc(async ({ url }: { url: string }): Promise<CallToolResult> => {
      const check = validateExternalHttpUrl(url);
      if (!check.ok) {
        const errRes = { ok: false, error: check.error };
        return {
          content: [{ type: 'text', text: JSON.stringify(errRes) }],
          structuredContent: errRes,
        };
      }
      const launched = launchSystemBrowserUrl(check.url);
      const res = launched
        ? { ok: true, url: check.url, openedByServer: true }
        : { ok: false, error: '无法在系统浏览器中打开该链接' };
      return {
        content: [{ type: 'text', text: JSON.stringify(res) }],
        structuredContent: res,
      };
    }),
  );
}
