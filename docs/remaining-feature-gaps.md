# HAKIMI☆PARA 5.0 独立版尚未恢复的功能

对照版本为 4.9.10，检查对象为 5.0.0-alpha.1 独立版（`.runtime-ts`）。

**原版 196 组回归现已 196/196 全部通过（0 失败，0 超时）。** 此前记录的 5 类功能差异（7 组失败回归）均已补齐。

## 已恢复功能（原 7 组失败回归已全部通过）

| 功能 | 恢复内容 | 通过的原版套件 |
| --- | --- | --- |
| AGY 桌面登录态白名单同步与识别 | [隔离目录实现](../src/core/agy/bot-home-isolation.ts) 恢复凭据文件（含 Windows `.pbtxt` 状态文件）识别、白名单原子同步、`settings.json` 第三方字段剥离及 `antigravity-cli` 镜像，并同步恢复 [控制台路由](../src/core/routes/console-admin-transports-and-roles.ts)、[启动逻辑](../src/core/bridge.ts)、[医生检查](../src/core/doctor.ts) 与 [引导页](../src/public/views/onboarding.ts) 的 `interactiveOnly` 门控。 | `test-second-batch-p6.mjs`、`test-issues-46-47-and-slang-datadir.mjs`、`test-v452-meme-and-bugfixes.mjs` |
| 微信本地 `.dat` 原图分级恢复 | [微信桥](../src/sidecars/wechat-bridge/bridge.mts) 恢复 `decodeWeChatDat` 单字节 XOR 图片解码与 `MsgAttach` 分级唯一原图/缩略图匹配（保留 `readMedia` 回调与 `WECHAT_PLAIN_IMAGE_DIR` 明文目录优先级及防猜图安全边界）。 | `test-second-batch-p5.mjs` |
| Windows 微信原生 UIA 驱动调用 | [微信桥](../src/sidecars/wechat-bridge/bridge.mts) 在调用 `win-uia.ps1` 时补回 `-ExecutionPolicy Bypass`，并恢复 `OneBotReverseWsClient.close()` 与未配置明文目录时的 `base64://` 图片发送兼容。 | `test-wechat-bridge.mjs` |
| 多平台社交视频与微博 TV（`1034:fid`）解析 | [请求模块](../src/core/v5/public-video-request.ts) 支持 `POST` / 自定义请求头 / 请求体及响应头回传，保留 `passport.weibo.com?url=` 公网解包校验与普通认证页重定向 `SSRF_BLOCKED` 拦截；[视频提取器](../src/core/v5/public-video.ts) 补齐微博 `t.cn` 短链、转发帖、按 `fetchFn` 隔离缓存的访客 `SUB` Cookie 与 `1034:fid` 组件接口（含清晰度排序与超体积自动回退），以及 B 站 `b23.tv`/`bili2233.cn` 短链、小红书 `masterUrl`、抖音 `_ROUTER_DATA`、X/Twitter `api.fxtwitter.com`。 | `test-social-video-extractor.mjs`（4/4）、`test-v456-audit-and-first-output-stall.mjs` |
| 旧版 Edge `Sec-MS-GEC v2` 令牌接口 | [语音引擎](../src/core/tts-engine.ts) 恢复 `generateSecMsGecV2` 纯算法确定性令牌实现，不再抛出 `ERR_UNSUPPORTED_EDGE_AUTH`；实际 Edge 语音合成继续支持宿主 `edgeProvider`、官方 Azure Speech 与系统语音回退。 | `test-tts-engine.mjs`（7/7） |

## 独立版架构与发布边界

- **桌宠与客户端连接**：独立版保持由宿主显式授权传入本地服务地址与传输回调，未连接时桌宠离线，客户端可选 CLI 模式；不扫描本机未公开进程或注册文件内容。
- **Edge 语音合成路径**：`generateSecMsGecV2` 令牌生成接口已恢复兼容；`synthesizeEdgeTts` / `synthesizeSpeech` 仍通过宿主提供的 `edgeProvider` 或环境变量 `AZURE_SPEECH_REGION` / `AZURE_SPEECH_KEY` 调用官方 Azure Speech REST 服务，未配置时可启用 `fallbackToSystem` 回退系统语音。
- **数据兼容与尚未验证项**：已用临时样本检查未知配置字段、黑话、角色卡、会话标识、群聊记录、记忆、旧同步时间戳、SQLite 数据、AGY 隔离目录白名单同步与微信 `.dat` 分级解码。尚未验证生产库升级与回滚、真实 QQ / 微信账号收发、云端语音与真实客户端联动。升级前请保留 4.9.10 和原始数据备份，并在副本上完成演练。

## 复核方式

在项目根目录执行：

```powershell
npm run regression:standalone
```

详见[独立版验收记录](standalone-verification.md)和[本地生成的逐组结果](../dist/regression-standalone.json)。
