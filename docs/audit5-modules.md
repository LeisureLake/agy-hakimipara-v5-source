# 5.0 独立版逐文件审计

[返回总评](audit5-review.md) · [CSV 明细](audit5-modules.csv)

表中行数为 5.0 源文件物理行数，最长函数包含嵌套函数。导出计数解析 ESM 命名、默认与星号转发，不覆盖动态属性或 CommonJS。结构相同是指去掉注释、括号与格式后，语法树节点及标识符、字面量序列一致，不能代替行为测验。结构不同可能只来自编译。

维护分按相同口径比较 4.9.10 与 5.0 的发布 JS。起点 100，按物理行数超过 400 后每 110 行扣 1 分（最多 20）、最长函数超过 100 后每 38 行扣 1 分（最多 26）、每个空 catch 扣 1.5 分（最多 18）、每个超过 150 行的函数扣 2 分（最多 12）计算，最后四舍五入。仅用于定位维护热点，小文件的 100 分不代表功能完美。TS 类型声明不参与维护分。

## 启动、安装、更新与诊断（5）

| 发布模块（链接到源码） | 结构 | 导出 4→5 | 行数 | 最长函数 | 空 catch | 维护分 4→5 | 复核提示 |
|---|---|---:|---:|---:|---:|---:|---|
| [src/auto-heal-watchdog.js](../src/core/auto-heal-watchdog.ts) | 结构一致 | 1→1 | 276 | 223 | 4 | 90→90 | 未见导出缺口 |
| [src/doctor.js](../src/core/doctor.ts) | 结构变化 | 1→1 | 800 | 611 | 10 | 69→69 | runSystemDoctor L189，集中复核异常吞没 |
| [src/install-manifest.js](../src/core/install-manifest.ts) | 结构变化 | 6→7 | 553 | 24 | 0 | 100→99 | 新增导出 1 |
| [src/runtime-stability.js](../src/core/runtime-stability.ts) | 结构变化 | 4→4 | 285 | 74 | 6 | 91→91 | 未见导出缺口 |
| [src/self-updater.js](../src/core/self-updater.ts) | 结构变化 | 42→42 | 2792 | 506 | 41 | 52→50 | performOnlineUpdate L2021，集中复核异常吞没 |

## AGY、客户端与外部模型（33）

| 发布模块（链接到源码） | 结构 | 导出 4→5 | 行数 | 最长函数 | 空 catch | 维护分 4→5 | 复核提示 |
|---|---|---:|---:|---:|---:|---:|---|
| [src/agy-client.js](../src/core/agy-client.ts) | 结构变化 | 34→34 | 2464 | 138 | 11 | 65→65 | 集中复核异常吞没 |
| [src/agy-daily-schedule.js](../src/core/agy-daily-schedule.ts) | 结构变化 | 5→5 | 1154 | 667 | 2 | 78→74 | createAgyDailySchedule L487 |
| [src/agy/bot-home-isolation.js](../src/core/agy/bot-home-isolation.ts) | 结构变化 | 8→9 | 341 | 119 | 3 | 90→95 | 需区分零同步与成功，新增导出 1 |
| [src/agy/cli-turn-executor.js](../src/core/agy/cli-turn-executor.ts) | 结构变化 | 2→2 | 1120 | 813 | 6 | 60→59 | executeCliTurnWithSlot L105 |
| [src/agy/client-ls-and-external-turns.js](../src/core/agy/client-ls-and-external-turns.ts) | 结构变化 | 2→2 | 1080 | 477 | 1 | 79→80 | 未见导出缺口 |
| [src/agy/live-status-helper.js](../src/core/agy/live-status-helper.ts) | 结构一致 | 1→1 | 140 | 99 | 0 | 100→100 | 未见导出缺口 |
| [src/agy/private-compact.js](../src/core/agy/private-compact.ts) | 结构变化 | 5→5 | 380 | 121 | 2 | 97→97 | 未见导出缺口 |
| [src/agy/prompt-budget-and-preview.js](../src/core/agy/prompt-budget-and-preview.ts) | 结构一致 | 33→33 | 757 | 120 | 2 | 93→93 | 未见导出缺口 |
| [src/agy/unary-rpc-router.js](../src/core/agy/unary-rpc-router.ts) | 结构变化 | 2→2 | 389 | 218 | 0 | 95→95 | 未见导出缺口 |
| [src/client-ls-maintenance.js](../src/core/client-ls-maintenance.ts) | 结构变化 | 11→11 | 579 | 148 | 2 | 95→96 | 未见导出缺口 |
| [src/client-ls-runner.js](../src/core/client-ls-runner.ts) | 结构变化 | 39→40 | 1887 | 1500 | 5 | 53→52 | runClientTurn L387，新增导出 1 |
| [src/client-ls/conversation-archiver.js](../src/core/client-ls/conversation-archiver.ts) | 结构变化 | 3→3 | 238 | 155 | 2 | 94→96 | 未见导出缺口 |
| [src/client-ls/conversation-registry.js](../src/core/client-ls/conversation-registry.ts) | 结构变化 | 2→2 | 121 | 35 | 3 | 96→96 | 未见导出缺口 |
| [src/client-ls/first-output-stall.js](../src/core/client-ls/first-output-stall.ts) | 结构一致 | 8→8 | 162 | 40 | 1 | 99→99 | 未见导出缺口 |
| [src/client-ls/model-catalog-and-bootstrap.js](../src/core/client-ls/model-catalog-and-bootstrap.ts) | 结构变化 | 29→30 | 131 | 11 | 0 | 66→100 | 模型和传输委托给 v5 模块，新增导出 1 |
| [src/client-ls/trajectory-baselines.js](../src/core/client-ls/trajectory-baselines.ts) | 结构变化 | 8→8 | 137 | 22 | 2 | 97→97 | 未见导出缺口 |
| [src/client-ls/transcript-and-trajectory.js](../src/core/client-ls/transcript-and-trajectory.ts) | 结构变化 | 21→21 | 647 | 188 | 6 | 85→84 | 未见导出缺口 |
| [src/codex-imagegen.js](../src/core/codex-imagegen.ts) | 结构变化 | 3→3 | 472 | 215 | 9 | 82→82 | 未见导出缺口 |
| [src/desktop-cursor-backoff.js](../src/core/desktop-cursor-backoff.ts) | 结构一致 | 1→1 | 23 | 14 | 0 | 100→100 | 未见导出缺口 |
| [src/external-chat-backend.js](../src/core/external-chat-backend.ts) | 结构变化 | 38→38 | 2273 | 346 | 4 | 66→67 | 未见导出缺口 |
| [src/external-chat-probe.js](../src/core/external-chat-probe.ts) | 结构变化 | 1→1 | 279 | 245 | 3 | 90→90 | 未见导出缺口 |
| [src/external-chat-tools.js](../src/core/external-chat-tools.ts) | 结构变化 | 10→10 | 920 | 495 | 3 | 77→77 | 未见导出缺口 |
| [src/model-fallback-guard.js](../src/core/model-fallback-guard.ts) | 结构一致 | 1→1 | 159 | 142 | 0 | 99→99 | 未见导出缺口 |
| [src/model-prices.js](../src/core/model-prices.ts) | 结构一致 | 18→18 | 721 | 41 | 0 | 98→98 | 未见导出缺口 |
| [src/quota-sense-sync.js](../src/core/quota-sense-sync.ts) | 结构变化 | 4→4 | 287 | 89 | 3 | 96→96 | 未见导出缺口 |
| [src/remote-task-routing.js](../src/core/remote-task-routing.ts) | 结构变化 | 13→13 | 438 | 131 | 1 | 98→98 | 未见导出缺口 |
| [src/remote-task-runner.js](../src/core/remote-task-runner.ts) | 结构变化 | 11→11 | 2516 | 2240 | 6 | 40→41 | createRemoteTaskRunner L276 |
| [src/remote-task/command-and-prompt.js](../src/core/remote-task/command-and-prompt.ts) | 结构变化 | 24→24 | 437 | 132 | 0 | 99→99 | 未见导出缺口 |
| [src/v5/agy-home-paths.js](../src/core/v5/agy-home-paths.ts) | 新增 | —→3 | 107 | 46 | 0 | —→100 | 新增导出 3 |
| [src/v5/agy-home-runtime.js](../src/core/v5/agy-home-runtime.ts) | 新增 | —→3 | 113 | 40 | 1 | —→99 | 新增导出 3 |
| [src/v5/client-models.js](../src/core/v5/client-models.ts) | 新增 | —→8 | 281 | 83 | 0 | —→100 | 新增导出 8 |
| [src/v5/client-session.js](../src/core/v5/client-session.ts) | 新增 | —→2 | 1325 | 1143 | 9 | —→56 | createClientSessionApi L104，新增导出 2 |
| [src/v5/host-rpc.js](../src/core/v5/host-rpc.ts) | 新增 | —→3 | 432 | 318 | 2 | —→90 | 新增导出 3 |

## QQ、OneBot 与消息收发（24）

| 发布模块（链接到源码） | 结构 | 导出 4→5 | 行数 | 最长函数 | 空 catch | 维护分 4→5 | 复核提示 |
|---|---|---:|---:|---:|---:|---:|---|
| [src/bot-history.js](../src/core/bot-history.ts) | 结构一致 | 1→1 | 44 | 29 | 0 | 100→100 | 未见导出缺口 |
| [src/bot-permissions.js](../src/core/bot-permissions.ts) | 结构变化 | 6→6 | 446 | 238 | 2 | 92→92 | 未见导出缺口 |
| [src/channel-message.js](../src/core/channel-message.ts) | 结构一致 | 3→3 | 31 | 6 | 0 | 100→100 | 未见导出缺口 |
| [src/chat-bots.js](../src/core/chat-bots.ts) | 结构变化 | 8→8 | 865 | 429 | 1 | 87→81 | 未见导出缺口 |
| [src/contacts-filter.js](../src/core/contacts-filter.ts) | 结构一致 | 3→3 | 95 | 27 | 0 | 100→100 | 未见导出缺口 |
| [src/core/session-router.mjs](../src/core/core/session-router.mts) | 结构变化 | 6→6 | 681 | 58 | 0 | 98→98 | 未见导出缺口 |
| [src/core/session-router.test.mjs](../src/core/core/session-router.test.mts) | 结构变化 | 0→0 | 436 | 29 | 0 | 100→100 | 测试文件随包发布 |
| [src/events/onebot-dispatch.js](../src/core/events/onebot-dispatch.ts) | 结构变化 | 1→1 | 295 | 217 | 0 | 95→96 | 未见导出缺口 |
| [src/image-send-limits.js](../src/core/image-send-limits.ts) | 结构变化 | 4→4 | 50 | 24 | 0 | 100→100 | 未见导出缺口 |
| [src/join-requests.js](../src/core/join-requests.ts) | 结构变化 | 7→7 | 1373 | 899 | 3 | 63→67 | createJoinRequestManager L474 |
| [src/message-merge.js](../src/core/message-merge.ts) | 结构变化 | 14→14 | 554 | 92 | 0 | 100→100 | 未见导出缺口 |
| [src/onebot-client.js](../src/core/onebot-client.ts) | 结构变化 | 20→20 | 2098 | 131 | 28 | 66→68 | 集中复核异常吞没 |
| [src/onebot-launcher.js](../src/core/onebot-launcher.ts) | 结构一致 | 4→4 | 306 | 220 | 5 | 87→87 | 未见导出缺口 |
| [src/onebot-mcp/extended-agent-tools.js](../src/core/onebot-mcp/extended-agent-tools.ts) | 结构变化 | 2→2 | 1064 | 622 | 0 | 74→75 | registerExtendedMediaTools L5 |
| [src/onebot-mcp/read-and-history-tools.js](../src/core/onebot-mcp/read-and-history-tools.ts) | 结构变化 | 2→2 | 1407 | 756 | 1 | 68→74 | registerBiliAndDouyinMcpTools L651，55 处 as |
| [src/onebot-mcp/runtime-config-and-http.js](../src/core/onebot-mcp/runtime-config-and-http.ts) | 结构变化 | 4→4 | 451 | 335 | 1 | 92→91 | 未见导出缺口 |
| [src/onebot/group-send-recovery.js](../src/core/onebot/group-send-recovery.ts) | 结构变化 | 7→7 | 372 | 61 | 1 | 99→99 | 未见导出缺口 |
| [src/onebot/presets-and-local-discovery.js](../src/core/onebot/presets-and-local-discovery.ts) | 结构变化 | 3→3 | 906 | 688 | 11 | 63→62 | createOneBotDiscoveryTools L218，集中复核异常吞没 |
| [src/qq-card-parser.js](../src/core/qq-card-parser.ts) | 结构变化 | 3→3 | 452 | 147 | 2 | 96→96 | 未见导出缺口 |
| [src/qq-faces.js](../src/core/qq-faces.ts) | 结构变化 | 12→12 | 422 | 95 | 0 | 100→100 | 未见导出缺口 |
| [src/qq-model-view.js](../src/core/qq-model-view.ts) | 结构变化 | 7→7 | 258 | 64 | 0 | 100→100 | 未见导出缺口 |
| [src/reply-completion.js](../src/core/reply-completion.ts) | 结构一致 | 2→2 | 155 | 90 | 0 | 100→100 | 未见导出缺口 |
| [src/send-limits.js](../src/core/send-limits.ts) | 结构一致 | 2→2 | 41 | 12 | 0 | 100→100 | 未见导出缺口 |
| [src/v5/onebot-messages.js](../src/core/v5/onebot-messages.ts) | 新增 | —→12 | 398 | 161 | 5 | —→91 | 新增导出 12 |

## 桥接、唤醒与回复调度（64）

| 发布模块（链接到源码） | 结构 | 导出 4→5 | 行数 | 最长函数 | 空 catch | 维护分 4→5 | 复核提示 |
|---|---|---:|---:|---:|---:|---:|---|
| [src/bridge-lifecycle.js](../src/core/bridge-lifecycle.ts) | 结构变化 | 22→22 | 768 | 116 | 9 | 84→84 | 未见导出缺口 |
| [src/bridge.js](../src/core/bridge.ts) | 结构变化 | 0→0 | 1957 | 1466 | 9 | 47→49 | main L312，51 处 as |
| [src/bridge/admin-legacy-and-poke.js](../src/core/bridge/admin-legacy-and-poke.ts) | 结构变化 | 2→2 | 733 | 493 | 2 | 86→88 | 未见导出缺口 |
| [src/bridge/audit-and-tool-log.js](../src/core/bridge/audit-and-tool-log.ts) | 结构变化 | 1→1 | 168 | 122 | 1 | 98→98 | 未见导出缺口 |
| [src/bridge/aux-runtime-wiring.js](../src/core/bridge/aux-runtime-wiring.ts) | 结构一致 | 6→6 | 589 | 264 | 8 | 82→82 | 未见导出缺口 |
| [src/bridge/bili-and-reminder-scheduler.js](../src/core/bridge/bili-and-reminder-scheduler.ts) | 结构变化 | 1→1 | 999 | 826 | 1 | 74→73 | createBiliAndReminderRuntime L173 |
| [src/bridge/bili-poll-runtime.js](../src/core/bridge/bili-poll-runtime.ts) | 结构变化 | 1→1 | 294 | 224 | 2 | 92→92 | 未见导出缺口 |
| [src/bridge/bootstrap-fs-and-lock.js](../src/core/bridge/bootstrap-fs-and-lock.ts) | 结构变化 | 46→47 | 1254 | 486 | 14 | 63→61 | 集中复核异常吞没，新增导出 1 |
| [src/bridge/burst-and-v2-sender.js](../src/core/bridge/burst-and-v2-sender.ts) | 结构变化 | 7→7 | 863 | 511 | 3 | 81→79 | createBurstAndV2Sender L352 |
| [src/bridge/companion-and-slow-runtime.js](../src/core/bridge/companion-and-slow-runtime.ts) | 结构变化 | 2→2 | 2253 | 1272 | 16 | 41→35 | createCompanionAndSlowRuntime L321，集中复核异常吞没 |
| [src/bridge/config-and-token-guard.js](../src/core/bridge/config-and-token-guard.ts) | 结构变化 | 8→8 | 1274 | 797 | 1 | 67→72 | loadConfig L477 |
| [src/bridge/console-server-runtime.js](../src/core/bridge/console-server-runtime.ts) | 结构变化 | 7→7 | 2661 | 2345 | 14 | 38→34 | startConsoleServerRuntime L316，集中复核异常吞没 |
| [src/bridge/console-shell.js](../src/core/bridge/console-shell.ts) | 结构一致 | 2→2 | 324 | 176 | 2 | 94→96 | 未见导出缺口 |
| [src/bridge/contacts-and-session-runner.js](../src/core/bridge/contacts-and-session-runner.ts) | 结构变化 | 1→1 | 1596 | 1338 | 7 | 54→52 | createContactsAndSessionRunner L258 |
| [src/bridge/delivery-cursors.js](../src/core/bridge/delivery-cursors.ts) | 结构变化 | 1→1 | 387 | 317 | 0 | 93→93 | 未见导出缺口 |
| [src/bridge/domain-context-facade.js](../src/core/bridge/domain-context-facade.ts) | 结构变化 | 4→4 | 299 | 67 | 0 | 100→100 | 未见导出缺口 |
| [src/bridge/external-session-authorization.js](../src/core/bridge/external-session-authorization.ts) | 结构一致 | 1→1 | 44 | 26 | 0 | 100→100 | 未见导出缺口 |
| [src/bridge/group-member-reply-resolver.js](../src/core/bridge/group-member-reply-resolver.ts) | 结构变化 | 3→3 | 733 | 609 | 1 | 85→82 | createGroupMemberAndReplyResolver L124 |
| [src/bridge/incoming-builtin-commands.js](../src/core/bridge/incoming-builtin-commands.ts) | 结构变化 | 1→1 | 89 | 69 | 0 | 100→100 | 未见导出缺口 |
| [src/bridge/incoming-command-and-chat-handler.js](../src/core/bridge/incoming-command-and-chat-handler.ts) | 结构变化 | 1→1 | 1616 | 1404 | 4 | 59→56 | createIncomingCommandAndChatHandler L212 |
| [src/bridge/incoming-extensions.js](../src/core/bridge/incoming-extensions.ts) | 结构变化 | 1→1 | 524 | 391 | 0 | 90→90 | 未见导出缺口 |
| [src/bridge/incoming-preprocess.js](../src/core/bridge/incoming-preprocess.ts) | 结构变化 | 5→5 | 711 | 499 | 2 | 84→83 | 未见导出缺口 |
| [src/bridge/incoming-tabletop.js](../src/core/bridge/incoming-tabletop.ts) | 结构一致 | 1→1 | 402 | 307 | 0 | 94→93 | 未见导出缺口 |
| [src/bridge/lifecycle-and-whale-wiring.js](../src/core/bridge/lifecycle-and-whale-wiring.ts) | 结构变化 | 10→10 | 1222 | 350 | 19 | 70→70 | 集中复核异常吞没 |
| [src/bridge/media-pipeline.js](../src/core/bridge/media-pipeline.ts) | 结构变化 | 12→12 | 1043 | 752 | 10 | 64→57 | createMediaPipeline L291，集中复核异常吞没 |
| [src/bridge/media-wake-prewarmer.js](../src/core/bridge/media-wake-prewarmer.ts) | 结构变化 | 1→1 | 146 | 127 | 0 | 99→99 | 未见导出缺口 |
| [src/bridge/message-intake.js](../src/core/bridge/message-intake.ts) | 结构变化 | 5→5 | 155 | 40 | 0 | 100→100 | 未见导出缺口 |
| [src/bridge/mux-and-notice-runtime.js](../src/core/bridge/mux-and-notice-runtime.ts) | 结构变化 | 1→1 | 1598 | 1331 | 8 | 44→51 | createMuxAndNoticeRuntime L267 |
| [src/bridge/mux-pending-and-notices.js](../src/core/bridge/mux-pending-and-notices.ts) | 结构变化 | 3→3 | 2116 | 1440 | 6 | 49→47 | createMuxPendingAndNoticeHelpers L440 |
| [src/bridge/outbound-reply-pipeline.js](../src/core/bridge/outbound-reply-pipeline.ts) | 结构变化 | 12→12 | 486 | 117 | 0 | 100→100 | 未见导出缺口 |
| [src/bridge/owner-proactive-scheduler.js](../src/core/bridge/owner-proactive-scheduler.ts) | 结构变化 | 1→1 | 1831 | 1687 | 3 | 58→57 | createOwnerProactiveScheduler L144 |
| [src/bridge/priority-commands.js](../src/core/bridge/priority-commands.ts) | 结构一致 | 1→1 | 109 | 71 | 0 | 100→100 | 未见导出缺口 |
| [src/bridge/qq-send-chain-and-prompt-queue.js](../src/core/bridge/qq-send-chain-and-prompt-queue.ts) | 结构变化 | 2→2 | 2696 | 2182 | 7 | 46→45 | createSendChainAndPromptQueue L514 |
| [src/bridge/quota-brake.js](../src/core/bridge/quota-brake.ts) | 结构一致 | 3→3 | 122 | 44 | 0 | 100→100 | 未见导出缺口 |
| [src/bridge/reply-delivery.js](../src/core/bridge/reply-delivery.ts) | 结构变化 | 2→2 | 150 | 51 | 1 | 99→99 | 未见导出缺口 |
| [src/bridge/reply-ticket.js](../src/core/bridge/reply-ticket.ts) | 结构变化 | 4→4 | 165 | 30 | 0 | 100→100 | 未见导出缺口 |
| [src/bridge/role-preset-files.js](../src/core/bridge/role-preset-files.ts) | 结构变化 | 7→7 | 383 | 319 | 2 | 90→90 | 未见导出缺口 |
| [src/bridge/send-chain-utils.js](../src/core/bridge/send-chain-utils.ts) | 结构一致 | 6→6 | 175 | 38 | 0 | 100→100 | 未见导出缺口 |
| [src/bridge/session-registry.js](../src/core/bridge/session-registry.ts) | 结构变化 | 5→5 | 149 | 57 | 2 | 90→97 | 未见导出缺口 |
| [src/bridge/session-slot-router.js](../src/core/bridge/session-slot-router.ts) | 结构变化 | 4→4 | 203 | 132 | 0 | 100→100 | 未见导出缺口 |
| [src/bridge/simple-question-budget.js](../src/core/bridge/simple-question-budget.ts) | 结构一致 | 3→3 | 257 | 75 | 0 | 100→100 | 未见导出缺口 |
| [src/bridge/slang-runtime.js](../src/core/bridge/slang-runtime.ts) | 结构变化 | 1→1 | 723 | 599 | 7 | 76→76 | createSlangRuntime L124 |
| [src/bridge/social-v1-engine.js](../src/core/bridge/social-v1-engine.ts) | 结构变化 | 1→1 | 653 | 553 | 0 | 88→89 | createSocialV1Engine L100 |
| [src/bridge/social-v2-persistence.js](../src/core/bridge/social-v2-persistence.ts) | 结构变化 | 1→1 | 829 | 655 | 0 | 81→80 | createSocialV2Persistence L174 |
| [src/bridge/social-v2-snapshot-and-notices.js](../src/core/bridge/social-v2-snapshot-and-notices.ts) | 结构变化 | 1→1 | 1693 | 1429 | 11 | 44→43 | createSnapshotAndNoticesRuntime L264，集中复核异常吞没 |
| [src/bridge/social-v2-wake-and-role-helpers.js](../src/core/bridge/social-v2-wake-and-role-helpers.ts) | 结构变化 | 1→1 | 1003 | 908 | 1 | 74→72 | createWakeAndRoleHelpers L95 |
| [src/bridge/sticker-collect-and-notes.js](../src/core/bridge/sticker-collect-and-notes.ts) | 结构一致 | 1→1 | 754 | 619 | 2 | 79→78 | createStickerCollectAndNotesRuntime L135 |
| [src/bridge/sticker-library-runtime.js](../src/core/bridge/sticker-library-runtime.ts) | 结构变化 | 2→2 | 486 | 374 | 3 | 87→86 | 未见导出缺口 |
| [src/bridge/token-and-mode-lifecycle.js](../src/core/bridge/token-and-mode-lifecycle.ts) | 结构变化 | 1→1 | 989 | 810 | 5 | 70→71 | createTokenAndModeLifecycle L179 |
| [src/bridge/v2-media-and-voice-actions.js](../src/core/bridge/v2-media-and-voice-actions.ts) | 结构变化 | 2→2 | 2558 | 2158 | 8 | 40→42 | createMediaAndVoiceActions L400 |
| [src/bridge/voice-and-music-runtime.js](../src/core/bridge/voice-and-music-runtime.ts) | 结构变化 | 2→2 | 685 | 555 | 1 | 83→83 | createVoiceAndMusicRuntime L130 |
| [src/bridge/wake-policy.js](../src/core/bridge/wake-policy.ts) | 结构变化 | 3→3 | 211 | 54 | 0 | 100→100 | 未见导出缺口 |
| [src/bridge/wake-prompt-and-scheduler.js](../src/core/bridge/wake-prompt-and-scheduler.ts) | 结构变化 | 1→1 | 1915 | 1533 | 5 | 50→52 | createWakePromptAndScheduler L382 |
| [src/bridge/wake-scheduler-helpers.js](../src/core/bridge/wake-scheduler-helpers.ts) | 结构变化 | 11→12 | 1288 | 341 | 0 | 95→88 | 新增导出 1 |
| [src/bridge/wake-scheduler-runtime.js](../src/core/bridge/wake-scheduler-runtime.ts) | 结构变化 | 13→13 | 1974 | 1395 | 3 | 56→56 | 构建时内联优先级策略，createWakeSchedulerRuntime L315 |
| [src/v5/mux-streaming.js](../src/core/v5/mux-streaming.ts) | 新增 | —→1 | 481 | 401 | 3 | —→84 | 新增导出 1 |
| [src/v5/slow-tasks.js](../src/core/v5/slow-tasks.ts) | 新增 | —→0 | 140 | 32 | 0 | —→100 | 无旧版一对一基准 |
| [src/v5/social-composition.js](../src/core/v5/social-composition.ts) | 新增 | —→1 | 213 | 200 | 1 | —→95 | 新增导出 1 |
| [src/v5/social-prompt.js](../src/core/v5/social-prompt.ts) | 新增 | —→1 | 319 | 306 | 1 | —→92 | 新增导出 1 |
| [src/v5/social-settings.js](../src/core/v5/social-settings.ts) | 新增 | —→1 | 734 | 699 | 0 | —→81 | handleSocialSettings L35，新增导出 1 |
| [src/v5/social-sticker-admin.js](../src/core/v5/social-sticker-admin.ts) | 新增 | —→1 | 102 | 98 | 0 | —→100 | 新增导出 1 |
| [src/v5/social-video-format.js](../src/core/v5/social-video-format.ts) | 新增 | —→7 | 101 | 26 | 0 | —→100 | 新增导出 7 |
| [src/v5/social-voice.js](../src/core/v5/social-voice.ts) | 新增 | —→1 | 660 | 636 | 1 | —→81 | handleSocialVoice L24，新增导出 1 |
| [src/v5/wake-delivery.js](../src/core/v5/wake-delivery.ts) | 新增 | —→1 | 347 | 323 | 1 | —→90 | 新增导出 1 |

## 记忆、SQLite、黑话与搜索（39）

| 发布模块（链接到源码） | 结构 | 导出 4→5 | 行数 | 最长函数 | 空 catch | 维护分 4→5 | 复核提示 |
|---|---|---:|---:|---:|---:|---:|---|
| [src/bm25-search.js](../src/core/bm25-search.ts) | 结构变化 | 17→17 | 1229 | 291 | 0 | 88→88 | 未见导出缺口 |
| [src/cat-memory-v20.js](../src/core/cat-memory-v20.ts) | 结构一致 | 17→17 | 722 | 92 | 0 | 98→97 | 未见导出缺口 |
| [src/group-episodes.js](../src/core/group-episodes.ts) | 结构变化 | 2→2 | 400 | 306 | 0 | 96→93 | 未见导出缺口 |
| [src/memory-history-worker.js](../src/core/memory-history-worker.ts) | 结构变化 | 0→0 | 85 | 36 | 1 | 99→99 | 无显式 ESM 导出 |
| [src/memory-sqlite.js](../src/core/memory-sqlite.ts) | 结构变化 | 8→8 | 2314 | 2122 | 15 | 38→38 | createSqliteMemoryEngine L192，集中复核异常吞没 |
| [src/memory/affection-and-profiles.js](../src/core/memory/affection-and-profiles.ts) | 结构变化 | 1→1 | 1720 | 1564 | 4 | 55→55 | createAffectionAndProfileMethods L156 |
| [src/memory/affection-sync.js](../src/core/memory/affection-sync.ts) | 结构变化 | 2→2 | 254 | 151 | 0 | 99→99 | 未见导出缺口 |
| [src/memory/embedding-sync.js](../src/core/memory/embedding-sync.ts) | 结构变化 | 1→1 | 256 | 219 | 0 | 97→96 | 未见导出缺口 |
| [src/memory/erasure-guards.js](../src/core/memory/erasure-guards.ts) | 结构一致 | 3→3 | 50 | 21 | 0 | 100→100 | 未见导出缺口 |
| [src/memory/growth-store.js](../src/core/memory/growth-store.ts) | 结构一致 | 1→1 | 40 | 30 | 0 | 100→100 | 未见导出缺口 |
| [src/memory/hakimi-heart-core.js](../src/core/memory/hakimi-heart-core.ts) | 结构变化 | 5→5 | 616 | 413 | 4 | 84→83 | 未见导出缺口 |
| [src/memory/hakimi-heart-engine.js](../src/core/memory/hakimi-heart-engine.ts) | 结构变化 | 9→9 | 435 | 81 | 0 | 100→100 | 未见导出缺口 |
| [src/memory/hybrid-recall.js](../src/core/memory/hybrid-recall.ts) | 结构变化 | 1→1 | 480 | 417 | 2 | 85→84 | 未见导出缺口 |
| [src/memory/lexical-recall.js](../src/core/memory/lexical-recall.ts) | 结构变化 | 1→1 | 507 | 437 | 6 | 79→79 | 未见导出缺口 |
| [src/memory/linked-groups.js](../src/core/memory/linked-groups.ts) | 结构变化 | 12→12 | 712 | 169 | 2 | 92→91 | 未见导出缺口 |
| [src/memory/memory-v3-intelligence.js](../src/core/memory/memory-v3-intelligence.ts) | 结构一致 | 6→6 | 182 | 64 | 0 | 100→100 | 未见导出缺口 |
| [src/memory/personality-growth.js](../src/core/memory/personality-growth.ts) | 结构变化 | 1→1 | 341 | 283 | 0 | 94→92 | 未见导出缺口 |
| [src/memory/profile-json.js](../src/core/memory/profile-json.ts) | 结构一致 | 2→2 | 17 | 8 | 0 | 100→100 | 未见导出缺口 |
| [src/memory/prompt-injection.js](../src/core/memory/prompt-injection.ts) | 结构变化 | 1→1 | 828 | 698 | 1 | 84→80 | createPromptInjectionMethods L130 |
| [src/memory/recall-coalescer.js](../src/core/memory/recall-coalescer.ts) | 结构一致 | 1→1 | 173 | 162 | 0 | 99→99 | 未见导出缺口 |
| [src/memory/recall-explainer.js](../src/core/memory/recall-explainer.ts) | 结构变化 | 1→1 | 359 | 306 | 1 | 90→90 | 未见导出缺口 |
| [src/memory/recall-scope.js](../src/core/memory/recall-scope.ts) | 结构变化 | 1→1 | 124 | 113 | 0 | 100→100 | 未见导出缺口 |
| [src/memory/recall-traces.js](../src/core/memory/recall-traces.ts) | 结构变化 | 1→1 | 104 | 83 | 1 | 99→99 | 未见导出缺口 |
| [src/memory/role-bond-diary.js](../src/core/memory/role-bond-diary.ts) | 结构变化 | 3→3 | 672 | 556 | 1 | 86→86 | createRoleBondDiaryMethods L116 |
| [src/memory/schema-and-migrations.js](../src/core/memory/schema-and-migrations.ts) | 结构变化 | 2→2 | 639 | 478 | 5 | 79→79 | 未见导出缺口 |
| [src/memory/self-promises-and-history.js](../src/core/memory/self-promises-and-history.ts) | 结构变化 | 1→1 | 989 | 910 | 6 | 68→65 | createSelfPromisesAndHistoryMethods L79 |
| [src/memory/sleep-consolidation.js](../src/core/memory/sleep-consolidation.ts) | 结构变化 | 4→4 | 2580 | 2306 | 10 | 34→33 | createSleepConsolidationMethods L274，集中复核异常吞没 |
| [src/memory/sqlite-identity-and-epochs.js](../src/core/memory/sqlite-identity-and-epochs.ts) | 结构变化 | 7→7 | 231 | 113 | 1 | 99→98 | 未见导出缺口 |
| [src/memory/star-map-and-backfill.js](../src/core/memory/star-map-and-backfill.ts) | 结构变化 | 4→4 | 1127 | 460 | 2 | 82→81 | 未见导出缺口 |
| [src/memory/text-and-member-heuristics.js](../src/core/memory/text-and-member-heuristics.ts) | 结构变化 | 20→20 | 818 | 82 | 0 | 99→96 | 未见导出缺口 |
| [src/memory/vector-recall.js](../src/core/memory/vector-recall.ts) | 结构变化 | 1→1 | 192 | 144 | 1 | 98→97 | 未见导出缺口 |
| [src/memory/wiki-dlq-and-relations.js](../src/core/memory/wiki-dlq-and-relations.ts) | 结构变化 | 1→1 | 1160 | 968 | 4 | 70→67 | createWikiDlqAndRelationMethods L192 |
| [src/semantic-backend.js](../src/core/semantic-backend.ts) | 结构变化 | 10→10 | 1543 | 946 | 2 | 71→65 | createSemanticAuxClient L597 |
| [src/shared-memory.js](../src/core/shared-memory.ts) | 结构变化 | 5→5 | 576 | 441 | 4 | 83→83 | 未见导出缺口 |
| [src/slang-learner.js](../src/core/slang-learner.ts) | 结构变化 | 32→32 | 1247 | 140 | 5 | 87→85 | 未见导出缺口 |
| [src/slang-packs.js](../src/core/slang-packs.ts) | 结构变化 | 7→7 | 760 | 115 | 1 | 98→95 | 未见导出缺口 |
| [src/slang-vector-index.js](../src/core/slang-vector-index.ts) | 结构变化 | 1→1 | 292 | 248 | 2 | 92→91 | 未见导出缺口 |
| [src/v5/vector-math.js](../src/core/v5/vector-math.ts) | 新增 | —→6 | 76 | 15 | 0 | —→100 | 新增导出 6 |
| [src/word-graph.js](../src/core/word-graph.ts) | 结构变化 | 11→11 | 489 | 121 | 0 | 100→99 | 未见导出缺口 |

## 配置、状态与数据迁移（9）

| 发布模块（链接到源码） | 结构 | 导出 4→5 | 行数 | 最长函数 | 空 catch | 维护分 4→5 | 复核提示 |
|---|---|---:|---:|---:|---:|---:|---|
| [src/bot-credentials.js](../src/core/bot-credentials.ts) | 结构一致 | 1→1 | 69 | 46 | 0 | 100→100 | 未见导出缺口 |
| [src/config-snapshots.js](../src/core/config-snapshots.ts) | 结构变化 | 2→2 | 427 | 268 | 5 | 87→87 | 复现角色漏项与部分提交 |
| [src/runtime-db.js](../src/core/runtime-db.ts) | 结构变化 | 1→1 | 618 | 598 | 8 | 74→73 | createRuntimeDb L20 |
| [src/runtime-paths.js](../src/core/runtime-paths.ts) | 结构变化 | 5→5 | 563 | 164 | 5 | 90→88 | 未见导出缺口 |
| [src/startup-recovery.js](../src/core/startup-recovery.ts) | 结构变化 | 1→1 | 144 | 104 | 3 | 96→96 | 未见导出缺口 |
| [src/state-acl.mjs](../src/core/state-acl.mts) | 结构一致 | 8→8 | 222 | 54 | 0 | 100→100 | 未见导出缺口 |
| [src/token-ledger.js](../src/core/token-ledger.ts) | 结构变化 | 5→5 | 663 | 536 | 1 | 71→83 | createTokenLedger L127 |
| [src/v5/assembly-state.js](../src/core/v5/assembly-state.ts) | 新增 | —→1 | 179 | 164 | 0 | —→97 | 新增导出 1 |
| [src/v5/ledger-reports.js](../src/core/v5/ledger-reports.ts) | 新增 | —→3 | 508 | 432 | 0 | —→89 | 新增导出 3 |

## 角色、群聊与主动互动（23）

| 发布模块（链接到源码） | 结构 | 导出 4→5 | 行数 | 最长函数 | 空 catch | 维护分 4→5 | 复核提示 |
|---|---|---:|---:|---:|---:|---:|---|
| [src/affection-mood.js](../src/core/affection-mood.ts) | 结构一致 | 2→2 | 61 | 21 | 1 | 99→99 | 未见导出缺口 |
| [src/affection-system.js](../src/core/affection-system.ts) | 结构变化 | 19→19 | 616 | 104 | 0 | 99→99 | 未见导出缺口 |
| [src/autonomy-v20.js](../src/core/autonomy-v20.ts) | 结构变化 | 25→25 | 554 | 62 | 0 | 99→100 | 未见导出缺口 |
| [src/companion-state.js](../src/core/companion-state.ts) | 结构变化 | 8→8 | 922 | 435 | 2 | 84→84 | 未见导出缺口 |
| [src/fact-check.js](../src/core/fact-check.ts) | 结构变化 | 13→13 | 635 | 103 | 1 | 98→98 | 未见导出缺口 |
| [src/friend-proactive.js](../src/core/friend-proactive.ts) | 结构一致 | 5→5 | 147 | 52 | 0 | 100→100 | 未见导出缺口 |
| [src/group-enhancements.js](../src/core/group-enhancements.ts) | 结构变化 | 29→29 | 1681 | 178 | 2 | 86→88 | 未见导出缺口 |
| [src/group-intelligence.js](../src/core/group-intelligence.ts) | 结构变化 | 4→4 | 232 | 67 | 0 | 100→100 | 未见导出缺口 |
| [src/group-style.js](../src/core/group-style.ts) | 结构变化 | 6→6 | 375 | 253 | 2 | 92→92 | 未见导出缺口 |
| [src/identity-links.js](../src/core/identity-links.ts) | 结构变化 | 7→7 | 408 | 216 | 0 | 96→95 | 未见导出缺口 |
| [src/kaomoji-lib.js](../src/core/kaomoji-lib.ts) | 结构变化 | 15→15 | 301 | 55 | 0 | 100→100 | 未见导出缺口 |
| [src/kaomoji.js](../src/core/kaomoji.ts) | 结构变化 | 9→9 | 840 | 20 | 0 | 97→96 | 未见导出缺口 |
| [src/lorebook.js](../src/core/lorebook.ts) | 结构变化 | 12→12 | 664 | 195 | 6 | 85→84 | 未见导出缺口 |
| [src/owner-context.js](../src/core/owner-context.ts) | 结构变化 | 7→7 | 503 | 288 | 0 | 93→93 | 未见导出缺口 |
| [src/owner-proactive.js](../src/core/owner-proactive.ts) | 结构变化 | 25→25 | 1221 | 345 | 0 | 87→90 | 未见导出缺口 |
| [src/proactive-topic-preview.js](../src/core/proactive-topic-preview.ts) | 结构变化 | 2→2 | 131 | 105 | 0 | 100→100 | 未见导出缺口 |
| [src/prompt-audit.js](../src/core/prompt-audit.ts) | 结构变化 | 4→4 | 423 | 216 | 0 | 96→96 | 未见导出缺口 |
| [src/prompt-prefix-cache.js](../src/core/prompt-prefix-cache.ts) | 结构一致 | 2→2 | 98 | 84 | 0 | 100→100 | 未见导出缺口 |
| [src/prompt-profile.js](../src/core/prompt-profile.ts) | 结构一致 | 9→9 | 180 | 36 | 0 | 100→100 | 未见导出缺口 |
| [src/reminders.js](../src/core/reminders.ts) | 结构变化 | 7→7 | 622 | 351 | 1 | 89→88 | 未见导出缺口 |
| [src/role-card.js](../src/core/role-card.ts) | 结构一致 | 18→18 | 877 | 119 | 4 | 90→89 | 未见导出缺口 |
| [src/role-cocreate-and-share.js](../src/core/role-cocreate-and-share.ts) | 结构变化 | 12→12 | 1110 | 223 | 3 | 87→88 | 未见导出缺口 |
| [src/silence-judge.js](../src/core/silence-judge.ts) | 结构变化 | 3→3 | 427 | 310 | 1 | 92→93 | 未见导出缺口 |

## 图片、语音、视频与表情（26）

| 发布模块（链接到源码） | 结构 | 导出 4→5 | 行数 | 最长函数 | 空 catch | 维护分 4→5 | 复核提示 |
|---|---|---:|---:|---:|---:|---:|---|
| [sidecars/cat_studio/main.mjs](../src/sidecars/cat_studio/main.mts) | 结构一致 | 4→4 | 837 | 318 | 12 | 69→68 | 集中复核异常吞没 |
| [src/async-vision-backfill.js](../src/core/async-vision-backfill.ts) | 结构变化 | 6→6 | 273 | 95 | 2 | 97→97 | 未见导出缺口 |
| [src/bot-images.js](../src/core/bot-images.ts) | 结构变化 | 3→3 | 78 | 34 | 0 | 100→100 | 未见导出缺口 |
| [src/bot-stickers.js](../src/core/bot-stickers.ts) | 结构一致 | 1→1 | 59 | 51 | 0 | 100→100 | 未见导出缺口 |
| [src/image-dhash-decoder.js](../src/core/image-dhash-decoder.ts) | 结构变化 | 8→8 | 1044 | 508 | 4 | 76→71 | tryDecodeJpegTo9x8Gray L374 |
| [src/imagegen-guard.js](../src/core/imagegen-guard.ts) | 结构变化 | 9→9 | 878 | 271 | 0 | 88→89 | 未见导出缺口 |
| [src/media-normalize.js](../src/core/media-normalize.ts) | 结构变化 | 11→11 | 1656 | 398 | 3 | 78→72 | 未见导出缺口 |
| [src/media/compact-preview-and-budget.js](../src/core/media/compact-preview-and-budget.ts) | 结构一致 | 11→11 | 437 | 129 | 4 | 94→94 | 未见导出缺口 |
| [src/meme-suspect.js](../src/core/meme-suspect.ts) | 结构变化 | 9→9 | 776 | 116 | 0 | 99→98 | 未见导出缺口 |
| [src/meme-wiki-store.js](../src/core/meme-wiki-store.ts) | 结构变化 | 1→1 | 279 | 239 | 3 | 91→90 | 未见导出缺口 |
| [src/native-media.js](../src/core/native-media.ts) | 结构变化 | 17→17 | 2027 | 501 | 21 | 60→59 | prepareLocalVideoWithCache L1147，集中复核异常吞没 |
| [src/ref-image-lib.js](../src/core/ref-image-lib.ts) | 结构变化 | 24→24 | 1824 | 539 | 13 | 56→56 | createRefImageStore L1285，集中复核异常吞没 |
| [src/send-voice-lib.js](../src/core/send-voice-lib.ts) | 结构一致 | 22→22 | 31 | 0 | 0 | 100→100 | 未见导出缺口 |
| [src/social-video-extractor.js](../src/core/social-video-extractor.ts) | 结构变化 | 10→10 | 46 | 26 | 1 | 67→99 | 解析实现下沉至 v5 |
| [src/sticker-lib.js](../src/core/sticker-lib.ts) | 结构变化 | 25→25 | 1198 | 168 | 2 | 91→87 | 未见导出缺口 |
| [src/sticker-ops.js](../src/core/sticker-ops.ts) | 结构变化 | 10→10 | 658 | 87 | 5 | 90→91 | 未见导出缺口 |
| [src/sticker-pack-store.js](../src/core/sticker-pack-store.ts) | 结构变化 | 8→8 | 722 | 190 | 8 | 81→82 | 未见导出缺口 |
| [src/sticker-vector-index.js](../src/core/sticker-vector-index.ts) | 结构变化 | 1→1 | 356 | 303 | 2 | 90→90 | 未见导出缺口 |
| [src/tts-engine.js](../src/core/tts-engine.ts) | 结构变化 | 33→36 | 2314 | 178 | 29 | 58→63 | 集中复核异常吞没，新增导出 3 |
| [src/tts-short-phrase-cache.js](../src/core/tts-short-phrase-cache.ts) | 结构一致 | 7→7 | 212 | 45 | 0 | 100→100 | 未见导出缺口 |
| [src/v5/pack-archive.js](../src/core/v5/pack-archive.ts) | 新增 | —→2 | 89 | 35 | 0 | —→100 | 新增导出 2 |
| [src/v5/public-video-request.js](../src/core/v5/public-video-request.ts) | 新增 | —→3 | 250 | 58 | 0 | —→100 | 新增导出 3 |
| [src/v5/public-video.js](../src/core/v5/public-video.ts) | 新增 | —→12 | 940 | 75 | 4 | —→90 | 新增导出 12 |
| [src/v5/tts-core.js](../src/core/v5/tts-core.ts) | 新增 | —→36 | 2 | 0 | 0 | —→100 | 新增导出 36 |
| [src/voice-core.js](../src/core/voice-core.ts) | 结构变化 | 27→27 | 1207 | 179 | 30 | 76→70 | 集中复核异常吞没 |
| [src/voice/tts-pool-and-safety.js](../src/core/voice/tts-pool-and-safety.ts) | 结构一致 | 5→5 | 260 | 85 | 1 | 99→99 | 未见导出缺口 |

## 微信桥与 Whale（9）

| 发布模块（链接到源码） | 结构 | 导出 4→5 | 行数 | 最长函数 | 空 catch | 维护分 4→5 | 复核提示 |
|---|---|---:|---:|---:|---:|---:|---|
| [sidecars/wechat-bridge/bridge.mjs](../src/sidecars/wechat-bridge/bridge.mts) | 结构变化 | 7→14 | 2086 | 212 | 16 | 67→62 | 本地图片格式限制改变，seedKnownChats 移到基类，集中复核异常吞没，新增导出 7 |
| [src/v5/wechat-bridge.js](../src/core/v5/wechat-bridge.ts) | 新增 | —→14 | 25 | 9 | 0 | —→100 | 新增导出 14 |
| [src/whale-bridge-launcher.js](../src/core/whale-bridge-launcher.ts) | 结构变化 | 6→6 | 1568 | 610 | 8 | 61→61 | buildHakimiBridgeBootstrapPy L482 |
| [src/whale-wechat-adapter.js](../src/core/whale-wechat-adapter.ts) | 结构变化 | 10→10 | 2570 | 2317 | 25 | 36→35 | createWhaleWeChatAdapter L253，集中复核异常吞没 |
| [src/whale/extension-and-admin-dispatch.js](../src/core/whale/extension-and-admin-dispatch.ts) | 结构变化 | 6→6 | 823 | 355 | 5 | 83→83 | 未见导出缺口 |
| [src/whale/id-store-and-config.js](../src/core/whale/id-store-and-config.ts) | 结构变化 | 22→22 | 658 | 153 | 2 | 96→94 | 未见导出缺口 |
| [src/whale/outbox-and-transport.js](../src/core/whale/outbox-and-transport.ts) | 结构变化 | 1→1 | 1793 | 1634 | 15 | 40→39 | createWhaleOutboxAndTransport L159，集中复核异常吞没 |
| [src/whale/parity-helpers.js](../src/core/whale/parity-helpers.ts) | 结构变化 | 13→13 | 894 | 174 | 2 | 93→90 | 未见导出缺口 |
| [src/whale/send-permission-and-status.js](../src/core/whale/send-permission-and-status.ts) | 结构一致 | 2→2 | 400 | 243 | 0 | 96→96 | 未见导出缺口 |

## 桌宠与 Electron 桌面端（36）

| 发布模块（链接到源码） | 结构 | 导出 4→5 | 行数 | 最长函数 | 空 catch | 维护分 4→5 | 复核提示 |
|---|---|---:|---:|---:|---:|---:|---|
| [desktop/main.mjs](../src/desktop/main.mts) | 结构变化 | 1→1 | 404 | 66 | 1 | 99→99 | 未见导出缺口 |
| [desktop/preload.cjs](../resources/desktop/preload.cjs) | 文本一致 | 0→0 | 16 | 1 | 0 | 100→100 | 旧版 CJS 直接随包发布 |
| [sidecars/pet/lib/brain.mjs](../src/sidecars/pet/lib/brain.mts) | 结构变化 | 3→3 | 381 | 62 | 2 | 97→97 | 未见导出缺口 |
| [sidecars/pet/lib/bridge-interop.mjs](../src/sidecars/pet/lib/bridge-interop.mts) | 结构变化 | 12→12 | 361 | 82 | 11 | 84→84 | 集中复核异常吞没 |
| [sidecars/pet/lib/cdp.mjs](../src/sidecars/pet/lib/cdp.mts) | 结构变化 | 4→4 | 398 | 47 | 2 | 97→97 | 未见导出缺口 |
| [sidecars/pet/lib/chat.mjs](../src/sidecars/pet/lib/chat.mts) | 结构变化 | 12→12 | 342 | 40 | 1 | 99→99 | 未见导出缺口 |
| [sidecars/pet/lib/desktop-pet.mjs](../src/sidecars/pet/lib/desktop-pet.mts) | 结构变化 | 4→4 | 289 | 52 | 1 | 99→99 | 未见导出缺口 |
| [sidecars/pet/lib/director.mjs](../src/sidecars/pet/lib/director.mts) | 结构一致 | 9→9 | 260 | 21 | 0 | 100→100 | 未见导出缺口 |
| [sidecars/pet/lib/electron-setup.mjs](../src/sidecars/pet/lib/electron-setup.mts) | 结构变化 | 7→7 | 276 | 125 | 2 | 97→97 | 未见导出缺口 |
| [sidecars/pet/lib/fallback.mjs](../src/sidecars/pet/lib/fallback.mts) | 结构一致 | 5→5 | 98 | 30 | 0 | 100→100 | 未见导出缺口 |
| [sidecars/pet/lib/host-client.mjs](../src/sidecars/pet/lib/host-client.mts) | 新增 | —→5 | 163 | 45 | 1 | —→99 | 新增导出 5 |
| [sidecars/pet/lib/interop-weaver.mjs](../src/sidecars/pet/lib/interop-weaver.mts) | 结构一致 | 14→14 | 794 | 316 | 0 | 89→92 | 未见导出缺口 |
| [sidecars/pet/lib/lines.mjs](../src/sidecars/pet/lib/lines.mts) | 结构变化 | 5→5 | 647 | 12 | 0 | 97→99 | 未见导出缺口 |
| [sidecars/pet/lib/ls-client.mjs](../src/sidecars/pet/lib/ls-client.mts) | 结构变化 | 2→2 | 40 | 8 | 0 | 96→100 | 旧发现接口改为宿主回调 |
| [sidecars/pet/lib/monitor.mjs](../src/sidecars/pet/lib/monitor.mts) | 结构变化 | 7→7 | 593 | 119 | 0 | 99→97 | 未见导出缺口 |
| [sidecars/pet/lib/panel.mjs](../src/sidecars/pet/lib/panel.mts) | 结构变化 | 2→2 | 377 | 156 | 0 | 97→97 | 未见导出缺口 |
| [sidecars/pet/lib/paths.mjs](../src/sidecars/pet/lib/paths.mts) | 结构一致 | 5→5 | 200 | 104 | 3 | 96→96 | 未见导出缺口 |
| [sidecars/pet/lib/persona.mjs](../src/sidecars/pet/lib/persona.mts) | 结构一致 | 9→9 | 265 | 48 | 0 | 100→100 | 未见导出缺口 |
| [sidecars/pet/lib/quota.mjs](../src/sidecars/pet/lib/quota.mts) | 结构变化 | 9→9 | 173 | 28 | 0 | 100→100 | 未见导出缺口 |
| [sidecars/pet/lib/renderer-source.mjs](../src/sidecars/pet/lib/renderer-source.mts) | 结构一致 | 4→4 | 57 | 27 | 0 | 100→100 | 未见导出缺口 |
| [sidecars/pet/lib/settings.mjs](../src/sidecars/pet/lib/settings.mts) | 结构变化 | 4→4 | 231 | 46 | 2 | 97→97 | 未见导出缺口 |
| [sidecars/pet/lib/stats.mjs](../src/sidecars/pet/lib/stats.mts) | 结构变化 | 7→7 | 253 | 37 | 0 | 100→100 | 未见导出缺口 |
| [sidecars/pet/lib/system-ca.mjs](../src/sidecars/pet/lib/system-ca.mts) | 结构一致 | 1→1 | 22 | 12 | 0 | 100→100 | 未见导出缺口 |
| [sidecars/pet/lib/updater.mjs](../src/sidecars/pet/lib/updater.mts) | 结构变化 | 13→13 | 836 | 184 | 9 | 80→79 | 未见导出缺口 |
| [sidecars/pet/main.mjs](../src/sidecars/pet/main.mts) | 结构变化 | 0→0 | 1027 | 86 | 6 | 88→86 | 无显式 ESM 导出 |
| [sidecars/pet/renderer/behavior.js](../src/sidecars/pet/renderer/behavior.ts) | 结构一致 | 0→0 | 717 | 277 | 0 | 96→92 | 无显式 ESM 导出 |
| [sidecars/pet/renderer/fx.js](../src/sidecars/pet/renderer/fx.ts) | 结构一致 | 0→0 | 571 | 536 | 0 | 90→85 | createFx L35 |
| [sidecars/pet/renderer/pet.js](../src/sidecars/pet/renderer/pet.ts) | 结构变化 | 0→0 | 2234 | 2093 | 0 | 61→54 | boot L141 |
| [sidecars/pet/renderer/rig.js](../src/sidecars/pet/renderer/rig.ts) | 结构变化 | 0→0 | 819 | 649 | 0 | 89→83 | createRig L170 |
| [sidecars/pet/renderer/styles.js](../src/sidecars/pet/renderer/styles.ts) | 文本一致 | 0→0 | 438 | 0 | 0 | 100→100 | 无显式 ESM 导出 |
| [sidecars/pet/renderer/util.js](../src/sidecars/pet/renderer/util.ts) | 结构一致 | 0→0 | 23 | 4 | 0 | 100→100 | 无显式 ESM 导出 |
| [src/desktop-pet.js](../src/core/desktop-pet.ts) | 结构变化 | 13→13 | 1078 | 314 | 4 | 79→79 | 未见导出缺口 |
| [src/pet-art-store.js](../src/core/pet-art-store.ts) | 结构变化 | 7→7 | 583 | 152 | 8 | 85→86 | 未见导出缺口 |
| [src/wallpaper-engine.js](../src/core/wallpaper-engine.ts) | 结构变化 | 29→29 | 2787 | 328 | 13 | 50→46 | 集中复核异常吞没 |
| [src/wallpaper/jpeg-decoder.js](../src/core/wallpaper/jpeg-decoder.ts) | 结构变化 | 1→1 | 796 | 342 | 0 | 87→86 | 未见导出缺口 |
| [src/wallpaper/scene-compositor.js](../src/core/wallpaper/scene-compositor.ts) | 结构变化 | 3→3 | 1128 | 407 | 0 | 82→82 | 未见导出缺口 |

## 控制台前端（60）

| 发布模块（链接到源码） | 结构 | 导出 4→5 | 行数 | 最长函数 | 空 catch | 维护分 4→5 | 复核提示 |
|---|---|---:|---:|---:|---:|---:|---|
| [public/views/bilibili.js](../src/public/views/bilibili.ts) | 结构变化 | 0→0 | 2482 | 1449 | 25 | 39→36 | (anonymous) L1033，集中复核异常吞没，131 处 as |
| [public/views/bot-chat.js](../src/public/views/bot-chat.ts) | 结构变化 | 0→0 | 435 | 291 | 1 | 93→92 | 无显式 ESM 导出 |
| [public/views/console-search.js](../src/public/views/console-search.ts) | 结构变化 | 0→0 | 512 | 129 | 0 | 100→99 | 无显式 ESM 导出 |
| [public/views/core.js](../src/public/views/core.ts) | 结构变化 | 0→0 | 1528 | 121 | 5 | 90→89 | 无显式 ESM 导出 |
| [public/views/douyin.js](../src/public/views/douyin.ts) | 结构变化 | 0→0 | 1326 | 199 | 2 | 86→83 | 无显式 ESM 导出 |
| [public/views/external-reasoning.js](../src/public/views/external-reasoning.ts) | 结构变化 | 0→0 | 174 | 147 | 1 | 99→95 | 无显式 ESM 导出 |
| [public/views/hakimi-heart-panel.js](../src/public/views/hakimi-heart-panel.ts) | 结构变化 | 0→0 | 172 | 142 | 0 | 99→97 | 无显式 ESM 导出 |
| [public/views/liquid-glass-enhancers.js](../src/public/views/liquid-glass-enhancers.ts) | 结构变化 | 0→0 | 1588 | 1121 | 2 | 61→61 | initLiquidP2Enhancements L467 |
| [public/views/liquid-glass-optics.js](../src/public/views/liquid-glass-optics.ts) | 结构变化 | 0→0 | 588 | 555 | 0 | 85→85 | (anonymous) L33 |
| [public/views/liquid-glass-toggle.js](../src/public/views/liquid-glass-toggle.ts) | 结构变化 | 0→0 | 560 | 506 | 0 | 88→84 | (anonymous) L54 |
| [public/views/liquid-glass.js](../src/public/views/liquid-glass.ts) | 结构变化 | 0→0 | 2982 | 2872 | 8 | 40→38 | initTrueLiquidGlassEngine L110 |
| [public/views/liquid-segmented.js](../src/public/views/liquid-segmented.ts) | 结构一致 | 0→0 | 648 | 629 | 1 | 82→78 | mountLiquidSegmented L19 |
| [public/views/live.js](../src/public/views/live.ts) | 结构变化 | 0→0 | 2126 | 324 | 11 | 62→63 | 集中复核异常吞没，57 处 as |
| [public/views/market-cards.js](../src/public/views/market-cards.ts) | 结构一致 | 0→0 | 220 | 44 | 0 | 100→100 | 无显式 ESM 导出 |
| [public/views/market-diagnostics.js](../src/public/views/market-diagnostics.ts) | 结构变化 | 0→0 | 153 | 58 | 0 | 100→100 | 无显式 ESM 导出 |
| [public/views/market-install.js](../src/public/views/market-install.ts) | 结构变化 | 0→0 | 257 | 72 | 0 | 100→100 | 无显式 ESM 导出 |
| [public/views/market-operations.js](../src/public/views/market-operations.ts) | 结构变化 | 0→0 | 240 | 42 | 1 | 99→99 | 无显式 ESM 导出 |
| [public/views/market-panels.js](../src/public/views/market-panels.ts) | 结构变化 | 0→0 | 435 | 108 | 5 | 93→93 | 无显式 ESM 导出 |
| [public/views/market-publish.js](../src/public/views/market-publish.ts) | 结构变化 | 0→0 | 697 | 98 | 3 | 94→93 | 无显式 ESM 导出 |
| [public/views/market.js](../src/public/views/market.ts) | 结构变化 | 0→0 | 2038 | 292 | 3 | 75→74 | 无显式 ESM 导出 |
| [public/views/memory-audit-wiki.js](../src/public/views/memory-audit-wiki.ts) | 结构变化 | 0→0 | 2796 | 163 | 6 | 72→66 | 224 处 as |
| [public/views/memory-avatars.js](../src/public/views/memory-avatars.ts) | 结构变化 | 0→0 | 140 | 22 | 1 | 99→99 | 无显式 ESM 导出 |
| [public/views/memory-formatters.js](../src/public/views/memory-formatters.ts) | 结构一致 | 0→0 | 215 | 71 | 0 | 100→100 | 无显式 ESM 导出 |
| [public/views/memory-growth.js](../src/public/views/memory-growth.ts) | 结构一致 | 0→0 | 77 | 61 | 0 | 100→100 | 无显式 ESM 导出 |
| [public/views/memory-starmap.js](../src/public/views/memory-starmap.ts) | 结构变化 | 0→0 | 2643 | 712 | 1 | 55→54 | drawMemStarmapFrame L842 |
| [public/views/memory.js](../src/public/views/memory.ts) | 结构变化 | 0→0 | 2629 | 1124 | 3 | 53→52 | renderMemDetailPane L837，100 处 as |
| [public/views/models.js](../src/public/views/models.ts) | 结构变化 | 0→0 | 1846 | 265 | 0 | 78→78 | 无显式 ESM 导出 |
| [public/views/navigation-motion.js](../src/public/views/navigation-motion.ts) | 结构变化 | 0→0 | 1398 | 311 | 10 | 72→71 | 集中复核异常吞没 |
| [public/views/ncm.js](../src/public/views/ncm.ts) | 结构变化 | 0→0 | 509 | 438 | 1 | 89→84 | 无显式 ESM 导出 |
| [public/views/onboarding-presets-and-doctor.js](../src/public/views/onboarding-presets-and-doctor.ts) | 结构变化 | 0→0 | 1563 | 565 | 6 | 71→65 | renderV2WakeMonitor L681 |
| [public/views/onboarding-wechat.js](../src/public/views/onboarding-wechat.ts) | 结构变化 | 0→0 | 965 | 165 | 3 | 89→87 | 无显式 ESM 导出 |
| [public/views/onboarding.js](../src/public/views/onboarding.ts) | 结构变化 | 0→0 | 1983 | 86 | 5 | 81→79 | 238 处 as |
| [public/views/ops-hub.js](../src/public/views/ops-hub.ts) | 结构变化 | 0→0 | 1336 | 1264 | 5 | 58→56 | initConsoleOpsHub L72 |
| [public/views/overview-dashboard.js](../src/public/views/overview-dashboard.ts) | 结构变化 | 0→0 | 1942 | 285 | 2 | 80→75 | 无显式 ESM 导出 |
| [public/views/persona-companion-and-pet.js](../src/public/views/persona-companion-and-pet.ts) | 结构变化 | 0→0 | 1719 | 466 | 8 | 70→68 | 无显式 ESM 导出 |
| [public/views/persona-soul-market.js](../src/public/views/persona-soul-market.ts) | 结构一致 | 0→0 | 524 | 118 | 0 | 99→99 | 无显式 ESM 导出 |
| [public/views/persona.js](../src/public/views/persona.ts) | 结构一致 | 0→0 | 2433 | 219 | 0 | 80→78 | 184 处 as |
| [public/views/pet-stage.js](../src/public/views/pet-stage.ts) | 结构一致 | 0→0 | 719 | 667 | 9 | 68→67 | (anonymous) L52 |
| [public/views/poll-scheduler.js](../src/public/views/poll-scheduler.ts) | 结构一致 | 0→0 | 346 | 289 | 3 | 89→89 | 无显式 ESM 导出 |
| [public/views/qzone-browse-history.js](../src/public/views/qzone-browse-history.ts) | 结构变化 | 0→0 | 443 | 367 | 0 | 93→91 | 无显式 ESM 导出 |
| [public/views/router.js](../src/public/views/router.ts) | 结构变化 | 0→0 | 2077 | 512 | 8 | 61→60 | mountPrimaryNavLiquidThumb L638，106 处 as |
| [public/views/sessions.js](../src/public/views/sessions.ts) | 结构变化 | 0→0 | 2672 | 203 | 3 | 73→69 | 111 处 as |
| [public/views/sidebar-customizer.js](../src/public/views/sidebar-customizer.ts) | 结构一致 | 0→0 | 515 | 486 | 1 | 88→86 | 无显式 ESM 导出 |
| [public/views/sidebar-nav-logic.js](../src/public/views/sidebar-nav-logic.ts) | 结构变化 | 0→0 | 664 | 650 | 0 | 85→82 | (anonymous) L13 |
| [public/views/sidebar-nav.js](../src/public/views/sidebar-nav.ts) | 结构变化 | 0→0 | 1629 | 1556 | 12 | 45→44 | initSidebarNavController L73，集中复核异常吞没 |
| [public/views/slang-security.js](../src/public/views/slang-security.ts) | 结构变化 | 0→0 | 1674 | 110 | 3 | 88→85 | 无显式 ESM 导出 |
| [public/views/small-model-hub.js](../src/public/views/small-model-hub.ts) | 结构变化 | 0→0 | 703 | 638 | 3 | 79→77 | initSmallModelHub L65 |
| [public/views/social-v2-addons.js](../src/public/views/social-v2-addons.ts) | 结构变化 | 0→0 | 2513 | 93 | 12 | 69→65 | 集中复核异常吞没，240 处 as |
| [public/views/social-v2-proactive-and-groups.js](../src/public/views/social-v2-proactive-and-groups.ts) | 结构变化 | 0→0 | 2242 | 314 | 0 | 80→76 | 100 处 as |
| [public/views/social-v2-tts.js](../src/public/views/social-v2-tts.ts) | 结构变化 | 0→0 | 633 | 159 | 1 | 97→93 | 无显式 ESM 导出 |
| [public/views/social-v2.js](../src/public/views/social-v2.ts) | 结构变化 | 0→0 | 2554 | 387 | 4 | 74→71 | 251 处 as |
| [public/views/stability-observability.js](../src/public/views/stability-observability.ts) | 结构一致 | 0→0 | 196 | 173 | 1 | 95→94 | 无显式 ESM 导出 |
| [public/views/sticker-manager.js](../src/public/views/sticker-manager.ts) | 结构变化 | 0→0 | 1009 | 182 | 1 | 89→87 | 无显式 ESM 导出 |
| [public/views/store.js](../src/public/views/store.ts) | 结构一致 | 0→0 | 113 | 101 | 1 | 99→98 | 无显式 ESM 导出 |
| [public/views/studio-and-shared-ops.js](../src/public/views/studio-and-shared-ops.ts) | 结构变化 | 0→0 | 1663 | 224 | 3 | 82→80 | 无显式 ESM 导出 |
| [public/views/updater-shared.js](../src/public/views/updater-shared.ts) | 结构变化 | 0→0 | 2311 | 726 | 15 | 47→45 | initPluginSelfUpdater L1504，集中复核异常吞没，77 处 as |
| [public/views/usage.js](../src/public/views/usage.ts) | 结构变化 | 0→0 | 1331 | 347 | 0 | 87→85 | 无显式 ESM 导出 |
| [public/views/view-registry.js](../src/public/views/view-registry.ts) | 结构一致 | 0→0 | 92 | 77 | 1 | 99→99 | 无显式 ESM 导出 |
| [public/views/wallpaper-prism.js](../src/public/views/wallpaper-prism.ts) | 结构变化 | 0→0 | 1546 | 1473 | 20 | 43→43 | (anonymous) L73，集中复核异常吞没 |
| [public/views/whitelist-form.js](../src/public/views/whitelist-form.ts) | 结构变化 | 0→0 | 304 | 110 | 0 | 100→99 | 无显式 ESM 导出 |

## 控制台路由与管理服务（36）

| 发布模块（链接到源码） | 结构 | 导出 4→5 | 行数 | 最长函数 | 空 catch | 维护分 4→5 | 复核提示 |
|---|---|---:|---:|---:|---:|---:|---|
| [src/routes/bilibili.js](../src/core/routes/bilibili.ts) | 结构变化 | 1→1 | 1001 | 929 | 1 | 75→71 | createBilibiliRoutes L72 |
| [src/routes/console-admin-transports-and-roles.js](../src/core/routes/console-admin-transports-and-roles.ts) | 结构变化 | 1→1 | 2089 | 1915 | 9 | 45→44 | createConsoleAdminTransportsAndRolesRoutes L174 |
| [src/routes/console-admin-ui-prefs.js](../src/core/routes/console-admin-ui-prefs.ts) | 结构变化 | 11→11 | 344 | 77 | 3 | 96→96 | 未见导出缺口 |
| [src/routes/console-admin.js](../src/core/routes/console-admin.ts) | 结构变化 | 5→5 | 2129 | 1826 | 21 | 41→39 | createConsoleAdminRoutes L303，集中复核异常吞没 |
| [src/routes/console-ops-hub.js](../src/core/routes/console-ops-hub.ts) | 结构变化 | 2→2 | 500 | 259 | 4 | 87→86 | 未见导出缺口 |
| [src/routes/desktop-pet.js](../src/core/routes/desktop-pet.ts) | 结构变化 | 3→3 | 1328 | 921 | 13 | 53→52 | createDesktopPetRoutes L407，集中复核异常吞没 |
| [src/routes/douyin.js](../src/core/routes/douyin.ts) | 结构一致 | 1→1 | 682 | 638 | 0 | 82→79 | createDouyinRoutes L44 |
| [src/routes/extensions-and-stickers.js](../src/core/routes/extensions-and-stickers.ts) | 结构变化 | 4→4 | 2115 | 1860 | 8 | 46→44 | createExtensionsAndStickersRoutes L255 |
| [src/routes/fact-check.js](../src/core/routes/fact-check.ts) | 结构一致 | 1→1 | 110 | 82 | 0 | 100→100 | 未见导出缺口 |
| [src/routes/http-abort-and-error-helpers.js](../src/core/routes/http-abort-and-error-helpers.ts) | 结构变化 | 4→4 | 160 | 68 | 5 | 94→93 | 未见导出缺口 |
| [src/routes/idiom-analyzer.js](../src/core/routes/idiom-analyzer.ts) | 结构变化 | 1→1 | 203 | 163 | 0 | 99→99 | 未见导出缺口 |
| [src/routes/image-response.js](../src/core/routes/image-response.ts) | 结构一致 | 4→4 | 183 | 76 | 0 | 100→100 | 未见导出缺口 |
| [src/routes/index.js](../src/core/routes/index.ts) | 结构变化 | 1→1 | 107 | 40 | 0 | 100→100 | 未见导出缺口 |
| [src/routes/join-requests.js](../src/core/routes/join-requests.ts) | 结构一致 | 1→1 | 218 | 177 | 0 | 94→94 | 未见导出缺口 |
| [src/routes/memory-v2.js](../src/core/routes/memory-v2.ts) | 结构变化 | 1→1 | 2361 | 2142 | 7 | 46→45 | createMemoryV2Routes L219 |
| [src/routes/music.js](../src/core/routes/music.ts) | 结构变化 | 1→1 | 380 | 328 | 0 | 91→91 | 未见导出缺口 |
| [src/routes/ncm-together.js](../src/core/routes/ncm-together.ts) | 结构一致 | 1→1 | 422 | 381 | 0 | 91→89 | 未见导出缺口 |
| [src/routes/qzone.js](../src/core/routes/qzone.ts) | 结构变化 | 1→1 | 466 | 369 | 0 | 91→90 | 未见导出缺口 |
| [src/routes/reminders.js](../src/core/routes/reminders.ts) | 结构一致 | 1→1 | 209 | 185 | 0 | 96→96 | 未见导出缺口 |
| [src/routes/remote-task.js](../src/core/routes/remote-task.ts) | 结构变化 | 1→1 | 270 | 230 | 1 | 92→92 | 未见导出缺口 |
| [src/routes/route-guards.js](../src/core/routes/route-guards.ts) | 结构变化 | 8→8 | 470 | 153 | 1 | 98→97 | 未见导出缺口 |
| [src/routes/sessions-and-live.js](../src/core/routes/sessions-and-live.ts) | 结构变化 | 3→3 | 2063 | 1484 | 15 | 41→39 | createSessionsAndLiveRoutes L579，集中复核异常吞没 |
| [src/routes/shared-memory.js](../src/core/routes/shared-memory.ts) | 结构变化 | 1→1 | 593 | 541 | 0 | 88→85 | createSharedMemoryAndGenericRoutes L52 |
| [src/routes/slang-admin-routes.js](../src/core/routes/slang-admin-routes.ts) | 结构变化 | 1→1 | 620 | 573 | 1 | 85→82 | createSlangAdminRoutes L47 |
| [src/routes/social-v2-core.js](../src/core/routes/social-v2-core.ts) | 结构变化 | 1→1 | 1332 | 1198 | 2 | 60→60 | createSocialV2CoreRoutes L62 |
| [src/routes/social-v2-media.js](../src/core/routes/social-v2-media.ts) | 结构变化 | 1→1 | 1633 | 1491 | 3 | 52→56 | createSocialV2MediaRoutes L52 |
| [src/routes/social-v2-route-helpers.js](../src/core/routes/social-v2-route-helpers.ts) | 结构变化 | 12→12 | 1473 | 1119 | 3 | 61→56 | createSocialV2RouteHelpers L270 |
| [src/routes/social-v2-wait-and-inspect.js](../src/core/routes/social-v2-wait-and-inspect.ts) | 结构变化 | 3→3 | 3004 | 2695 | 4 | 49→44 | createWaitAndInspectRoutes L88 |
| [src/routes/social-v2-wake-and-wait.js](../src/core/routes/social-v2-wake-and-wait.ts) | 结构变化 | 1→1 | 2287 | 2053 | 3 | 50→51 | createSocialV2WakeAndWaitRoutes L47 |
| [src/routes/social-v2-wechat-file.js](../src/core/routes/social-v2-wechat-file.ts) | 结构变化 | 8→8 | 2067 | 1007 | 5 | 55→51 | handleSendBiliDigestForwardRoute L922 |
| [src/routes/soul-market-routes.js](../src/core/routes/soul-market-routes.ts) | 结构变化 | 1→1 | 907 | 737 | 2 | 75→75 | createSoulMarketRoutes L170 |
| [src/routes/tabletop.js](../src/core/routes/tabletop.ts) | 结构变化 | 1→1 | 176 | 145 | 0 | 99→99 | 未见导出缺口 |
| [src/routes/trpg.js](../src/core/routes/trpg.ts) | 结构变化 | 1→1 | 707 | 681 | 0 | 82→80 | createTrpgRoutes L26 |
| [src/routes/usage-and-system.js](../src/core/routes/usage-and-system.ts) | 结构变化 | 1→1 | 1018 | 865 | 11 | 59→56 | createUsageAndSystemRoutes L153，集中复核异常吞没 |
| [src/routes/wallpaper-routes.js](../src/core/routes/wallpaper-routes.ts) | 结构变化 | 1→1 | 1000 | 930 | 10 | 58→56 | createWallpaperRoutes L70，集中复核异常吞没 |
| [src/routes/whale-wechat-routes.js](../src/core/routes/whale-wechat-routes.ts) | 结构一致 | 1→1 | 311 | 281 | 0 | 92→92 | 未见导出缺口 |

## B 站、抖音、音乐与空间（12）

| 发布模块（链接到源码） | 结构 | 导出 4→5 | 行数 | 最长函数 | 空 catch | 维护分 4→5 | 复核提示 |
|---|---|---:|---:|---:|---:|---:|---|
| [src/bili-client.js](../src/core/bili-client.ts) | 结构变化 | 16→16 | 3236 | 2960 | 43 | 30→30 | createBiliClient L276，集中复核异常吞没 |
| [src/bili-media.js](../src/core/bili-media.ts) | 结构变化 | 3→3 | 196 | 67 | 2 | 97→97 | 未见导出缺口 |
| [src/bili-qr.js](../src/core/bili-qr.ts) | 结构变化 | 2→2 | 113 | 58 | 0 | 100→100 | 未见导出缺口 |
| [src/bili/helpers-and-wbi.js](../src/core/bili/helpers-and-wbi.ts) | 结构变化 | 50→50 | 818 | 96 | 6 | 88→88 | 未见导出缺口 |
| [src/douyin-cdp.js](../src/core/douyin-cdp.ts) | 结构变化 | 15→15 | 2091 | 1963 | 6 | 44→44 | createDouyinCdpController L128 |
| [src/douyin-im-dom.js](../src/core/douyin-im-dom.ts) | 结构一致 | 3→3 | 810 | 570 | 0 | 82→82 | buildDouyinImDomHelpersJs L240 |
| [src/douyin-watch.js](../src/core/douyin-watch.ts) | 结构一致 | 6→6 | 1719 | 1424 | 6 | 54→51 | createDouyinWatchManager L295 |
| [src/douyin/cdp-helpers-and-capture.js](../src/core/douyin/cdp-helpers-and-capture.ts) | 结构变化 | 25→26 | 868 | 61 | 5 | 92→89 | 新增导出 1 |
| [src/music-client.js](../src/core/music-client.ts) | 结构变化 | 7→7 | 1470 | 1029 | 5 | 61→58 | createMusicClient L441 |
| [src/ncm-together.js](../src/core/ncm-together.ts) | 结构变化 | 12→12 | 2273 | 1702 | 11 | 40→36 | createNcmTogetherManager L571，集中复核异常吞没 |
| [src/qzone-browse-history.js](../src/core/qzone-browse-history.ts) | 结构变化 | 2→2 | 334 | 147 | 1 | 98→98 | 未见导出缺口 |
| [src/qzone-client.js](../src/core/qzone-client.ts) | 结构变化 | 15→15 | 2541 | 1590 | 5 | 52→44 | createQzoneClient L951 |

## 插件、市场、MCP 与工具（39）

| 发布模块（链接到源码） | 结构 | 导出 4→5 | 行数 | 最长函数 | 空 catch | 维护分 4→5 | 复核提示 |
|---|---|---:|---:|---:|---:|---:|---|
| [cat-workspace/.agents/plugins/qq-cat-runtime/guard-hook.mjs](../src/cat-workspace/.agents/plugins/qq-cat-runtime/guard-hook.mts) | 结构变化 | 2→2 | 1057 | 202 | 12 | 72→72 | 集中复核异常吞没 |
| [extensions/_example-ping.example.mjs](../src/extensions/_example-ping.example.mts) | 结构一致 | 1→1 | 39 | 4 | 0 | 100→100 | 未见导出缺口 |
| [hooks/client-guard.mjs](../src/hooks/client-guard.mts) | 结构一致 | 8→8 | 367 | 68 | 5 | 93→93 | 未见导出缺口 |
| [market-catalog/src/fluidsynth-composer/index.mjs](../src/market-catalog/src/fluidsynth-composer/index.mts) | 结构变化 | 1→1 | 1325 | 135 | 3 | 87→87 | 未见导出缺口 |
| [market-catalog/src/fluidsynth-composer/midi-engine.mjs](../src/market-catalog/src/fluidsynth-composer/midi-engine.mts) | 结构一致 | 15→15 | 770 | 311 | 0 | 93→90 | 未见导出缺口 |
| [market-catalog/src/fluidsynth-composer/renderer.mjs](../src/market-catalog/src/fluidsynth-composer/renderer.mts) | 结构一致 | 7→7 | 386 | 125 | 6 | 91→91 | 未见导出缺口 |
| [market-catalog/src/fluidsynth-composer/unzip.mjs](../src/market-catalog/src/fluidsynth-composer/unzip.mts) | 结构一致 | 1→1 | 118 | 88 | 0 | 100→100 | 未见导出缺口 |
| [market-catalog/src/live-keyword-watch/index.mjs](../src/market-catalog/src/live-keyword-watch/index.mts) | 结构一致 | 1→1 | 69 | 19 | 0 | 100→100 | 未见导出缺口 |
| [market-catalog/src/ops-ping-doctor/index.mjs](../src/market-catalog/src/ops-ping-doctor/index.mts) | 结构一致 | 1→1 | 32 | 4 | 0 | 100→100 | 未见导出缺口 |
| [market-catalog/src/overview-quick-notes/index.mjs](../src/market-catalog/src/overview-quick-notes/index.mts) | 结构一致 | 1→1 | 68 | 29 | 0 | 100→100 | 未见导出缺口 |
| [market-catalog/src/persona-fortune/index.mjs](../src/market-catalog/src/persona-fortune/index.mts) | 结构一致 | 1→1 | 64 | 13 | 0 | 100→100 | 未见导出缺口 |
| [mods/hakimi-heart/heart.mjs](../src/mods/hakimi-heart/heart.mts) | 结构变化 | 9→9 | 386 | 83 | 0 | 100→100 | 未见导出缺口 |
| [mods/hakimi-heart/index.mjs](../src/mods/hakimi-heart/index.mts) | 结构变化 | 1→1 | 305 | 51 | 0 | 100→100 | 未见导出缺口 |
| [src/extension-market.js](../src/core/extension-market.ts) | 结构变化 | 12→12 | 1568 | 1307 | 1 | 62→62 | createExtensionMarket L261 |
| [src/extension-modules.js](../src/core/extension-modules.ts) | 结构变化 | 11→11 | 335 | 21 | 0 | 100→100 | 未见导出缺口 |
| [src/extension-publisher.js](../src/core/extension-publisher.ts) | 结构变化 | 11→11 | 2084 | 1113 | 0 | 58→59 | createExtensionPublisher L971 |
| [src/extension-scaffold-templates.js](../src/core/extension-scaffold-templates.ts) | 结构一致 | 2→2 | 152 | 99 | 0 | 100→100 | 未见导出缺口 |
| [src/extension-zip.js](../src/core/extension-zip.ts) | 结构变化 | 10→10 | 185 | 78 | 0 | 100→100 | 未见导出缺口 |
| [src/extensions-loader.js](../src/core/extensions-loader.ts) | 结构变化 | 2→2 | 1508 | 1376 | 6 | 55→54 | createExtensionManager L132 |
| [src/extensions/hook-budget.js](../src/core/extensions/hook-budget.ts) | 结构变化 | 12→12 | 215 | 78 | 0 | 100→100 | 未见导出缺口 |
| [src/extensions/hook-deadline.js](../src/core/extensions/hook-deadline.ts) | 结构一致 | 1→1 | 34 | 31 | 0 | 100→100 | 未见导出缺口 |
| [src/extensions/loader-helpers.js](../src/core/extensions/loader-helpers.ts) | 结构变化 | 32→32 | 1358 | 297 | 3 | 75→77 | 未见导出缺口 |
| [src/extensions/manifest-utils.js](../src/core/extensions/manifest-utils.ts) | 结构变化 | 15→16 | 269 | 47 | 2 | 97→97 | 新增导出 1 |
| [src/extensions/menu-metadata.js](../src/core/extensions/menu-metadata.ts) | 结构一致 | 7→7 | 385 | 220 | 0 | 96→95 | 未见导出缺口 |
| [src/extensions/reply-subscriptions.js](../src/core/extensions/reply-subscriptions.ts) | 结构变化 | 6→6 | 166 | 99 | 0 | 100→100 | 未见导出缺口 |
| [src/extensions/scheduled-text-policy.js](../src/core/extensions/scheduled-text-policy.ts) | 结构一致 | 5→5 | 69 | 34 | 0 | 100→100 | 未见导出缺口 |
| [src/extensions/scheduler.js](../src/core/extensions/scheduler.ts) | 结构变化 | 2→2 | 212 | 157 | 1 | 98→98 | 未见导出缺口 |
| [src/extensions/tick-health.js](../src/core/extensions/tick-health.ts) | 结构一致 | 3→3 | 35 | 13 | 0 | 100→100 | 未见导出缺口 |
| [src/extensions/work-quota.js](../src/core/extensions/work-quota.ts) | 结构一致 | 1→1 | 27 | 24 | 0 | 100→100 | 未见导出缺口 |
| [src/mcp-console-app.js](../src/core/mcp-console-app.ts) | 结构变化 | 18→18 | 2030 | 622 | 12 | 50→50 | buildMcpConsoleHtml L751，集中复核异常吞没 |
| [src/mcp-console-compactor.js](../src/core/mcp-console-compactor.ts) | 结构一致 | 3→3 | 374 | 93 | 0 | 100→100 | 未见导出缺口 |
| [src/mcp-host-server.js](../src/core/mcp-host-server.ts) | 结构变化 | 0→0 | 138 | 43 | 2 | 97→97 | 无显式 ESM 导出 |
| [src/mcp-onebot-safe.js](../src/core/mcp-onebot-safe.ts) | 结构变化 | 3→3 | 2273 | 147 | 5 | 74→73 | 未见导出缺口 |
| [src/mcp-qq-file-bridge-shim.mjs](../src/core/mcp-qq-file-bridge-shim.mts) | 结构变化 | 3→3 | 480 | 87 | 3 | 95→95 | 未见导出缺口 |
| [src/mcp-web-search-safe.js](../src/core/mcp-web-search-safe.ts) | 结构变化 | 2→2 | 185 | 18 | 2 | 97→97 | 未见导出缺口 |
| [src/plugin-host-worker.mjs](../src/core/plugin-host-worker.mts) | 结构变化 | 2→2 | 1165 | 1049 | 2 | 67→61 | startPluginHostWorker L100 |
| [src/plugin-host.js](../src/core/plugin-host.ts) | 结构变化 | 9→9 | 1336 | 732 | 17 | 59→53 | createSandboxedPluginHost L604，集中复核异常吞没 |
| [src/plugin-hosts.js](../src/core/plugin-hosts.ts) | 结构变化 | 2→2 | 271 | 246 | 0 | 96→95 | 未见导出缺口 |
| [src/soul-market.js](../src/core/soul-market.ts) | 结构变化 | 20→20 | 1603 | 1060 | 9 | 53→54 | createSoulMarketManager L543 |

## 跑团、桌游与成语（15）

| 发布模块（链接到源码） | 结构 | 导出 4→5 | 行数 | 最长函数 | 空 catch | 维护分 4→5 | 复核提示 |
|---|---|---:|---:|---:|---:|---:|---|
| [src/idiom-analyzer.js](../src/core/idiom-analyzer.ts) | 结构变化 | 24→24 | 1089 | 139 | 2 | 90→91 | 未见导出缺口 |
| [src/idiom-data.mjs](../src/core/idiom-data.mts) | 结构一致 | 3→3 | 38 | 14 | 0 | 100→100 | 未见导出缺口 |
| [src/tabletop-builtin-bank.js](../src/core/tabletop-builtin-bank.ts) | 结构一致 | 2→2 | 1295 | 7 | 0 | 96→93 | 未见导出缺口 |
| [src/tabletop-games.js](../src/core/tabletop-games.ts) | 结构变化 | 10→10 | 1984 | 1701 | 4 | 51→52 | createTabletopGameManager L283 |
| [src/trpg-deck.js](../src/core/trpg-deck.ts) | 结构一致 | 4→4 | 688 | 403 | 4 | 83→82 | 未见导出缺口 |
| [src/trpg-dice-pools-and-copy.js](../src/core/trpg-dice-pools-and-copy.ts) | 结构一致 | 14→14 | 927 | 245 | 0 | 91→91 | 未见导出缺口 |
| [src/trpg-dice.js](../src/core/trpg-dice.ts) | 结构变化 | 13→13 | 1994 | 1346 | 0 | 55→59 | handleTrpgCommand L648 |
| [src/trpg-helpdoc.js](../src/core/trpg-helpdoc.ts) | 结构变化 | 2→2 | 953 | 307 | 1 | 88→87 | 未见导出缺口 |
| [src/trpg-log.js](../src/core/trpg-log.ts) | 结构一致 | 2→2 | 591 | 517 | 4 | 81→80 | createTrpgLogManager L74 |
| [src/trpg-team-and-names.js](../src/core/trpg-team-and-names.ts) | 结构变化 | 5→5 | 888 | 152 | 0 | 98→96 | 未见导出缺口 |
| [src/trpg/store-and-sheets.js](../src/core/trpg/store-and-sheets.ts) | 结构变化 | 5→5 | 1250 | 1015 | 1 | 69→66 | createTrpgStoreWithDeps L235 |
| [src/v5/idiom-history.js](../src/core/v5/idiom-history.ts) | 新增 | —→1 | 64 | 43 | 1 | —→99 | 新增导出 1 |
| [src/v5/tabletop-packs.js](../src/core/v5/tabletop-packs.ts) | 新增 | —→4 | 149 | 56 | 0 | —→100 | 新增导出 4 |
| [src/v5/trpg-parser.js](../src/core/v5/trpg-parser.ts) | 新增 | —→3 | 336 | 136 | 0 | —→99 | 新增导出 3 |
| [src/v5/trpg-roll.js](../src/core/v5/trpg-roll.ts) | 新增 | —→5 | 322 | 212 | 0 | —→95 | 新增导出 5 |

## 脚本、目录辅助与发布工具（40）

| 发布模块（链接到源码） | 结构 | 导出 4→5 | 行数 | 最长函数 | 空 catch | 维护分 4→5 | 复核提示 |
|---|---|---:|---:|---:|---:|---:|---|
| [scripts/bench-p3.mjs](../src/scripts/bench-p3.mts) | 结构一致 | 0→0 | 83 | 10 | 0 | 100→100 | 无显式 ESM 导出 |
| [scripts/bench-p6-e2e.mjs](../src/scripts/bench-p6-e2e.mts) | 结构一致 | 0→0 | 115 | 8 | 0 | 100→100 | 无显式 ESM 导出 |
| [scripts/bench-perf7-load.mjs](../src/scripts/bench-perf7-load.mts) | 结构一致 | 0→0 | 133 | 95 | 0 | 100→100 | 无显式 ESM 导出 |
| [scripts/bench-perf7.mjs](../src/scripts/bench-perf7.mts) | 结构一致 | 0→0 | 15 | 0 | 0 | 100→100 | 无显式 ESM 导出 |
| [scripts/bench-reply-p0.mjs](../src/scripts/bench-reply-p0.mts) | 结构一致 | 0→0 | 40 | 10 | 0 | 100→100 | 无显式 ESM 导出 |
| [scripts/build-mods-registry.mjs](../src/scripts/build-mods-registry.mts) | 结构一致 | 7→7 | 410 | 156 | 1 | 97→98 | 未见导出缺口 |
| [scripts/bump-version.mjs](../src/scripts/bump-version.mts) | 结构一致 | 2→2 | 171 | 91 | 0 | 100→100 | 未见导出缺口 |
| [scripts/check-all.mjs](../src/scripts/check-all.mts) | 结构变化 | 0→0 | 256 | 38 | 0 | 100→100 | 依赖发行目录未附带的测试 |
| [scripts/check-onebot-status.mjs](../src/scripts/check-onebot-status.mts) | 结构变化 | 0→0 | 50 | 0 | 1 | 99→99 | 无显式 ESM 导出 |
| [scripts/diagnose-acl.mjs](../src/scripts/diagnose-acl.mts) | 结构一致 | 0→0 | 102 | 21 | 0 | 100→100 | 无显式 ESM 导出 |
| [scripts/doctor.mjs](../src/scripts/doctor.mts) | 结构变化 | 0→0 | 84 | 33 | 1 | 99→99 | 无显式 ESM 导出 |
| [scripts/fixtures/demo-greet-plugin.mjs](../src/scripts/fixtures/demo-greet-plugin.mts) | 结构一致 | 1→1 | 21 | 1 | 0 | 100→100 | 未见导出缺口 |
| [scripts/fixtures/perf7-turn.mjs](../src/scripts/fixtures/perf7-turn.mts) | 结构变化 | 2→2 | 175 | 155 | 0 | 100→99 | 未见导出缺口 |
| [scripts/fixtures/probe-sandbox-ext.mjs](../src/scripts/fixtures/probe-sandbox-ext.mts) | 结构变化 | 1→1 | 20 | 12 | 0 | 100→100 | 未见导出缺口 |
| [scripts/harden-state-acl.mjs](../src/scripts/harden-state-acl.mts) | 结构一致 | 0→0 | 113 | 29 | 0 | 100→100 | 无显式 ESM 导出 |
| [scripts/helpers/console-view-vm.mjs](../src/scripts/helpers/console-view-vm.mts) | 结构变化 | 2→2 | 70 | 10 | 0 | 100→100 | 未见导出缺口 |
| [scripts/helpers/read-bridge-source.mjs](../src/scripts/helpers/read-bridge-source.mts) | 结构变化 | 1→1 | 65 | 19 | 0 | 100→100 | 未见导出缺口 |
| [scripts/helpers/split-source-test-shim.mjs](../src/scripts/helpers/split-source-test-shim.mts) | 结构变化 | 1→1 | 164 | 37 | 0 | 96→100 | 未见导出缺口 |
| [scripts/install-local.mjs](../src/scripts/install-local.mts) | 结构变化 | 1→1 | 325 | 162 | 11 | 83→82 | 集中复核异常吞没 |
| [scripts/market-check.mjs](../src/scripts/market-check.mts) | 结构变化 | 2→2 | 282 | 140 | 0 | 99→99 | 未见导出缺口 |
| [scripts/memory-history-eval.mjs](../src/scripts/memory-history-eval.mts) | 结构一致 | 0→0 | 87 | 26 | 0 | 100→100 | 无显式 ESM 导出 |
| [scripts/mods-registry-build.mjs](../src/scripts/mods-registry-build.mts) | 结构变化 | 3→3 | 540 | 187 | 1 | 94→95 | 未见导出缺口 |
| [scripts/open-console.mjs](../src/scripts/open-console.mts) | 结构一致 | 0→0 | 66 | 0 | 4 | 94→94 | 无显式 ESM 导出 |
| [scripts/open-pet.mjs](../src/scripts/open-pet.mts) | 结构一致 | 0→0 | 190 | 29 | 5 | 93→93 | 无显式 ESM 导出 |
| [scripts/pin-agy.mjs](../src/scripts/pin-agy.mts) | 结构一致 | 0→0 | 115 | 15 | 1 | 99→99 | 无显式 ESM 导出 |
| [scripts/prepare-release-notes.mjs](../src/scripts/prepare-release-notes.mts) | 结构变化 | 12→12 | 789 | 147 | 0 | 97→98 | 未见导出缺口 |
| [scripts/privacy-scan.mjs](../src/scripts/privacy-scan.mts) | 结构变化 | 0→0 | 576 | 83 | 1 | 99→97 | 无显式 ESM 导出 |
| [scripts/proactive-topic-preview.mjs](../src/scripts/proactive-topic-preview.mts) | 结构变化 | 0→0 | 77 | 12 | 0 | 100→100 | 无显式 ESM 导出 |
| [scripts/prompt-replay-eval.mjs](../src/scripts/prompt-replay-eval.mts) | 结构一致 | 0→0 | 354 | 112 | 0 | 100→100 | 无显式 ESM 导出 |
| [scripts/run-tests.mjs](../src/scripts/run-tests.mts) | 结构变化 | 4→4 | 203 | 43 | 1 | 99→99 | 未见导出缺口 |
| [scripts/send-test-group.mjs](../src/scripts/send-test-group.mts) | 结构变化 | 0→0 | 86 | 19 | 1 | 99→99 | 无显式 ESM 导出 |
| [scripts/set-datadir.mjs](../src/scripts/set-datadir.mts) | 结构一致 | 0→0 | 62 | 1 | 2 | 97→97 | 无显式 ESM 导出 |
| [scripts/setup-desktop.mjs](../src/scripts/setup-desktop.mts) | 结构变化 | 0→0 | 73 | 11 | 0 | 100→100 | 无显式 ESM 导出 |
| [scripts/soak-p4.mjs](../src/scripts/soak-p4.mts) | 结构变化 | 0→0 | 187 | 78 | 0 | 100→100 | 无显式 ESM 导出 |
| [scripts/social-conversation-replay.mjs](../src/scripts/social-conversation-replay.mts) | 结构一致 | 2→2 | 139 | 57 | 0 | 100→100 | 未见导出缺口 |
| [scripts/soul-card-cli.mjs](../src/scripts/soul-card-cli.mts) | 结构一致 | 1→1 | 673 | 395 | 0 | 90→90 | 未见导出缺口 |
| [scripts/stop-bridge-instance.mjs](../src/scripts/stop-bridge-instance.mts) | 结构变化 | 11→11 | 447 | 74 | 4 | 94→94 | 未见导出缺口 |
| [scripts/supervise.mjs](../src/scripts/supervise.mts) | 结构变化 | 0→0 | 193 | 34 | 4 | 94→94 | 无显式 ESM 导出 |
| [scripts/sync-discussions-stats.mjs](../src/scripts/sync-discussions-stats.mts) | 结构变化 | 1→1 | 179 | 121 | 0 | 100→100 | 未见导出缺口 |
| [scripts/update-plugin.mjs](../src/scripts/update-plugin.mts) | 结构变化 | 0→0 | 125 | 1 | 2 | 97→97 | 无显式 ESM 导出 |

## 其余基础服务与通用库（30）

| 发布模块（链接到源码） | 结构 | 导出 4→5 | 行数 | 最长函数 | 空 catch | 维护分 4→5 | 复核提示 |
|---|---|---:|---:|---:|---:|---:|---|
| [src/admin-model-command.js](../src/core/admin-model-command.ts) | 结构变化 | 8→8 | 475 | 299 | 1 | 92→92 | 未见导出缺口 |
| [src/command-hub.js](../src/core/command-hub.ts) | 结构变化 | 7→7 | 1131 | 235 | 0 | 91→90 | 未见导出缺口 |
| [src/console-template-assembler.js](../src/core/console-template-assembler.ts) | 结构变化 | 3→3 | 92 | 59 | 0 | 100→100 | 未见导出缺口 |
| [src/decision-trace.js](../src/core/decision-trace.ts) | 结构一致 | 1→1 | 143 | 78 | 0 | 100→100 | 未见导出缺口 |
| [src/discussions-stats-sync.js](../src/core/discussions-stats-sync.ts) | 结构变化 | 14→14 | 573 | 87 | 0 | 100→100 | 未见导出缺口 |
| [src/empty-promise-guard.js](../src/core/empty-promise-guard.ts) | 结构一致 | 3→3 | 144 | 51 | 0 | 100→100 | 未见导出缺口 |
| [src/forward.js](../src/core/forward.ts) | 结构变化 | 5→5 | 409 | 92 | 0 | 100→100 | 未见导出缺口 |
| [src/generated-preview.js](../src/core/generated-preview.ts) | 结构变化 | 11→11 | 603 | 144 | 2 | 96→96 | 未见导出缺口 |
| [src/generic-adapter.js](../src/core/generic-adapter.ts) | 结构变化 | 4→4 | 565 | 377 | 6 | 80→79 | 未见导出缺口 |
| [src/load-monitor.js](../src/core/load-monitor.ts) | 结构变化 | 2→2 | 126 | 109 | 0 | 100→100 | 未见导出缺口 |
| [src/lunar-days.js](../src/core/lunar-days.ts) | 结构一致 | 18→18 | 515 | 52 | 0 | 99→99 | 未见导出缺口 |
| [src/market-remote-import.js](../src/core/market-remote-import.ts) | 结构变化 | 4→4 | 539 | 234 | 5 | 86→87 | 未见导出缺口 |
| [src/md-to-plain.js](../src/core/md-to-plain.ts) | 结构一致 | 6→6 | 151 | 55 | 0 | 100→100 | 未见导出缺口 |
| [src/mux-queue.js](../src/core/mux-queue.ts) | 结构变化 | 1→1 | 123 | 83 | 1 | 100→99 | 未见导出缺口 |
| [src/optional-chat-tool-intents.js](../src/core/optional-chat-tool-intents.ts) | 结构一致 | 1→1 | 30 | 16 | 0 | 100→100 | 未见导出缺口 |
| [src/p2-enhancements.js](../src/core/p2-enhancements.ts) | 结构变化 | 10→10 | 382 | 80 | 0 | 100→100 | 未见导出缺口 |
| [src/platform-key.js](../src/core/platform-key.ts) | 结构变化 | 10→10 | 113 | 42 | 0 | 100→100 | 未见导出缺口 |
| [src/runtime-error-telemetry.js](../src/core/runtime-error-telemetry.ts) | 结构变化 | 3→3 | 68 | 35 | 0 | 100→100 | 未见导出缺口 |
| [src/runtime-metrics.js](../src/core/runtime-metrics.ts) | 结构变化 | 5→5 | 486 | 346 | 1 | 89→89 | 未见导出缺口 |
| [src/safe-fetch.js](../src/core/safe-fetch.ts) | 结构变化 | 9→9 | 1003 | 138 | 17 | 76→70 | 集中复核异常吞没 |
| [src/sensitive.js](../src/core/sensitive.ts) | 结构一致 | 5→5 | 145 | 23 | 0 | 100→100 | 未见导出缺口 |
| [src/slow-worker-pool.js](../src/core/slow-worker-pool.ts) | 结构变化 | 1→1 | 178 | 152 | 1 | 98→97 | 未见导出缺口 |
| [src/system-proxy.js](../src/core/system-proxy.ts) | 结构变化 | 13→13 | 1153 | 266 | 34 | 69→63 | 集中复核异常吞没 |
| [src/turn-collector.js](../src/core/turn-collector.ts) | 结构变化 | 3→3 | 65 | 35 | 0 | 100→100 | 未见导出缺口 |
| [src/turn-micro-tactics.js](../src/core/turn-micro-tactics.ts) | 结构一致 | 7→7 | 281 | 90 | 0 | 100→100 | 未见导出缺口 |
| [src/turn-performance.js](../src/core/turn-performance.ts) | 结构变化 | 3→3 | 416 | 137 | 0 | 100→99 | 未见导出缺口 |
| [src/v2-hybrid-speedup.js](../src/core/v2-hybrid-speedup.ts) | 结构变化 | 28→28 | 2645 | 206 | 7 | 69→64 | 未见导出缺口 |
| [src/v2-wait.js](../src/core/v2-wait.ts) | 结构一致 | 4→4 | 29 | 8 | 0 | 100→100 | 未见导出缺口 |
| [src/vendor/qrcode.js](../src/core/vendor/qrcode.ts) | 结构变化 | 3→3 | 2295 | 703 | 0 | 59→69 | (anonymous) L27 |
| [src/web-search.js](../src/core/web-search.ts) | 结构变化 | 19→19 | 1014 | 154 | 3 | 87→89 | 未见导出缺口 |

