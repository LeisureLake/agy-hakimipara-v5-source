// Partial ports stay on this list until every supported entry point can be
// built without copying the corresponding baseline module.
interface Boundary {
  implementations: readonly string[];
  reason: string;
}
const boundaries: ReadonlyMap<string, Boundary> = new Map([
  [
    'sidecars/pet/lib/ls-client.mjs',
    {
      implementations: ['sidecars/pet/lib/host-client.mjs'],
      reason: '桌宠由宿主提供本机连接时使用新版。独立启动时的自动发现仍由旧版处理。',
    },
  ],
  [
    'sidecars/wechat-bridge/bridge.mjs',
    {
      implementations: ['src/v5/wechat-bridge.js'],
      reason: '新版可在控制台启用，支持文字、消息回执与会话映射。旧版仍为默认值，保留原有本地图片处理。',
    },
  ],
  [
    'src/agy/bot-home-isolation.js',
    {
      implementations: ['src/v5/agy-home-paths.js', 'src/v5/agy-home-runtime.js'],
      reason: '目录校验、独立进程环境及交互式登录已迁移。凭据检查与同步仍由旧版处理。',
    },
  ],
  [
    'src/client-ls/model-catalog-and-bootstrap.js',
    {
      implementations: ['src/v5/client-models.js', 'src/v5/client-session.js', 'src/v5/host-rpc.js'],
      reason: '模型目录、配额、会话初始化及归档已迁移。独立版支持宿主授权 RPC，普通版保留原客户端自动发现与传输。',
    },
  ],
  [
    'src/social-video-extractor.js',
    {
      implementations: [
        'src/v5/public-video.js',
        'src/v5/public-video-request.js',
        'src/v5/social-video-format.js',
      ],
      reason: '公开媒体和指定解析器使用新版。特定平台链接仍走旧版，旧缓存可以双向读取。',
    },
  ],
  [
    'src/tts-engine.js',
    {
      implementations: ['src/v5/tts-core.js'],
      reason:
        '合成调度、九种其他引擎、音频验证和缓存使用新版。Edge 支持宿主注入语音服务，未注入时仍用旧版。',
    },
  ],
]);

export function describeCompatibility(files: readonly string[]) {
  return files.map((file) => {
    const boundary = boundaries.get(file);
    if (!boundary) throw Error('缺少 TypeScript 实现，已停止构建以避免静默回退到 4.9.10 ' + file);
    return { file, ...boundary };
  });
}
