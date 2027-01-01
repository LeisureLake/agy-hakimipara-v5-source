# 第 130 轮 BETA 控制台修复和开放项核对

2027-01-01。源码基线 3e02e67，成品基线 b6a10026。未更改 4.9.10 原测、夹具、门禁或 MAIN。未部署，未中断既有长测。

## CI 与复现

- [源码工作流 53104370727](https://github.com/LeisureLake/agy-hakimipara-v5-source/actions/runs/53104370727) 在上一轮通过的 8974dce 之后触发。同期成品 [53104418925](https://github.com/LeisureLake/agy-hakimipara/actions/runs/53104418925) 通过。该次成品差异只有 Markdown，源码会重新构建嵌入开发指南的 JS。
- 两个系统的三组原测都在计数时得到 5，要求为 4。第五个匹配位于图标说明字符串，非额外执行的脚本。构建层转义指南内的脚本标签起始符，文案改为不含脚本的静态 SVG。独立测试增加全局起止标记数量检查。单文件体积 3,526,082 字节，小于 3445 KiB。
- Windows 浏览器工作流在 verify-studio115.py 选择 Vertex 时超时，未见 pip 安装错误。离线注入迟到的滚动通知，旧实现展开状态立即变为 false。新实现只在锚点移动后响应外部滚动关闭，选中项定位只滚动菜单自身。验证加入相同事件，1240 和 390 两种宽度通过。无法仅凭远端日志断定全部超时都源于此路径。
- SDK 打包保留可选图标，拒绝盘符路径及通过目录链接越界。合成验证覆盖无图标、内嵌 PNG 字节一致、目录联接和盘符路径拒绝。

## 独立投稿复核

- #395 的提交 89cb5005 与商店 363882c5 的合并差异为零。daily-luck 1.4.1 的 ZIP SHA-256 为 6b01b9365870f10ccc1bf41e2b8b43ee1280a5264b7f564d0705d78c3c662171。5 个文件与商店目录内容逐字节相同。未重复安装。
- #394 增量 08eac5c7 仅隔离验收。保留 Edge 正常启动环境，独立数据目录，浏览器夹具拦截请求，未调用收费 API。原提交及隔离修补后各 73/73。原提交的相同群、不同发送者命中相同图片键。隔离补丁恢复发送者维度，持久化追加命中消息的撤回关联，达到引用上限时丢弃缓存。另验跨用户未命中、同用户复用、重启恢复和后来消息撤回。未移植到 TypeScript 主线，未采纳 PR 的原测修改，仍需审查多进程配额与磁盘异常后的撤权清理。
- #384 / #385 保持独立。原投稿缺失身份有放行路径。此前补丁的 SQLite 过滤谓词 10/10。本轮基于 c4768660 的独立候选补丁限制管理入口为明确 QQ 主人私聊，拒绝未知会话，跨域共现图和全局策略仅用于主人私聊。外部提炼限定显式单群和指定 HTTPS 端点，分群水位。Node 只读权限下 36 个拒绝用例通过。尚需检查宿主权限、旧库污染、跨群内容来源及撤权并发，暂不准入。两个补丁只做本地交付，不随核心分发。

## 源码验收与回退

- 46 项串行检查全部通过，包含性能门禁、短时负载和 17 项浏览器检查。未将短测折算为 72 小时长稳。

- 两次构建完成。固定 Git v4.9.10，挂载 sing-cover，196/196 通过，无失败、跳过或取消。核心 419/419，独立测试 10 + 159 + 24 + 1173 全通过。1013 个模块全部达到 95 分。同步 I/O 证据检查仍为 2681 条合成轨迹、1063 个不同点位，不是生产采样。
- 此次变更只涉及开发工具、指南、下拉菜单与新增断言，没有用户数据迁移。按提交回退须同步重建成品。3e02e67 存在已知 CI 问题，如需回退至已验收版本，可在隔离目录核对 8974dce 与 579bd11，保留后续改动，禁止强推覆盖其他提交。

## 双仓开放项核对

源码仓开放 Issue 和 PR 均为 0。成品仓开放 38 个 Issue 和 10 个 PR。下列为已有实现、验证线索和待验边界，不代表已合并 PR 原始提交或工单已关闭。历史记录见 acceptance115、126、127、129。测试均为隔离运行，未登录真实账号。

|Issue|处理与验证线索|
|---|---|
|[#391](https://github.com/LeisureLake/agy-hakimipara/issues/391)|公共知识默认关闭、隐私过滤 · acceptance127，仍需人工审查公开内容|
|[#390](https://github.com/LeisureLake/agy-hakimipara/issues/390)|睡眠归纳及重放 · acceptance126|
|[#389](https://github.com/LeisureLake/agy-hakimipara/issues/389)|星图作用域采样 · acceptance127|
|[#388](https://github.com/LeisureLake/agy-hakimipara/issues/388)|受控动图路径 · acceptance126|
|[#386](https://github.com/LeisureLake/agy-hakimipara/issues/386)|按提报者第二方案禁用不兼容能力 · qzone115，未新增 CLI 原生生图|
|[#384](https://github.com/LeisureLake/agy-hakimipara/issues/384)|对应 PR 385，隔离补丁待宿主复验|
|[#383](https://github.com/LeisureLake/agy-hakimipara/issues/383)|引擎授权诊断 · host115，未执行真实在线更新|
|[#382](https://github.com/LeisureLake/agy-hakimipara/issues/382)|Vertex 生图 · vertex115，未实付|
|[#381](https://github.com/LeisureLake/agy-hakimipara/issues/381)|制图门控 · vision115、verify-studio115|
|[#380](https://github.com/LeisureLake/agy-hakimipara/issues/380)|黑话阈值 · slang111|
|[#379](https://github.com/LeisureLake/agy-hakimipara/issues/379)|口吻旁路 · prompts111|
|[#378](https://github.com/LeisureLake/agy-hakimipara/issues/378)|增量去重 · prompts111|
|[#377](https://github.com/LeisureLake/agy-hakimipara/issues/377)|动图 · animation111|
|[#376](https://github.com/LeisureLake/agy-hakimipara/issues/376)|精判档位 · issues375-376|
|[#375](https://github.com/LeisureLake/agy-hakimipara/issues/375)|Telegram 引用 · issues375-376|
|[#371](https://github.com/LeisureLake/agy-hakimipara/issues/371)|桌宠无回读 · verify-pet90，未证明 30 小时长期资源稳定|
|[#367](https://github.com/LeisureLake/agy-hakimipara/issues/367)|触发目标与跨轮未读 · 112/113 轮|
|[#360](https://github.com/LeisureLake/agy-hakimipara/issues/360)|Telegram 收图 · telegram86|
|[#359](https://github.com/LeisureLake/agy-hakimipara/issues/359)|表情可见性 · stickers90|
|[#358](https://github.com/LeisureLake/agy-hakimipara/issues/358)|引用图、冷图等待、同人追问 · vision115，待真实客户端复验|
|[#357](https://github.com/LeisureLake/agy-hakimipara/issues/357)|外部通道分类 · integration90|
|[#356](https://github.com/LeisureLake/agy-hakimipara/issues/356)|迁移与存档 · safety86|
|[#355](https://github.com/LeisureLake/agy-hakimipara/issues/355)|视频转码与已看 · video86|
|[#354](https://github.com/LeisureLake/agy-hakimipara/issues/354)|空间巡检 · qzone110|
|[#352](https://github.com/LeisureLake/agy-hakimipara/issues/352)|工作室回退 · media88|
|[#351](https://github.com/LeisureLake/agy-hakimipara/issues/351)|Vertex 语音 · media88|
|[#350](https://github.com/LeisureLake/agy-hakimipara/issues/350)|普通好友身份 · safety86|
|[#349](https://github.com/LeisureLake/agy-hakimipara/issues/349)|宿主隔离 · console90|
|[#346](https://github.com/LeisureLake/agy-hakimipara/issues/346)|视频备用源 · video86|
|[#344](https://github.com/LeisureLake/agy-hakimipara/issues/344)|Python 环境 · updater86|
|[#343](https://github.com/LeisureLake/agy-hakimipara/issues/343)|备份恢复 · backup90|
|[#341](https://github.com/LeisureLake/agy-hakimipara/issues/341)|历史键与时间线 · integration90|
|[#336](https://github.com/LeisureLake/agy-hakimipara/issues/336)|定时说说失败处理 · qzone111|
|[#335](https://github.com/LeisureLake/agy-hakimipara/issues/335)|日程字数 · host88|
|[#334](https://github.com/LeisureLake/agy-hakimipara/issues/334)|身份与角色 · self86|
|[#333](https://github.com/LeisureLake/agy-hakimipara/issues/333)|群防刷 · mention88|
|[#332](https://github.com/LeisureLake/agy-hakimipara/issues/332)|群昵称 · media86|
|[#328](https://github.com/LeisureLake/agy-hakimipara/issues/328)|微信接续、别名、群风格 · roles86|

|PR|处理与验证线索|
|---|---|
|[#331](https://github.com/LeisureLake/agy-hakimipara/pull/331)|预览灯箱已实现 · verify-preview110|
|[#353](https://github.com/LeisureLake/agy-hakimipara/pull/353)|楼中楼解析 · qzone115|
|[#362](https://github.com/LeisureLake/agy-hakimipara/pull/362)|实时插话权限 · live86|
|[#366](https://github.com/LeisureLake/agy-hakimipara/pull/366)|分批画像 · business90|
|[#370](https://github.com/LeisureLake/agy-hakimipara/pull/370)|只读租约续期 · business90|
|[#373](https://github.com/LeisureLake/agy-hakimipara/pull/373)|群成员画像隔离 · member-recall90|
|[#385](https://github.com/LeisureLake/agy-hakimipara/pull/385)|原版缺失身份放行等风险，隔离修补，暂缓商店准入|
|[#387](https://github.com/LeisureLake/agy-hakimipara/pull/387)|详情代理域名 · qzone115|
|[#394](https://github.com/LeisureLake/agy-hakimipara/pull/394)|ff397611 已集成，08eac5c7 独立验收，未合入后续增量|
|[#395](https://github.com/LeisureLake/agy-hakimipara/pull/395)|与现行商店无差异，未重复合入|
