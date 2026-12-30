# TypeScript Beta 架构改动与 Windows 验收

本地源码基线为 `e28b466`，对应工作开始时的 Beta `3d92e43`。交付代码在 `12e2b45` 的独立工作目录验收。后续提交只包含检查工具和报告。逐组结果见 [architecture71-tests.json](./architecture71-tests.json)。

## 八项改动

| 优先级 | 交付内容 | 验证方式 |
| --- | --- | --- |
| P0 | 源码备份及版本管理 | 备份 2,259 个文件，校验 SHA-256，保留 Git 标签 `local/pre-architecture-71` 和离线 bundle。两处构建的 938 个模块字节一致 |
| P0 | Windows CI | 沿用 Beta 已修复的 Windows 双并发和回合熔断处理。源码 CI 增加对照环境安装、原测字节保护、独立 Python 环境和严格零跳过模式。显式要求跳过也不能覆盖严格模式 |
| P1 | 桥接层 | 四处组装文件中 15 个函数改用各自的依赖类型。完整 `ctx: BridgeAssembly` 参数归零。这里约束 TypeScript 可见的服务，运行时仍由同一对象提供依赖 |
| P1 | 分层检查 | 检查静态、类型、字面量动态导入，限制新增大依赖文件、反向引用、同步文件操作及兼容入口回流 |
| P1 | 唤醒状态与业务决策 | `wake-policy` 隔离唤醒资格、投递结果、回合收尾判断。待处理任务分别记录占用和结算身份，旧任务晚到时不能回滚已替换的新任务 |
| P2 | 角色卡读取 | 有界原文缓存，保留每次角色选择和动态变量替换。40 次交替访问实测 2 次读盘、40 次 stat，覆盖替换、删除、重建和淘汰 |
| P2 | 共享工具拆分 | 48 个内部文件改用专职模块，回复守卫、工具权限策略独立。原 `v2-hybrid-speedup` 入口继续导出相同函数，逐项验证引用一致 |
| P3 | 自动回归 | 新增 12 项独立测试，源码工作流执行依赖检查、编译、开发测试、投递负载、延迟预算、持续压力和原版套件 |

## 验收记录

- Node 24.23.0，Windows。本地独立构建无遗漏，开发构建核对 2,477 个导出。独立检查 164 项、运行时 33 项、开发测试 419 项、专项审计 158 项均通过。新增 12 项已包含在专项审计内。
- 15 组差异检查涵盖日记、向量、睡眠、QQ 收发、记忆写入与结构、扩展状态等，另有桌宠渲染和流式气泡验证。未对用户真实存档写入或迁移。
- 使用 Git 标签 `v4.9.10` 对应的 `8b8878e`，从注册表提交 `0169d30` 加载 sing-cover 的 JS 和 Python 文件。创建、更新、悬空符号链接均通过探针。原版套件在隔离目录运行，执行前后核对 Git 字节。196 组通过，失败、跳过、取消、超时、待办均为零。44 组脚本未输出 Node 子测试计数，按进程结果检查，未折算为子测试数量。
- 原有 861 个 compat 文件、56 个开发测试文件和 57 个工具文件均与工作前备份逐字节相同，206 项锁定校验通过。初始 Git 入库时，嵌套属性把 test-reply-p0.mjs 的一行 CRLF 规范化为 LF，第二次提交按备份复原索引字节并固定检出规则。初始 Git 与最终 Git 因此有一行行尾差异。未编辑测试正文、断言或校验清单。
- 本地 compat 与标签原本就有 3 份测试内容差异，另有 test-reply-p0.mjs 和 package.json 的换行差异。最终原测使用标签中的测试和夹具，未拿本地副本替代。
- 投递队列三种负载合计 40,720 条，等待时间 P95 分别为 1.548、1.247、1.146 毫秒。20 秒压力测试处理 20,336 条。上述均为本地合成负载，不能推算真实 QQ 或模型端到端延迟。

## 仍需跟踪的边界

原评分基于发布 JS 的文件和函数长度、长函数及空 catch 扣分。938 个文件最低 95 分，源码超 150 行函数、超 1,000 行文件、空 catch 均为零。这个评分不衡量业务完备性。

静态运行时和包含类型的静态源码图均无循环。纳入字面量动态导入后仍有两组回路。视频入口按需加载可选的 social-video-extractor，网络请求在没有自定义解析器时加载 safe-fetch。当前检查允许这两组现有成员，拒绝新增或扩大的循环。外部推理能力表仍由 Node 和浏览器共用。v5 目录涉及 routes 的引用 83 条、bridge 的引用 33 条，服务器有 1,447 处同步文件操作调用点。检查限制增长，未消除所有跨层依赖、运行时动态路径和同步 I/O。

远端 [Beta CI](https://github.com/LeisureLake/agy-hakimipara/actions/runs/52329494116) 对应已有提交 3d92e43。新源码工作流尚未推送至远端。真实 Antigravity 消息生成、QQ 投递和用户历史存档兼容仍需实机验收。

## 复跑

在源码根目录按顺序运行。原版仓库放在同级 agyhakimipara 目录，需含标签与扩展注册表提交。Windows 使用原生 Python，并按工作流为 .data/posix-py/usr/bin 提供 MSYS Python。运行原测期间不要重建。

```powershell
npm ci
npm run baseline
npm run build:standalone
npm run build
npm run check:boundaries
node --import ./dist/test-environment.js --test "dist/tests/*.test.js"
node --test "tools/audit-*71.test.mjs"
npm --prefix .runtime-ts run perf:gate
npm --prefix .runtime-ts run perf:soak -- 20
npm run check:release:windows
```
