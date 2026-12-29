import type { CommandContext, Plugin } from './sdk.d.ts';

export default {
  id: 'hello-hakimi',
  name: '初次见面',
  description: '仅响应 /hello-kit 测试命令',
  version: '1.0.0',
  module: 'daily',
  capabilities: [],
  menuCommands: [{ command: '/hello-kit', description: '查看欢迎语' }],
  settings: [{ key: 'note', type: 'text', label: '欢迎语', default: '你好，插件作者！' }],
  commands: {
    '/hello-kit': ({ config, rawText }: CommandContext) => {
      if (rawText.trim() !== '/hello-kit') return { handled: false };
      return { handled: true, reply: String(config.note || '你好，插件作者！') };
    },
  },
} satisfies Plugin;
