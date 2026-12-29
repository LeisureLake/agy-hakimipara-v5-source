# HakimiPara 5.0 · 插件兼容表

**先保留原插件和数据，再按版本逐个核对。** 本表读取本地商店快照 `a360bfe2f36389a8d24222055ae1cea8bf942ea5` 的 30 份 extension.json。全部声明 API 1，适用 5.0 现有加载协议。这里的版本来自该快照，不代表在线商店最新版本。未执行社区插件或访问真实服务。

- **已有插件**　4.x 单文件插件和目录插件继续走原加载器。无需为适配 5.0 批量转换。极简模式暂停扩展后台任务，核验插件时先确认运行模式。
- **隔离升级**　[升级助手](upgrade94.md) 将插件代码和私有数据保留在 original 回退副本。候选目录仅带入可迁移的设置，常见密钥会被清空。请核对来源、版本、数据范围和权限后逐个恢复，先用合成消息测试。外部依赖及资源需另行保留。
- **新插件**　打开「插件商店 → 源与开发 → 开发我的插件」，使用单份 AI 开发指南或[作者规范](../resources/docs/guides/EXTENSION_AUTHORING.md)。宿主版本、开发包版本和插件版本各自独立。新插件沿用 `api: 1`。自检不会代替运行验收。

## 商店快照

下表各项的实机兼容性均待验。右列为恢复或启用之前建议检查的内容。商店快照和新投稿分别列示，不能用一个版本的结果推断另一个版本。

| 插件 | ID | 快照版本 | 优先复验 |
|---|---|---|---|
| 今日人品 | daily-luck | 1.4.1 | 按日重置、旧榜单与不同群隔离 |
| 全家桶极速启动器 | hakimi-autostart-launcher | 1.2.3 | 路径、权限、避免重复拉起 |
| QQ 语音电话 | hakimi-qq-call | 0.2.1 | Python 3.13 x64、白名单、挂断及设备释放 |
| NapCat 连接助手 | napcat-assistant | 0.0.2 | 重连后只保留一路 QQ 连接 |
| 主人特权 | owner-quiet | 1.5.4 | 群内指令不能获得主人私聊总控权限 |
| 今日运势签 | persona-fortune | 1.0.0 | 不同人设与日期切换 |
| 专属音色自然点歌 | sing-cover | 1.0.4 | 菜单、禁用、原设置及实际服务分别复验 |
| 提示词注入防护盾 | anti-prompt-injector | 1.0.0 | 正常问答与误拦截 |
| QQ 群 B 站链接解析 | bili-qq-parser | 1.0.0 | 超时与重复回复 |
| 自定义恶魔轮盘 | buckshot-dealer | 2.0.0 | 对局存档、并发与退出 |
| 猫猫农场 | cat-farm | 1.3.1 | 存档恢复、跨群归属 |
| AI 编曲工坊 | fluidsynth-composer | 1.3.0 | 本机依赖、资源路径、任务取消 |
| 话题跟进 | game-watch | 2.2.0 | 目标话题、冷却及撤回 |
| 隐身封禁 | group-ban | 1.4.1 | 权限与生效群范围 |
| 群聊活跃日报 | group-daily-analysis | 1.0.0 | 群授权、定时任务与历史范围 |
| 恶魔轮盘 | group-duel | 1.12.1 | 多群并行和重启恢复 |
| 猫猫的私藏册 | hakimi-scrapbook | 0.2.2 | 媒体目录与可见范围 |
| 小黑盒社区 | heybox-community | 2.0.0 | 账号授权、外部发布确认及记忆隔离 |
| 拟人化生活日程 | life-scheduler | 1.0.0 | 日期、人设切换与重复定时器 |
| 关键词哨兵 | live-keyword-watch | 1.0.0 | 监听范围与停止监听 |
| 流媒体聚合解析 | media-parser | 1.0.5 | 地址失效、下载取消及临时文件清理 |
| Office 文档工坊 | office-doc-studio | 1.0.0 | 合成文件解析及原群回传 |
| 回声诊断 | ops-ping-doctor | 1.0.0 | 故障提示与诊断信息脱敏 |
| 快捷备忘 | overview-quick-notes | 1.0.0 | 原记录和重启保存 |
| QQ 文件桥 | qq-file-bridge | 0.3.1 | 收发目录、目标群、重复投递 |
| 额度自知 | quota-sense | 1.1.0 | 无授权、过期信息与账号切换 |
| 灵魂手绘 | soul-doodle-sticker | 1.0.0 | 渲染依赖与图片发送失败 |
| Steam 状态监控 | steam-status-monitor | 1.0.0 | 外部账号授权及通知群 |
| TRPG 剧场 | trpg-replay-studio | 1.0.0 | 素材路径、渲染取消与资源释放 |
| 干饭决策器 | what-to-eat | 1.0.0 | 个人偏好及多人同名隔离 |

sing-cover 的快照目录和原测固定提交 `0169d308a15d46ef653d45cd5d1766f4657e8663` 的目录 Git 树一致。仓库的[契约测试](../tools/audit-developer88.test.mjs)覆盖加载、菜单、设置保留及禁用，不调用实际点歌服务。此处只核对版本与覆盖范围，未代填第 94 轮回归结果。

## 尚未纳入的社区投稿

依照[第 93 轮核对](review93.md)修正后的分类，沿用[第 90 轮 PR 静态审查](review90-mods.md)和[投稿附件核查](review90-issues.md)。以下是当时的审核建议，未查询最新远端状态，也未执行安装或合并。

| 处理建议 | 投稿及版本 |
|---|---|
| 退回补证 | #369 hakimi-qq-call 0.2.2，需实测解释器位数、安装路径及音频释放 |
| 高风险暂缓 | #368 seele-image-search 1.0.0、#365 kurobbs-query 1.6.0、#364 hakimi-miyoushe 1.0.0、#363 yihuan-panel 1.8.2 |
| 高风险暂缓 | #347 owner-quiet 1.5.5、#339 book-companion-bridge 1.0.0、#338 followup-judge 1.0.0、#329 buckshot-dealer 2.0.1 |
| 中风险，先隔离测试 | #340 poke-guard 1.5.0、#337 haidou-hex 1.3.0 |
| 核正附件或版本 | #361 hachioji-vocal-studio 3.2.1、#348 与 #345 hakimi-chess-club 1.4.3 和 1.4.0 |
| 补权限或平台验证 | #372 wisdom-graph 2.0.0、#322 local-ncm-sense 1.2.0 |

如遇故障，先在完整模式单独停用可疑插件，保留原版本和数据。反馈时提供插件 ID、版本、宿主版本、操作步骤和脱敏错误，请勿附上明文备份、账号凭据或聊天原文。
