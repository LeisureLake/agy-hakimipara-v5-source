# 5.0.0-alpha.1 独立版验收记录

**原版 196 组回归现已 196/196 全部通过（0 失败，0 超时），退出码为 0。**

## 可复现的检查

| 命令 | 本轮结果 | 实际检查范围 |
| --- | --- | --- |
| `npm run build` | 构建成功 | `Checked exports: 2388`，414 个 TypeScript 模块与 6 个兼容保留模块 |
| `npm run build:standalone` | 构建成功 | 420 个基线 JS/MJS 入口、51 个辅助文件和 28 个新增内部模块均由 TypeScript 编译（`499 omitted: 0`） |
| `npm test` | 343/343 | 普通版及 TypeScript 单元测试，覆盖多平台公开视频、微博 TV `1034:fid` 与认证重定向拦截 |
| `npm run test:standalone` | 120/120 | 主程序依赖加载、安装文件、工具、AGY 隔离目录白名单同步、微信模拟驱动、合成数据往返、消息、记忆和 SQLite 磁盘备份恢复 |
| `npm run regression:standalone` | 196/196 | 使用独立版的临时副本运行 4.9.10 的全部原测试、夹具与测试辅助代码 |

环境为 Windows、Node.js 24，并发数 2，单组上限 90 秒。原测试从项目保留的 4.9.10 基线读取，校验摘要后放入临时目录。回归未使用普通版 `.runtime` 中的业务模块。

## 已完成修复

- **AGY 桌面登录态白名单同步与识别**：在 [bot-home-isolation.ts](../src/core/agy/bot-home-isolation.ts) 中恢复凭据扫描（含 Windows `.pbtxt` 状态文件）、`0o700`/`0o600` 原子白名单复制、`settings.json` 第三方扩展字段剥离与 `antigravity-cli` 镜像，保留 `setAgyLoginStatusProvider` 覆盖能力；返回 `interactiveOnly: false` 并同步调整 [console-admin-transports-and-roles.ts](../src/core/routes/console-admin-transports-and-roles.ts)、[bridge.ts](../src/core/bridge.ts)、[doctor.ts](../src/core/doctor.ts) 与 [onboarding.ts](../src/public/views/onboarding.ts) 的门控判断。`test-second-batch-p6.mjs`、`test-issues-46-47-and-slang-datadir.mjs`、`test-v452-meme-and-bugfixes.mjs` 均已通过。
- **微信本地 `.dat` 原图分级恢复与 Windows UIA 驱动调用**：在 [bridge.mts](../src/sidecars/wechat-bridge/bridge.mts) 中补回调用 `win-uia.ps1` 的 `-ExecutionPolicy Bypass` 参数，恢复 `decodeWeChatDat` 单字节 XOR 解码及 `MsgAttach` 的 `Image`/`Thumb` 分级唯一原图选择（保留 `readMedia` 与 `WECHAT_PLAIN_IMAGE_DIR` 优先路径及防猜图保护）；增加 `OneBotReverseWsClient.close()` 与 `weChatFilesRoots` 注入支持，并兼容未设置明文目录时的 `base64://` 发送。`test-second-batch-p5.mjs` 与 `test-wechat-bridge.mjs` 均已通过。
- **多平台社交视频与微博 TV（`1034:fid`）解析**：在 [public-video-request.ts](../src/core/v5/public-video-request.ts) 中扩展 `POST`、自定义请求头/请求体与响应头回传，保留 `passport.weibo.com?url=` 公网解包 SSRF/DNS 校验与普通登录页重定向 `SSRF_BLOCKED` 拦截；在 [public-video.ts](../src/core/v5/public-video.ts) 中补齐微博 `t.cn` 短链与转发帖、按 `fetchFn` 隔离缓存的访客 `SUB` Cookie 与 `1034:fid` `Component_Play_Playinfo` 接口（含清晰度排序与超体积自动回退），以及 B 站 `b23.tv`/`bili2233.cn` 短链、小红书 `masterUrl`、抖音 `_ROUTER_DATA`、X/Twitter `api.fxtwitter.com`。`test-social-video-extractor.mjs`（4/4）与 `test-v456-audit-and-first-output-stall.mjs` 均已通过。
- **旧版 Edge `Sec-MS-GEC v2` 令牌接口**：在 [tts-engine.ts](../src/core/tts-engine.ts) 中恢复 `generateSecMsGecV2` 纯算法确定性令牌实现，保持 `createAzureSpeechProvider` / `synthesizeEdgeTts` / `renderEdgeVoice` / `synthesizeSpeech` 既有授权回调与 Azure Speech 行为不变。`test-tts-engine.mjs`（7/7）已完整通过。
- **5.0 测试同步**：更新 [standalone.test.ts](../src/standalone.test.ts)、[typed-hosts.test.ts](../src/tests/typed-hosts.test.ts)、[wechat-bridge-v5.test.ts](../src/tests/wechat-bridge-v5.test.ts) 与 [standalone-media.test.ts](../src/tests/standalone-media.test.ts) 覆盖全部恢复行为。

## 剩余失败套件

无（`0 / 196` 失败，`0 / 196` 超时）。

## 数据与发布限制

[SQLite 磁盘演练](../src/standalone.test.ts) 在临时目录中用 4.9.10 创建数据库，向 WAL 写入群聊消息后通过 SQLite 在线备份接口生成快照。5.0 独立版重新打开原库并追加消息，切回 4.9.10 后能检索到两条消息。另用 4.9.10 打开快照，仅检索到升级前的消息。各阶段的完整性与外键检查均通过。

已用临时样本检查未知配置字段、黑话、角色卡、会话标识、群聊记录、记忆、旧同步时间戳和 SQLite 数据。未在实际生产库上演练升级或回滚，未使用真实账号验证 QQ、微信、云端语音及客户端联动。原生驱动、非 JavaScript 启动器、静态资源和第三方依赖仍然存在。请保留原版及数据备份。

[独立版文件清单](../dist/standalone.json) 和 [原版逐套件结果](../dist/regression-standalone.json) 在本地命令执行后生成。
