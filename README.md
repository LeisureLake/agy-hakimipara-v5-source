# HAKIMI☆PARA 5.0.0-alpha.1

5.0 独立版和 4.9.10 兼容版并行维护。独立版不依赖 compat 构建或启动，196 组原版回归现已全部通过（仍未进行生产库与真实账号全链路演练）。请保留旧环境和备份。5.0 独立版默认拒绝从原版仓库在线更新。AGY 插件发布配置仍指向原渠道，验证环境中不要执行在线更新。

## TypeScript 独立版

在项目根目录使用 Node.js 24。构建会组装 .runtime-ts，并从锁文件安装依赖。

```powershell
npm ci
npm run build:standalone
npm run start:standalone
```

[构建清单](dist/standalone.json) 分列 420 个基线模块、51 个辅助文件、1 个桌面 CommonJS 入口及新增内部文件。内部文件以清单中的 `additions` 为准。辅助文件包括 40 个工具、基准和测试辅助脚本、8 个市场插件文件、2 个模组文件和 1 个工作区守卫。原有六个入口按原路径编译，静态文件、安装清单、原生驱动与启动器位于 resources。清单统计不包括第三方依赖或系统脚本。普通版使用 npm start，仍会装入 4.9.10 的六个原入口。启动时优先使用 QQ_CAT_DATA_DIR，默认共用 .data/start。请勿让两个进程同时写同一数据目录。

### 独立版更新

仅在已有可信的独立发行仓库时配置 `updater.repo`（格式为 `组织名/仓库名`）。未配置、指向原版仓库、目标目录含旧版安装或无法确认远端为 5.x 时，内置更新器会停止。安装前还会检查暂存包的名称和主版本。仓库与版本检查不能证明发行者身份，切勿填入未经核实的仓库。保留 4.9.10 时请分别安装，不要覆盖原插件目录。

### 消息积压和会话重置

完整模式的提示队列按会话串行调度。每个会话最多等待 32 项，所有会话合计最多 512 项（含执行中任务）。超出时新请求以 `PROMPT_QUEUE_FULL` 拒绝。清空会话会取消等待项并标记执行项失效，同一会话的新请求等旧任务退出后再执行。已提交给外部服务的请求可能仍会运行，已发送的消息无法通过清空队列撤回。

### 验证

- 构建独立版后执行 `node tools/architecture-audit.mjs`。脚本同时统计主入口与拆分后的装配模块。独立版服务端出现静态导入环时返回非零状态，含类型的源码环单独报告。
- 执行 `node tools/bench-delivery.mjs`，用本地模拟服务检查投递顺序、跨会话并行、过载拒绝和取消后的容量恢复。详见[队列负载测量](docs/delivery-load.md)。

[本轮验收记录与失败套件](docs/standalone-verification.md)

- `npm run test:standalone` 核对独立版静态导入、主程序依赖、微信模拟驱动、授权语音回调和旧数据双向恢复。桥接、群聊历史、记忆和 SQLite 对照测试与普通版有重叠。
- `npm run regression:standalone` 在临时副本中运行全部 196 组旧测试。启动前核对原测试清单、测试文件和夹具摘要。测试代码取自 compat，运行模块取自 .runtime-ts。每组超时 90 秒，任意失败都会返回非零状态。详见 [逐项结果](dist/regression-standalone.json)。
- 对照测试需要保留 compat。请在根目录运行 npm 测试命令，让测试与日常数据隔离。独立发行目录不包含原版回归套件。

### 功能边界

- 桌宠和客户端使用宿主明确授权的本地连接。宿主可调用 `setClientLsHost({ address, fetchImpl })`，传入按优先级排序的列表可指定多窗口，传入 null 撤销。宿主显式提供自定义传输回调和配置目录时，可按注册文件名及修改时间选择窗口。窗口标签只发送给该回调，不建立未授权的网络连接。默认桌面配置只看文件名与修改时间。自定义传输显式提供独立的非默认配置目录时，额外从本目录下的窗口元数据中提取版本号用于兼容旧客户端，不传递其他字段。未识别版本时等待空闲再归档。未连接时桌宠离线，客户端可选 CLI 模式。
- AGY 隔离目录支持白名单同步桌面端登录态与凭据文件（含 Windows `.pbtxt` 状态文件），自动剥离 `settings.json` 中的 `mcpServers`、`hooks`、`plugins`、`extensions` 等第三方字段，并排除 `hooks.json`、第三方插件、`brain/` 与 `daemon/`。控制台会提示隔离目录内已有的插件和钩子文件，宿主仍可通过 `setAgyLoginStatusProvider` 显式覆盖登录状态，也支持终端引导交互式登录。
- 微信桥支持自定义启动器、`readMedia` 授权回调、`WECHAT_PLAIN_IMAGE_DIR`（或 `--plain-image-dir`）明文导出目录，以及 Windows 本地 `MsgAttach` 的 `.dat` 单字节 XOR 原图/缩略图分级唯一匹配。原生 UIA 脚本调用使用 `-ExecutionPolicy Bypass`，无法唯一匹配时保留 `[图片]` 占位符。
- 视频支持公开媒体、网页公开声明的 `VideoObject.contentUrl`、微博公开帖子/转发视频与 `1034:fid`（含 `t.cn` 短链、访客 `SUB` Cookie 与超体积清晰度回退）、小红书公开页 `masterUrl`、抖音公开分享页 `_ROUTER_DATA`、B 站 `b23.tv`/公开单文件视频、X/Twitter `api.fxtwitter.com` 与显式解析器。非解包登录页重定向与内网地址继续触发 `SSRF_BLOCKED`。
- Edge 语音已恢复 `generateSecMsGecV2` 确定性令牌导出以兼容原版接口与测试；实际合成使用宿主提供的 `edgeProvider` 或授权的 Azure Speech 服务（环境变量 `AZURE_SPEECH_REGION` 和 `AZURE_SPEECH_KEY`），未配置时可通过 `fallbackToSystem` 回退系统语音。不要把密钥写进角色卡或提交到仓库。

## QQ 简洁模式

使用 Node.js 24 和 npm。在当前项目目录执行以下命令。已有配置时，初始化不会覆盖它。

```powershell
npm ci
npm run lite -- --init-only
$dataDir = if ($env:QQ_CAT_DATA_DIR -and $env:QQ_CAT_DATA_DIR.Trim()) { $env:QQ_CAT_DATA_DIR.Trim() } else { '.data/start' }
$liteConfig = Join-Path $dataDir 'lite.json'
if (-not (Test-Path -LiteralPath $liteConfig)) { Copy-Item -LiteralPath lite.example.json -Destination $liteConfig }
```

第一次使用时才需要复制示例。下文中的 `.data/start` 是默认数据目录，指定 `QQ_CAT_DATA_DIR` 后请使用启动时显示的目录。编辑 `.data/start/lite.json`，将好友 QQ 号写入 `allow.private`，把群号写入 `allow.groups`，例如 `["12345678"]`。示例两项都为空，默认不回复。设置 `agy.backendMode` 为 `openai-compat` 或 `gemini-api`，在 `agy.externalApi` 中选择对应的模型和地址，密钥使用当前进程的 `HAKIMI_LITE_API_KEY` 环境变量，也可填写对应的 openaiApiKey 或 geminiApiKey。环境变量 HAKIMI_LITE_PROVIDER 可覆盖模型提供方。消息、近期上下文和角色提示会发送给所选模型服务。

运行 `npm run lite`，访问 [本机状态页](http://127.0.0.1:35120/)。OneBot v11 默认反向 WebSocket 地址为 `ws://127.0.0.1:35120/onebot/v11/ws`。连接参数、黑名单和端口读取自 `.data/start/config.json`。若未单独设置 lite.json 中的 agy 或 allow，对应部分沿用主配置，包括主配置中显式打开的空白名单放行选项。简洁模式不调用 AGY CLI。配置变更后请重启。

- 支持私聊和群内直接 @ 机器人的文字消息，按会话排队，处理重复消息与撤回。每个群共用一个上下文，最多保留 6 轮，重启清空。已发出的回复不会自动撤回。
- 按 state/current-role.json 选取 roles 下的角色卡，支持 QQ 好友和群单独设置角色。静默状态下拒绝启动。
- 不启动跨平台桥接、插件、工具调用、主动消息、长期记忆、桌宠及多媒体处理。状态页只显示连接状态和计数。
- 用 Ctrl+C 停止，执行 `npm start` 切回完整模式。两个入口共用 .data/start，请勿同时连接同一机器人。

## 构建与验证

```powershell
npm ci
npm run baseline
npm test
npm run check:compat -- --serial
```

compat 保存 4.9.10 的 8b8878e 基线和本地十个文件的修复。baseline.txt 记录 861 个路径。构建识别 src/core、src/sidecars、src/desktop、src/public、src/hooks 和 src/extensions 中的 TypeScript 模块。服务端与桌宠通过 tsconfig.json 编译，控制台和桌宠渲染脚本使用 tsconfig.browser.json 保留经典脚本和全局接口。构建核对原模块导出名称，组装 .runtime，按锁文件安装依赖，并校验安装清单。src/core/v5 和桌宠新增的内部模块必须登记到 src/core/install-manifest.ts。dist/migration.md 按目录汇总并逐项标记替换状态，dist/migration.json 列出普通版已替换和仍沿用的运行模块。文件数和导出名称不能证明行为等价。不要直接运行生成目录或 compat 中的启动脚本，以免绕过数据目录隔离。

完整模式使用 .data/start，回归使用 .data/check。首次启动完整模式可能调用本机客户端或网络服务，请使用测试账号。简洁模式直接使用 src/core/onebot-client.ts 和原生 Node.js 网络接口。完成根目录 npm ci 后即可启动，无需安装 compat 的依赖。

## 离线数据验证

关闭来源实例并备份后，执行 `npm run snapshot -- "已停服的数据目录"`。来源必须包含 config.json。检测到 `.hakimi-import-pending` 时复制会停止。请保留日志，在原目录启动 5.0 完成恢复，确认数据后停服并重新生成副本。根目录中的 slang.json 和 lite.json 也会随副本保留。固定目标 .data/preview 已存在时拒绝覆盖。副本不会自动启用，绝对路径仍可能指向旧目录。请勿分享 .data。

复制 config.json、roles、state、assets、audio、cat-workspace、extensions 和 mods，保留 WAL。检查复制前后源文件元数据、对比副本与源文件 SHA-256，再在副本上对 db、sqlite、sqlite3 文件执行 quick_check。拒绝目录链接。报告 excluded 列出跳过的顶层项和临时文件，请核对是否包含需要另行迁移的数据。外部路径、系统凭据库和自定义目录尚需单独验证。

## 普通兼容版的迁移状态

基线包含 420 个 JS 和 MJS 文件，含一个示例、一个测试和一个第三方二维码库。当前 414 个由 TypeScript 编译替换，内部模块见普通构建清单的 `additions`。文件数不能证明行为等价。普通构建会更新 [逐项清单](dist/migration.md) 和 [机器可读报告](dist/migration.json)，并核对导出名称。新增未登记的旧版回退会中止构建。

### 普通构建保留的六个兼容模块

下表列出已接入的 TypeScript 代码和保留的原版功能。普通版保留原文件的原因见右栏。构建会检查新实现是否已在安装清单登记。

| 模块 | TypeScript 已接入 | 仍使用 4.9.10 的场景 |
| --- | --- | --- |
| 桌宠 | [宿主连接](src/sidecars/pet/lib/host-client.mts)负责本地 RPC、并发刷新、错误与超时处理 | 独立启动且宿主没有提供连接参数时的自动发现 |
| 微信桌面桥 | [独立入口](src/core/v5/wechat-bridge.ts)负责 Windows 与 macOS 驱动、OneBot 通信、ID 映射、消息回执和模拟驱动 | 原版仍为默认值，保留原有图片处理能力 |
| AGY 独立目录 | [路径校验](src/core/v5/agy-home-paths.ts)与[启动环境](src/core/v5/agy-home-runtime.ts)负责配置选择、隔离进程和交互式登录 | 已有凭据的检查及同步 |
| 客户端会话 | [模型目录、配额及会话](src/core/v5/client-session.ts)负责并发合并、启动、归档和轮询 | 自动发现、底层 RPC 与内置传输层的解析前缓存 |
| 视频 | [公开链接处理](src/core/v5/public-video.ts)负责网页提取、直链、下载、转码和缓存 | 公开页面可使用注入解析器或受限的本地 yt-dlp 元数据解析，拒绝访问时停止 |
| 语音 | [调度与音频处理](src/core/v5/tts-core.ts)负责九种其他引擎、缓存、取消和语音服务回调 | 未指定宿主回调时，Edge 选项使用已配置的 Azure Speech，允许时可回退到系统音色 |

#### 验证微信桌面桥

在控制台微信接入页勾选「使用 5.0 微信桌面桥（试用）」并保存，或将配置中的 `wechat.desktopBridge` 设为 `typescript`。取消勾选即可恢复原版。自定义启动器优先。新版缺少已授权的 `readMedia` 回调时，收到的图片会显示占位文本。需要沿用原图片处理时请保持原设置。

构建后可运行离线环境检查，不需要打开真实微信。

```powershell
node .runtime/src/v5/wechat-bridge.js --check-env --mode mock
```

#### 接入宿主提供的功能

- 桌宠沿用桌面宿主提供的本机地址和连接参数，无需改写配置文件。
- 会话宿主可通过 `createClientSessionApi` 提供授权连接和 RPC 接口。内置客户端的重复轨迹直接复用已解析结果。
- 公开媒体可通过 `extractPublicVideo` 的 `resolver` 参数指定解析器。下载与缓存仍执行大小、时长与目标地址检查。
- 调用 `synthesizeSpeech` 或 `prewarmSpeechSynthesis` 时可通过 `edgeProvider` 传入语音 SDK 回调。回调接收文本、声音、语速、音调与取消信号，返回音频字节。也可用同进程的 `attachEdgeSpeechProvider(provider)` 注册宿主服务，调用返回的清理函数解除注册。用 `edgeSpeechStatus()` 查看来源（host、azure 或 unconfigured），服务连通性仍以试听为准。不同回调和回退策略的缓存隔离，更新后原有 Edge 短句缓存会重新合成。

完整模式仍使用基线运行清单、静态资源及相关依赖。测试仅使用临时目录、模拟服务或离线样本，未用生产数据进行升级回滚，也未进行真实账号联调、发布和长时间运行验证。


## 与旧版行为有差异的修复

私聊交接条数或样本数设为 0 时不带入对应历史。AGY 压缩超时后会保留强制结束计时器，直至子进程退出。媒体预热清空后，旧请求不能写回缓存。对象格式的工具参数与字符串格式一样会遮盖敏感字段。HTTP 请求同步取消时会注销等待回调。

手动压缩后的私聊元数据可以跨重启保留。工具多轮调用会累计缓存和思考用量。共享记忆关闭时写入会明确返回跳过。跑团抽牌结果展示实际牌组名称。微信跑团日志兼容两种写入接口。MCP 结构化请求会发送完整 JSON，保留值为 0 的字段。更新器在判定命令空闲超时前会先处理已到达的输出和退出事件。

## 数据兼容验证范围

下列测试在临时目录或进程内运行。测试样本与生产目录隔离。

| 范围 | 验证内容 |
| --- | --- |
| 配置与 SQLite | 离线复制、未知配置字段、WAL、运行数据库的会话与任务、隐私范围、向量读取与过期写入 |
| 整目录往返 | 4.9.10 写入审批与提醒，5.0 向副本写入新审批并停用提醒，4.9.10 回读第二份副本。逐字节对照配置及自定义文件 |
| 消息 | 私聊与群消息、账号隔离、撤回、回执、去重、会话缓存、UTF-16 边界 |
| 用量 | 基线、重试、淘汰、压缩、重连、账本跨版本重读及价格覆盖 |
| 桌宠 | V1 至 V3 设置、目录重定向、模型选择和额度显示 |
| 扩展 | 定时限额、运行中停用、回复回调、菜单、慢钩子冷却 |
| 客户端 | 会话登记与进度文件升级回读、重启中断任务和错过的提醒 |
| 成语与求真 | 内置词典逐条比对、自定义词典合并与替换、历史与缓存 |
| 控制台 | 脚本热加载、多个标签页的状态订阅与回收、模型设置、图片分块 |
| 远程任务 | 中断恢复、管理员与会话隔离、历史回读、过期清理和瞬时令牌排除 |
| 语音与媒体 | 语音缓存、角色设置、消息预览、视频格式、媒体时长和取消行为 |
| 游戏与提醒 | 跑团存档、牌组和角色表、旧版重读、跨日提醒与错过的触发 |
| 本地更新 | 版本比较、升级锁互认、文件清单和保留用户文件 |

完整回归命令会复用 4.9.10 的检查脚本。串行模式适用于并发负载造成的计时波动。真实客户端、外部服务、完整安装包和长期运行仍需另行验证。


## 独立版验收和迁移

- 构建后执行 `npm --prefix .runtime-ts run check:runtime`。此命令只使用独立包内文件。
- 在 Windows 验收环境执行 `node tools/verify-v4910-windows.mjs`，从相邻 Git 仓库读取固定的 v4.9.10 测试与扩展。请以该结果核对原测，开发副本可能有差异。
- 迁移前请备份数据并停止其他写入进程。5.0 保留 v1 包格式，角色卡按 UTF-8 计每张最多 8 MiB，整包紧凑 JSON 最多 32 MiB。旧版可能跳过的文件会列在 legacyRoleWarnings。旧版未导出的角色卡需要另从原 roles 目录备份。
- 迁移过程中断时保留 .hakimi-import-pending 和原数据目录，重新启动同一目录的 5.0 桥接服务进行恢复。普通配置快照只包含配置。
