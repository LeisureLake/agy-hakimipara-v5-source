# HAKIMI☆PARA 5.0 独立版维护与回归报告

本轮处理了上轮列出的全部 52 个文件。其中 30 个文件的最长函数已经降到 1000 行以内，22 个仍超标。按上一轮静态维护分，521 个发布文件中有 287 个达到 95 分，234 个低于 95 分。17 个分区中有 3 个平均分达标。不能将回归通过等同于所有功能、所有用户数据都已完整验证。

## 验收范围

| 验收 | 通过 | 失败 | 跳过 |
|---|---:|---:|---:|
| [Git v4.9.10 原测与 sing-cover](../clean52-tag.log) | 196/196 | 0 | 0 |
| [独立版](../clean52-check.log) | 135/135 | 0 | 0 |
| [开发版](../clean52-unit.log) | 359/359 | 0 | 0 |
| [发布包自检](../clean52-runtime.log) | 33/33 | 0 | 0 |

全部 196 组均以成功状态退出，无超时。152 组输出结构化统计，其中 1390 项子测试全部通过。其余 44 组仅按程序退出状态判断，没有逐项计数。

- [逐组结果](cleanup52-regression.json)来自 [Windows 回归程序](../tools/verify-v4910-windows.mjs)。原始清单取自 Git 标签 `v4.9.10`，提交 `8b8878eab1ced5b8e4d557e9f41afa59c7604b84`。在隔离副本中挂载 `sing-cover`，扩展仓库固定在 `0169d308a15d46ef653d45cd5d1766f4657e8663`。运行前验证 Python 符号链接，运行后核对测试文件和扩展入口字节。
- 本轮没有改动原版测试。项目的 `compat` 副本此前有三份测试与标签内容不同，另有一份测试及 package.json 仅换行不同。报告中的 mismatched 和 eol 记录这项比对，实际运行使用 Git 原文。
- 只对独立发行树做版本对比。常规开发构建仍含旧入口。不同测试集有交集，数量不能累加。没有登录生产账号、覆盖用户数据库或对真实 QQ、微信及所有第三方服务进行在线验收。

## 主要改动

- 核心路由把配置、历史、消息、角色、记忆、贴图和主动任务分开装配。保留旧测试会解析的入口和调用顺序。控制台请求体读取、会话工具事件和漫游回合状态各自封装。控制台单文件实测 3443.42 KiB，距原测 3445 KiB 上限仅约 1.58 KiB。
- 跑团的角色卡、属性修改和对抗检定，以及桌游的卧底回合独立处理。桌宠图片请求合并、退出时结清请求、部分解码失败时释放位图。另用 [桌宠缓存验证](../tools/verify-pet-art.mts) 检查重复请求、缺图、坏数据、迟到回包、关闭和失败重试。
- 清理 1432 个没有语句的 catch 子句。核心 1077 处通过诊断通道发布静态操作名，可查看 `/api/system/runtime-queue` 中的 fallbackCounts。前端 220 处通过可选回调计数，用 `getConsoleFallbackCounts()` 查看。脚本和辅助进程 135 处使用 `NODE_DEBUG=hakimi`。共 1203 个不同标签，同类操作会合并计数。核心和前端各保留最近使用的 128 类标签，不记录异常正文和用户输入。缺少可选文件也可能触发计数。未订阅的通道和未安装回调的单页不会保留历史。
- 这里的空 catch 统计不包含 Promise 的空拒绝处理器。保留了原有的失败回退，不代表每个写入或清理失败都有重试和恢复机制。

## 数据与接口

[隔离迁移结果](cleanup52-migration.json)使用构造样本。三条路径的配置和黑话比对一致。角色卡结果按实际导出数统计。

| 方向 | 导出 | 导入 | 再导出 |
|---|---:|---:|---:|
| 4.9.10 → 5.0 | 2 | 2 | 2 |
| 5.0 → 5.0 | 4 | 4 | 4 |
| 5.0 → 4.9.10 | 4 | 2 | 1 |

旧版自身的过滤会影响大文件、日文假名和含连续点号的角色文件。旧版未导出的卡片无法靠导入快照恢复，回退前应保留原始角色目录。这里没有验证任意历史数据库的完整往返。

对比标签未发现缺少的公开导出。与本轮开始前相比，导出、函数参数差异、方法名、接口字面量和存储键的差异清单没有新增项。微信辅助进程的可选读取参数、继承和内部方法改名，以及前端四处动态查询字符串仍会产生静态差异，不能据此推断全量等价。

## 评分与未解决项

[逐文件评分 CSV](cleanup52-modules.csv)列出源码路径和发布文件维护分。沿用旧公式，从 100 分扣除以下四项后四舍五入。超过 400 的发布行数每 110 行扣 1 分，上限 20 分。最长函数超过 100 的部分每 38 行扣 1 分，上限 26 分。每个空 catch 扣 1.5 分，上限 18 分。每个超过 150 行的函数扣 2 分，上限 12 分。行数按比例计，表内函数和空 catch 数量使用 TypeScript 源码，分区均分只对比同源的 472 个发布 JS 文件。

拆分工厂、显式依赖和诊断语句使超过 150 行的函数由 481 增至 536。原有文件中 281 个分数上升，扩展市场由 62 降至 61。最长的剩余函数是液态玻璃初始化、QQ 发送队列和 SQLite 引擎。继续拆分时要验证动画与监听器销毁、排队顺序和数据库事务边界。原版回归不足以独立覆盖这些状态组合。

复核时先执行 `npm run build:standalone`，再用 `node tools/verify-maintenance.mts --details` 读取最新构建。加 `--strict` 会在存在空 catch、超千行函数或任一文件不足 95 分时返回非零。原版回归命令为 `node tools/verify-v4910-windows.mjs`。

| 指标 | 上一轮 | 本轮 |
|---|---:|---:|
| 发布文件 | 502 | 521 |
| 同源 472 文件平均维护分 | 85.4 | 89.6 |
| 空 catch | 1432 | 0 |
| 函数跨度超过 150 行 | 481 | 536 |
| 最长函数超过 1000 行的文件 | 52 | 22 |

### 分区维护分

| 模块分区 | 文件 | 上轮维护分 | 本轮维护分 | 空 catch | 最长函数超过 1000 行的文件 |
|---|---:|---:|---:|---:|---:|
| 启动、安装、更新与诊断 | 5 | 79.8 | 88.4 | 0 | 0 |
| AGY、客户端与外部模型 | 34 | 86.6 | 90.6 | 0 | 2 |
| QQ、OneBot 与消息收发 | 25 | 90.7 | 93 | 0 | 0 |
| 桥接、唤醒与回复调度 | 66 | 78.6 | 83.9 | 0 | 8 |
| 记忆、SQLite、黑话与搜索 | 41 | 87 | 89.9 | 0 | 1 |
| 配置、状态与数据迁移 | 10 | 90 | 94.1 | 0 | 0 |
| 角色、群聊与主动互动 | 26 | 94.4 | 95.9 | 0 | 0 |
| 图片、语音、视频与表情 | 30 | 85.2 | 91.4 | 0 | 0 |
| 微信桥与 Whale | 10 | 71.9 | 80 | 0 | 1 |
| 桌宠与 Electron 桌面端 | 36 | 91.7 | 94.3 | 0 | 1 |
| 控制台前端 | 60 | 79.3 | 84.2 | 0 | 3 |
| 控制台路由与管理服务 | 36 | 74.8 | 83.8 | 0 | 0 |
| B 站、抖音、音乐与空间 | 12 | 68.1 | 75.4 | 0 | 4 |
| 插件、市场、MCP 与工具 | 40 | 88.5 | 91.8 | 0 | 2 |
| 跑团、桌游与成语 | 15 | 81.5 | 84.4 | 0 | 0 |
| 脚本、目录辅助与发布工具 | 40 | 98.1 | 99.4 | 0 | 0 |
| 其余基础服务与通用库 | 35 | 92.7 | 95.1 | 0 | 0 |

### 本轮 52 个源文件的最长函数

| 源文件 | 起始行 | 原最长函数 | 现最长函数 | 空 catch |
|---|---:|---:|---:|---:|
| [liquid-glass.ts](../src/public/views/liquid-glass.ts#L413) | 413 | 2647 | 2530 | 0 |
| [qq-send-chain-and-prompt-queue.ts](../src/core/bridge/qq-send-chain-and-prompt-queue.ts#L516) | 516 | 2182 | 2196 | 0 |
| [memory-sqlite.ts](../src/core/memory-sqlite.ts#L194) | 194 | 2122 | 2152 | 0 |
| [whale-wechat-adapter.ts](../src/core/whale-wechat-adapter.ts#L279) | 279 | 2216 | 2124 | 0 |
| [pet.ts](../src/sidecars/pet/renderer/pet.ts#L141) | 141 | 2093 | 2088 | 0 |
| [v2-media-and-voice-actions.ts](../src/core/bridge/v2-media-and-voice-actions.ts#L402) | 402 | 2158 | 1922 | 0 |
| [bili-client.ts](../src/core/bili-client.ts#L508) | 508 | 2710 | 1893 | 0 |
| [douyin-cdp.ts](../src/core/douyin-cdp.ts#L130) | 130 | 1963 | 1882 | 0 |
| [remote-task-runner.ts](../src/core/remote-task-runner.ts#L278) | 278 | 2240 | 1584 | 0 |
| [sidebar-nav.ts](../src/public/views/sidebar-nav.ts#L73) | 73 | 1556 | 1580 | 0 |
| [wake-prompt-and-scheduler.ts](../src/core/bridge/wake-prompt-and-scheduler.ts#L384) | 384 | 1533 | 1543 | 0 |
| [client-ls-runner.ts](../src/core/client-ls-runner.ts#L389) | 389 | 1500 | 1510 | 0 |
| [bridge.ts](../src/core/bridge.ts#L316) | 316 | 1457 | 1467 | 0 |
| [douyin-watch.ts](../src/core/douyin-watch.ts#L297) | 297 | 1424 | 1436 | 0 |
| [incoming-command-and-chat-handler.ts](../src/core/bridge/incoming-command-and-chat-handler.ts#L214) | 214 | 1404 | 1412 | 0 |
| [wake-scheduler-runtime.ts](../src/core/bridge/wake-scheduler-runtime.ts#L317) | 317 | 1395 | 1401 | 0 |
| [owner-proactive-scheduler.ts](../src/core/bridge/owner-proactive-scheduler.ts#L146) | 146 | 1687 | 1373 | 0 |
| [extensions-loader.ts](../src/core/extensions-loader.ts#L117) | 117 | 1376 | 1266 | 0 |
| [wallpaper-prism.ts](../src/public/views/wallpaper-prism.ts#L73) | 73 | 1473 | 1194 | 0 |
| [qzone-client.ts](../src/core/qzone-client.ts#L966) | 966 | 1590 | 1161 | 0 |
| [extension-market.ts](../src/core/extension-market.ts#L287) | 287 | 1307 | 1145 | 0 |
| [companion-and-slow-runtime.ts](../src/core/bridge/companion-and-slow-runtime.ts#L323) | 323 | 1272 | 1142 | 0 |
| [mux-and-notice-runtime.ts](../src/core/bridge/mux-and-notice-runtime.ts#L379) | 379 | 1331 | 999 | 0 |
| [extension-publisher.ts](../src/core/extension-publisher.ts#L971) | 971 | 1113 | 999 | 0 |
| [memory.ts](../src/public/views/memory.ts#L837) | 837 | 1124 | 988 | 0 |
| [memory-v2.ts](../src/core/routes/memory-v2.ts#L236) | 236 | 2142 | 985 | 0 |
| [bilibili.ts](../src/public/views/bilibili.ts#L1039) | 1039 | 1449 | 984 | 0 |
| [outbox-and-transport.ts](../src/core/whale/outbox-and-transport.ts#L161) | 161 | 1634 | 968 | 0 |
| [ops-hub.ts](../src/public/views/ops-hub.ts#L72) | 72 | 1266 | 961 | 0 |
| [social-v2-wechat-file.ts](../src/core/routes/social-v2-wechat-file.ts#L932) | 932 | 1007 | 958 | 0 |
| [tabletop-games.ts](../src/core/tabletop-games.ts#L292) | 292 | 1701 | 956 | 0 |
| [store-and-sheets.ts](../src/core/trpg/store-and-sheets.ts#L237) | 237 | 1015 | 956 | 0 |
| [console-server-runtime.ts](../src/core/bridge/console-server-runtime.ts#L1333) | 1333 | 1092 | 951 | 0 |
| [contacts-and-session-runner.ts](../src/core/bridge/contacts-and-session-runner.ts#L260) | 260 | 1338 | 938 | 0 |
| [soul-market.ts](../src/core/soul-market.ts#L545) | 545 | 1060 | 924 | 0 |
| [trpg-dice.ts](../src/core/trpg-dice.ts#L648) | 648 | 1346 | 923 | 0 |
| [sessions-and-live.ts](../src/core/routes/sessions-and-live.ts#L589) | 589 | 1484 | 916 | 0 |
| [mux-pending-and-notices.ts](../src/core/bridge/mux-pending-and-notices.ts#L442) | 442 | 1440 | 915 | 0 |
| [ncm-together.ts](../src/core/ncm-together.ts#L573) | 573 | 1702 | 915 | 0 |
| [plugin-host-worker.mts](../src/core/plugin-host-worker.mts#L102) | 102 | 1049 | 904 | 0 |
| [client-session.ts](../src/core/v5/client-session.ts#L106) | 106 | 1143 | 882 | 0 |
| [extensions-and-stickers.ts](../src/core/routes/extensions-and-stickers.ts#L259) | 259 | 1860 | 865 | 0 |
| [social-v2-snapshot-and-notices.ts](../src/core/bridge/social-v2-snapshot-and-notices.ts#L266) | 266 | 1429 | 862 | 0 |
| [affection-and-profiles.ts](../src/core/memory/affection-and-profiles.ts#L809) | 809 | 1564 | 859 | 0 |
| [music-client.ts](../src/core/music-client.ts#L719) | 719 | 1029 | 789 | 0 |
| [liquid-glass-enhancers.ts](../src/public/views/liquid-glass-enhancers.ts#L469) | 469 | 1121 | 744 | 0 |
| [social-v2-core.ts](../src/core/routes/social-v2-core.ts#L515) | 515 | 1198 | 721 | 0 |
| [social-v2-route-helpers.ts](../src/core/routes/social-v2-route-helpers.ts#L276) | 276 | 1119 | 614 | 0 |
| [console-admin.ts](../src/core/routes/console-admin.ts#L303) | 303 | 1831 | 526 | 0 |
| [console-admin-transports-and-roles.ts](../src/core/routes/console-admin-transports-and-roles.ts#L181) | 181 | 1915 | 446 | 0 |
| [social-v2-media.ts](../src/core/routes/social-v2-media.ts#L61) | 61 | 1491 | 377 | 0 |
| [social-v2-wake-and-wait.ts](../src/core/routes/social-v2-wake-and-wait.ts#L60) | 60 | 2053 | 346 | 0 |
