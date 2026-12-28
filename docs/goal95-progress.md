# 5.0 独立版维护与兼容性验收

本轮使用本地最新代码。Git v4.9.10 的 196 组回归全部通过，失败、跳过、取消、超时和待办均为 0。回归记录时间为 2026-12-28T06:50:01.800Z。原版测试、评分脚本和阈值文件的基线摘要均保持不变。

| 指标 | 本轮开始 | 验收构建 |
|---|---:|---:|
| 评分文件 | 903 | 925 |
| 正式评分至少 95 | 903 | 925 |
| 正式评分低于 95 | 0 | 0 |
| 超过 150 行的 TypeScript 函数 | 0 | 0 |
| 服务端静态循环依赖组数（含类型） | 59 | 0 |
| 空 catch | 0 | 0 |
| 超过 1000 行的 TypeScript 文件 | 25 | 0 |
| 桥接层直接列出至少 30 项的装配调用 | 0 | 0 |

评分沿用 [原公式](../tools/verify-maintenance.mts)，按最终发布代码计算。原先的 903 个评分文件仍在清单内，新增 22 个文件也参加评分。最长 TypeScript 函数 150 行，最长发布函数 147 行。最长生产源码 998 行。原 59 组循环所涉及的文件逐组列在构建摘要的 originalComponents 字段。下表中各分段按文件计数。

| 得分 | 95 | 96 | 97 | 98 | 99 | 100 |
|---|---:|---:|---:|---:|---:|---:|
| 文件数 | 15 | 56 | 73 | 82 | 187 | 512 |

[逐文件评分](goal95-scores.csv) · [构建摘要与架构数据](goal95-evidence.json) · [196 组回归明细](goal95-regression.json) · [快照迁移](goal95-migration.json)

## 本轮改动

- 将控制台视图共用的类型声明移入独立文件。桌宠、日程、角色归档、跑团帮助、更新包处理等按职责拆分，保留原入口和导出。
- 桥接层、记忆、路由和平台接入改用共享类型或由入口传入服务，避免底层模块反向引用上层入口。保留原版回归要求的实际调用和校验位置。
- 下表按原始 25 个文件逐一列出。源码行数按原评分工具计算，拆出的发布模块也纳入逐文件评分。测试目录不计入生产代码统计，3 个超千行的项目测试文件保持原样。

| 原始文件 | 拆分前行数 | 当前行数 | 当前评分 |
|---|---:|---:|---:|
| `src/public/views/core.ts` | 1559 | 879 | 96 |
| `src/public/views/liquid-glass.ts` | 1070 | 962 | 97 |
| `src/public/views/live.ts` | 1036 | 920 | 96 |
| `src/public/views/memory-audit-wiki.ts` | 1097 | 905 | 95 |
| `src/public/views/memory.ts` | 1158 | 984 | 96 |
| `src/public/views/overview-dashboard.ts` | 1115 | 927 | 95 |
| `src/public/views/social-v2.ts` | 1081 | 909 | 96 |
| `src/sidecars/pet/main.mts` | 1047 | 995 | 95 |
| `src/core/bridge.ts` | 1112 | 973 | 95 |
| `src/core/bridge/bili-and-reminder-scheduler.ts` | 1001 | 873 | 96 |
| `src/core/bridge/console-server-runtime.ts` | 1065 | 896 | 96 |
| `src/core/bridge/social-v2-snapshot-and-notices.ts` | 1019 | 780 | 98 |
| `src/core/bridge/wake-prompt-and-scheduler.ts` | 1079 | 963 | 96 |
| `src/core/desktop-pet.ts` | 1075 | 982 | 96 |
| `src/core/mcp-console-app.ts` | 1007 | 980 | 96 |
| `src/core/mcp-onebot-safe.ts` | 1043 | 994 | 96 |
| `src/core/onebot-mcp/extended-agent-tools.ts` | 1237 | 992 | 97 |
| `src/core/onebot-mcp/read-and-history-tools.ts` | 1110 | 987 | 98 |
| `src/core/onebot-mcp/runtime-config-and-http.ts` | 1106 | 998 | 96 |
| `src/core/owner-proactive.ts` | 1284 | 989 | 98 |
| `src/core/role-cocreate-and-share.ts` | 1138 | 981 | 97 |
| `src/core/routes/memory-v2.ts` | 1048 | 886 | 98 |
| `src/core/routes/social-v2-wake-and-wait.ts` | 1135 | 922 | 96 |
| `src/core/self-updater.ts` | 1118 | 984 | 97 |
| `src/core/trpg-helpdoc.ts` | 1011 | 568 | 99 |

- 独立构建覆盖 420 个原始入口、51 个辅助脚本、1 个 CJS 入口和 453 个独立模块，无清单遗漏。普通开发兼容构建仍保留 6 个旧版入口。

## 可复核的测试范围

- 独立版检查 164/164，运行时检查 33/33，项目测试 388/388。架构检查、投递负载、17 项专项对照均通过。
- 服务器发布模块 698 个，无未解析的相对静态导入或静态循环。额外检查了 24 个使用字符串字面量的相对动态导入，目标均存在。
- [独立依赖检查](../tools/check-type-graph.mjs) 通过 TypeScript 解析 src/core 下 757 份源码及声明，覆盖 3065 条相对静态导入和再导出、106 条 import() 类型引用。无未解析路径和循环依赖。扩展到整个 src 目录，1063 份 TypeScript 文件中有 3388 条静态引用和 257 条 import() 类型引用，同样为零环、零未解析。运行时动态加载未纳入静态环统计。
- Git 标签提交为 8b8878eab1ced5b8e4d557e9f41afa59c7604b84。sing-cover 来自扩展库提交 0169d308a15d46ef653d45cd5d1766f4657e8663。Windows 环境实际探测符号链接并加载扩展。运行前后均对照 Git 原始文件核对测试和夹具。
- 本地兼容目录已有 3 个脚本与标签内容不同，另有 2 处换行差异。详见回归明细的 mismatched 和 eol 字段。本轮复核 206 个基线文件的 SHA-256 均未变动。回归使用标签中的原始测试。
- 对 82 个 OneBot 工具分别模拟成功和失败，164 次离线对照均一致。使用临时数据核对 SQLite 的 100 项结构和 111 个公开属性、画像、触发器回滚、消息、记忆、词典、扩展配置与状态。旧版快照能导出的 2 张角色卡全部在新版导入并再次导出，5.0 自身 4 张均往返成功。配置和黑话样本一致。
- 回退到 4.9.10 受旧版文件名和大小限制。4 张卡中旧版导入 2 张，再导出只剩 1 张。应保留原快照。测试使用合成数据和离线模拟，未连接真实账号，也未覆盖所有外部服务和用户存档。

## 复跑

在项目根目录使用 Node 24，依次运行以下命令。回归时保持构建目录不变。

~~~powershell
npm run build:standalone
node dist/standalone-check.js
npm --prefix .runtime-ts run check:runtime
node dist/build.js
node --import ./dist/test-environment.js --test dist/tests/*.test.js
node tools/check-type-graph.mjs --core
node tools/check-type-graph.mjs
node tools/verify-maintenance-release.mts --strict
~~~
