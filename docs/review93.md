# 第 93 轮双仓开放项核对

2026-12-30 04:59 +08:00。公开 beta 76c94d23，私库 beta 883a93cc。基于 GitHub CLI 开放项、跟帖及 [前轮实现证据](architecture91.md)、[补充验证](acceptance90.md)。工作区含未发布改动。本文记录处置建议，未执行远端操作，未将本地验证当作用户端修复证明。

公开库 28 个 Issue、17 个 PR。私库开放项均为 0。没有 PR 指向 beta。6 个主程序 PR 仍指向 main，需按行为逐项比对，避免重复移植。

[社区 Issue](review90-issues.md) 沿用前轮附件审查，本轮未重新下载。[社区 PR](review90-mods.md) 逐个比对 HEAD，11/11 与前轮一致。风险统计按逐条记录更正为 1 退回、8 高风险暂缓、2 中风险先隔离。Git 可合并性不代表准入。

## 业务 Issue（23）
| 条目 | 主题 | 已有证据及下一步 |
|---|---|---|
| [#371](https://github.com/LeisureLake/agy-hakimipara/issues/371) | [Bug] v4.9.10 内置桌宠 v0.2.5 的 bodyCanvas 软件回读层在 Electron 45 下持 | 已去除逐帧画布回读。待 Electron 45 连续 30 小时 GPU、句柄及退出回收验证 |
| [#367](https://github.com/LeisureLake/agy-hakimipara/issues/367) | [Bug] v4.9.10 群聊微策略误判、触发对象错位及未读积压快照误跳过触发消息导致答非所问 | wake88 覆盖问题快照及已读边界。待多用户插话、纠正、撤回与真实模型验答 |
| [#360](https://github.com/LeisureLake/agy-hakimipara/issues/360) | [Bug] Telegram Bot 在 Antigravity 后端下收不到任何图片（promptContentToT | telegram86 与第 90 轮补充临时路径，待真实相册经宿主读图 |
| [#359](https://github.com/LeisureLake/agy-hakimipara/issues/359) | [建议] 表情管理页展示作用域 (collectedScope/noteScope)、补上 makePublic 入口并 | sticker88、stickers90 覆盖分域和批量操作。待真实视觉标注、停用与删除核验，微信投递另测 |
| [#358](https://github.com/LeisureLake/agy-hakimipara/issues/358) | [优化建议] 群聊看图意图判定补强与外部 API 后端（gemini-api / openai-compat）漏图兜底 | media86 有迟到图片与会话过滤，待两家真实 API 验图 |
| [#357](https://github.com/LeisureLake/agy-hakimipara/issues/357) | [Bug] Telegram/Discord/通用外部通道 (ext:*) 会话在实时围观与总览中被误归类为「黑话学习」 | 外部会话与回复状态已有处理，待 Telegram / Discord 实际回显 |
| [#356](https://github.com/LeisureLake/agy-hakimipara/issues/356) | [Bug] v4.9.10 内置哈基米之心 3.0 旧数据自动迁移漏扫 extensions/ 扩展目录，且旧版 hyb | 损坏保护和 hybrid 迁移有用例，待 4.9.10 真实副本升级、回退核验 |
| [#355](https://github.com/LeisureLake/agy-hakimipara/issues/355) | [Bug] v4.9.10 B 站 30 分钟以上长视频 bili_read_video 缺 VBV 码率上限导致重复远 | 长视频码率预算已测，待真实长视频上传 |
| [#354](https://github.com/LeisureLake/agy-hakimipara/issues/354) | [Feature] QQ 空间巡逻支持多模态识图与可选大模型看动态 | 缩略图与降级已测，待主模型读图 |
| [#352](https://github.com/LeisureLake/agy-hakimipara/issues/352) | [功能建议] 生图工作室支持 AGY 与 Codex CLI 双向回退，最后可选 OpenAI 兼容 API | 工作室已有多后端回退，待实机产图，定时任务另看 #336 |
| [#351](https://github.com/LeisureLake/agy-hakimipara/issues/351) | [Feature] Gemini TTS 支持原生零依赖直连 Vertex AI（服务账号 OAuth2 + gemin | Vertex 与 AI Studio 有模拟测试，待云端合成和收听 |
| [#350](https://github.com/LeisureLake/agy-hakimipara/issues/350) | [Bug] 非主人私聊中 {{user}} 宏展开与空历史兜底易将普通好友误认为主人 | 主人识别有身份矩阵，待普通好友真实称谓 |
| [#349](https://github.com/LeisureLake/agy-hakimipara/issues/349) | feat(arch): 建议彻底分离桌面宿主面与机器人运行面，避免 agy-cli 模式下向所有日常会话注入机器人 MC | sidecar-only 已有方案，待干净安装与 OTA 后桌面隔离 |
| [#346](https://github.com/LeisureLake/agy-hakimipara/issues/346) | [Bug] v4.9.10 B 站外链视频提取在 LCDN 节点 512KB 断流时无备用镜像可切，且 yt-dlp 兜 | 切源和降清晰度有用例，待弱网实测 |
| [#344](https://github.com/LeisureLake/agy-hakimipara/issues/344) | [Bug] hakimi-qq-call 0.2.1 在沙箱内检测不到已安装的 Python 3.13 x64（新版 p | 宿主探测有覆盖。插件端仍缺同一解释器的版本、位数、安装一致性证明，关联 #369 |
| [#343](https://github.com/LeisureLake/agy-hakimipara/issues/343) | [Feature] 支持备份与恢复猫猫长期记忆、角色卡和插件设置 | 备份校验与新目录恢复已测，待真实旧版副本比对。互通授权保持关闭 |
| [#341](https://github.com/LeisureLake/agy-hakimipara/issues/341) | [Bug] 实时围观会话标签重复：旧版裸 key 与 qq: 前缀 key 共存，计数及时间线筛选分裂 | 历史键归一和时间线过滤有用例，待真实混合存档 |
| [#336](https://github.com/LeisureLake/agy-hakimipara/issues/336) | [Feature] QQ 空间定时说说支持反重力 Agent 模式、生图失败不发图，以及多源防同质化动态机制 | 有定时配图、降级及去重。待跨重启去重、定时 Agent 与交互生图能力分别核实 |
| [#335](https://github.com/LeisureLake/agy-hakimipara/issues/335) | [Feature] 建议为每日日程（agy-daily-schedule）LLM 生成提示词补充字段字数与简洁度约束 | 日程提示约束已覆盖，待多日实际生成 |
| [#334](https://github.com/LeisureLake/agy-hakimipara/issues/334) | [Bug] v4.9.10 多角色与非猫猫人设下仍存在 7 处残余 OOC / 角色路由错位问题 | 角色、摘要、身份分区有用例，待多角色连续切换 |
| [#333](https://github.com/LeisureLake/agy-hakimipara/issues/333) | [Feature] 群聊防恶意刷 @ 自动警告并临时拉黑冷却（0 Token 拦截） | 纯提及和戳一戳已有冷却测试，待真实 OneBot 事件 |
| [#332](https://github.com/LeisureLake/agy-hakimipara/issues/332) | 哈基米接受@时模型看到的是QQ昵称而不是@实际显示的群昵称 | 群名片优先已有覆盖，待真实名片刷新 |
| [#328](https://github.com/LeisureLake/agy-hakimipara/issues/328) | [建议/修复] 微信 4.x 群聊（whale-wechat-adapter）补齐连续对话接续、多别名免@点名与 gro | 微信别名及追问已有测试，待真实群聊。独立于微信表情包问题 |
## 主程序 PR（6）
| 条目 | 主题 | 已有证据及下一步 |
|---|---|---|
| [#373](https://github.com/LeisureLake/agy-hakimipara/pull/373) | feat(memory): 群聊提及群友时自动召回其简要画像（不含 user_id） | 已有同群候选限制，待误匹配和隐私复验 |
| [#370](https://github.com/LeisureLake/agy-hakimipara/pull/370) | fix(bridge): 修复 <lookup/> 续期只读租约时 cfg 未定义导致会话卡死 | 查询租约已有测试，待真实连续工具调用 |
| [#366](https://github.com/LeisureLake/agy-hakimipara/pull/366) | feat(memory): 支持群聊画像按水位全量分批、记忆专用模型独立覆盖与可选夜间自动画像整理 | 已有 1501 条分批测试，待夜间任务、水位与中断恢复验证 |
| [#362](https://github.com/LeisureLake/agy-hakimipara/pull/362) | fix(live): 对齐控制台群聊插话与后台提醒提示词至零写工具极速标签协议 | 控制台插话、租约与取消有覆盖，待实发 |
| [#353](https://github.com/LeisureLake/agy-hakimipara/pull/353) | fix(qzone): 修复楼中楼评论解析函数名拼写错误并过滤 qzone_v6 占位图 | JSONP、占位图过滤与业务错误已测，待真实楼中楼 |
| [#331](https://github.com/LeisureLake/agy-hakimipara/pull/331) | feat(market): 插件详情页预览图支持悬停提示与点击查看大图灯箱 | 浏览器预览有验证，待真机触摸与焦点恢复 |
## 社区投稿 Issue（5）
| 条目 | 主题 | 已有证据及下一步 |
|---|---|---|
| [#372](https://github.com/LeisureLake/agy-hakimipara/issues/372) | [MOD投稿] 知识智慧图谱 wisdom-graph v2.0.0 | 暂缓，待记忆权限隔离 |
| [#361](https://github.com/LeisureLake/agy-hakimipara/issues/361) | [MOD投稿] Hachioji Vocal Studio · 猫猫歌姬工坊 (hachioji-vocal-studi | 公示文件数、大小不符，需核包 |
| [#348](https://github.com/LeisureLake/agy-hakimipara/issues/348) | [MOD投稿] 实时聊天网页棋社 · AGY 棋室 (hakimi-chess-club@v1.4.0) | 标题 1.4.0、包 1.4.3，和 #345 合并核对 |
| [#345](https://github.com/LeisureLake/agy-hakimipara/issues/345) | [MOD投稿] 实时聊天网页棋社 · AGY 棋室 (hakimi-chess-club@v1.4.0) | 附件大小不符，与 #348 同插件 |
| [#322](https://github.com/LeisureLake/agy-hakimipara/issues/322) | [MOD投稿] 本地一起听 (local-ncm-sense@v1.2.0) | 待 Windows 和隐私复验 |
## 社区插件 PR（11）
| 条目 | 主题 | 已有证据及下一步 |
|---|---|---|
| [#369](https://github.com/LeisureLake/agy-hakimipara/pull/369) | feat(mods): 升级插件 哈基米·QQ 语音电话 (hakimi-qq-call@v0.2.2) | 22700723 · 退回补证，见 #344 |
| [#368](https://github.com/LeisureLake/agy-hakimipara/pull/368) | feat(mods): 投稿插件 哈基米·全网搜图 (seele-image-search@v1.0.0) | ae1834e4 · 高风险，暂缓 |
| [#365](https://github.com/LeisureLake/agy-hakimipara/pull/365) | feat(mods): 投稿插件 库街区查询与签到 (kurobbs-query@v1.6.0) | 868fd701 · 高风险，暂缓 |
| [#364](https://github.com/LeisureLake/agy-hakimipara/pull/364) | feat(mods): 投稿插件 哈基米·米游社助手 (hakimi-miyoushe@v1.0.0) | 205c5de7 · 高风险，暂缓 |
| [#363](https://github.com/LeisureLake/agy-hakimipara/pull/363) | feat(mods): 投稿插件 异环练度与签到 (yihuan-panel@v1.8.2) | 57660fe4 · 高风险，暂缓 |
| [#347](https://github.com/LeisureLake/agy-hakimipara/pull/347) | feat(mods): 升级插件 哈基米·主人特权 (owner-quiet@v1.5.5) | cb18ea70 · 高风险，暂缓 |
| [#340](https://github.com/LeisureLake/agy-hakimipara/pull/340) | feat(mods): 投稿插件 群聊防狂戳节流 (poke-guard@v1.5.0) | ea21deec · 中风险，先隔离测试 |
| [#339](https://github.com/LeisureLake/agy-hakimipara/pull/339) | feat(mods): 投稿插件 猫猫共读书房 (book-companion-bridge@v1.0.0) | b5943e72 · 高风险，暂缓 |
| [#338](https://github.com/LeisureLake/agy-hakimipara/pull/338) | feat(mods): 投稿插件 对话保持意图判官 (followup-judge@v1.0.0) | 35a65e5c · 高风险，暂缓 |
| [#337](https://github.com/LeisureLake/agy-hakimipara/pull/337) | feat(mods): 投稿插件 大乱斗海克斯推荐 (haidou-hex@v1.3.0) | 60cd3c72 · 中风险，先隔离测试 |
| [#329](https://github.com/LeisureLake/agy-hakimipara/pull/329) | feat(mods): 升级插件 自定义恶魔轮盘（PVE 角色对决） (buckshot-dealer@v2.0.1) | b3e5d301 · 高风险，暂缓 |
