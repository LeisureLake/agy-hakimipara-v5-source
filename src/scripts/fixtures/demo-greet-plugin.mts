export default {
  id: 'demo-greet',
  name: 'Demo Greet',
  version: '1.0.0',
  commands: [
    {
      trigger: '/greet',
      description: 'greet test',
      handler: async ({ argsText }: { argsText?: string }) => `喵呜你好：${argsText || '群友'}`,
    },
    {
      trigger: '/slowop',
      description: 'timeout test',
      handler: async () => new Promise<never>(() => {}),
    },
  ],
  hooks: {
    onMessageSummary: async ({ count }: { count?: number }) => ({ taggedCount: (count || 0) + 1 }),
  },
};
