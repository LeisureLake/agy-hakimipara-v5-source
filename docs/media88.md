# 第 88 轮 · 生图、空间与语音

本轮仅使用合成数据和本地替身，未连接真实账号、发送 QQ 消息或提交付费请求。复跑方法为在仓库根目录使用 Node 24 完成独立构建后运行 `node --test tools/audit-media88.test.mjs`。本轮开发环境为 Windows x64、Node v24.23.0，源码加载器隔离执行 6 项全部通过。最终构建及完整原测以本轮总报告为准。

## 变更与证据

| 需求 | 行为及接入文件 | 验证、限制 |
|---|---|---|
| [#352](https://github.com/LeisureLake/agy-hakimipara/issues/352) 生图回退 | 生图工作室新增 AGY 与 Codex CLI 互相回退、末级兼容 API 两个独立开关。默认关闭。接入工作室配置、QQ 触发提示与工具、穿搭提取和空间动态配图。单次任务每通道至多一次，成功即停，实际发送及额度记录仍在生成链外。 | 缺失回退模块的初始测试失败。已验证 503、超时、取消、全部失败、授权变化、首个成功及原生输出文件的会话和新鲜度。只取对应会话目录内当次新图，不采用模型回传的任意路径。原生实机工具可用性、生成目录和多参考图仍待验。 |
| [#336](https://github.com/LeisureLake/agy-hakimipara/issues/336) 定时说说 | 空间页可分别启用主模型撰稿和原生配图，允许选择日程与穿搭、显式公开的全局记忆。取消读取整个 SQLite 最近事实及原始角色卡。循环使用六类话题，比较当前进程最近五条内容的连续双字重叠率。动态生成失败只发文字，显式图库和自拍选项保留。 | 同一模拟调度样本原先并发和重复调用共投递三次，修改后一次。验证仅含获准的公开素材，日程关闭后不带入相关文本，失效配图不会换成旧图。近期文本去重窗口不跨重启，原有按日发送账本继续生效。 |
| [#354](https://github.com/LeisureLake/agy-hakimipara/issues/354) 空间巡检 | 可选主模型和识图，默认维持纯文本。沿用空间合法图片域名与安全下载，限定 HTTPS、不跟随跳转、至多两张、每张 1 MiB、共用 5 秒取图预算。辅助 OpenAI 兼容通道使用图片内容段，带图请求不跨供应商重试。主模型用独立桌面会话和临时图片目录。 | 已验证域名和坏图过滤、图文请求、模型拒绝图片时降级文本、纯图无法判定时跳过、取消和 Lite 拒绝巡检。主模型以本地图片引用形式提供素材，需验收桌面端确实读取和理解图片。没有确认视觉理解时，不以文本回答代替通过。 |
| [#351](https://github.com/LeisureLake/agy-hakimipara/issues/351) Vertex AI | 语音面板的 Gemini 引擎提供 AI Studio 和 Vertex AI 选择。仅当明确选择 Vertex 时从桥接进程环境变量 GOOGLE_APPLICATION_CREDENTIALS 指定的服务账号文件读取授权，项目优先使用 GOOGLE_CLOUD_PROJECT。禁止网页传入凭据文件路径，忽略自定义令牌服务器与 AI Studio Base URL。服务账号和令牌不保存到用户配置。 | 变更前缺少 API Key 会失败。已以临时生成的本地测试密钥及模拟传输测试刷新合并、到期、一次 401 重试、503 脱敏、区域与请求字段、PCM 封装及 AI Studio 兼容。真实项目 IAM、额度和实际播放待验。 |

语音生成的模型、区域、字段和音频依据 [Google Cloud Gemini TTS 官方接口说明](https://docs.cloud.google.com/gemini/platform/models/text-to-speech)。使用 Gemini 3.8 Flash TTS 或 Flash-Lite TTS，默认为 global，us 和 eu 使用专用多区域端点。单次生成读取 WAV，兼容将 16 位单声道 PCM 封装为 WAV。没有更改旧版 AI Studio 的交互端点。

## 文件索引

- 生图逻辑位于 `src/core/v5/studio-fallback.ts`、`image-generation.ts`、`ref-image-settings.ts`、`ref-image-routes.ts`、`social-prompt.ts` 和 `src/core/bridge/v5-wake-media-hints.ts`。
- 空间接入 `src/core/bridge/companion-and-slow-runtime.ts`、`v5-companion-qzone.ts`、`v5-companion-contracts.ts`，模型及下载共用 `src/core/v5/qzone-media.ts`、`qzone-client-services.ts`、`semantic-provider.ts`、`src/core/routes/qzone.ts`、`src/core/semantic-backend.ts`、`semantic-backend-operations.d.ts`。
- 语音使用 `src/core/v5/vertex-tts.ts`、`tts-platforms.ts`、`tts-config.ts` 和 `src/core/tts-engine.ts`。
- 控制台入口在 `resources/public/partials/05-persona-studio.html`、`07-social-engine.html` 和 `src/public/views/` 下的 `studio-and-shared-ops.ts`、`v5-studio-editor.ts`、`social-v2-addons.ts`、`social-v2-tts.ts`。

## 实机验收与回退

1. 只在已授权隔离环境使用测试账户。确认旧配置读取后新增选项默认不改变原有配置结构。打开、保存并刷新对应页面，切回关闭后再次验证。
2. 分别选择 AGY、Codex 为主生图，关闭末级接口并模拟主通道故障，确认未向外部接口提交。仅在单独授权后测试末级兼容 API。记录通道顺序、请求次数、最终投递数及额度扣减。已被远端接收但本地超时的生成请求可能仍计费，不能保证远端撤销。
3. 在独立空间测试环境使用不同颜色及形状的合成配图验证纯图和图文理解。确认日程、全局记忆开关边界，验证暂停、撤销及 Lite 保持安静。外部可见的发布和点赞必须另行授权。
4. 实机语音仅记录区域、模型、HTTP 状态、采样率与能否播放，禁止输出密钥、账号、路径、原始请求或音频内容。
5. 功能回退先关闭回退、空间自动发布和巡检，语音切回 AI Studio。代码回退须还原同版本安装清单及网页资源。保留原内容账本、私有配置与工作室图库，不重放状态不明的外发任务。
