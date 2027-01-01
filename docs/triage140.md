# 第 140 轮双仓开放工单复核

2027-01-01 23:45–23:48（UTC+8）取样。GitHub 按仓库、类型和开放状态查询，读取有评论的 Issue 及全部 PR 的讨论、行评和评审，共 151 条记录，含机器评审。按 Git 远端引用核对每个 PR 的头提交。

- [源码库](https://github.com/LeisureLake/agy-hakimipara-v5-source) beta `75c72581`，开放 Issue 和 PR 均为 0。
- [成品库](https://github.com/LeisureLake/agy-hakimipara) beta `14a46c30`，开放 Issue 40、PR 13。main `a44ebd52` 和 mods-registry `e4c89488` 独立核算。
- 对照[第 130 轮](acceptance130.md)、现有 TypeScript 与测试。短名对应 `tools/audit-<短名>.test.mjs`，少数脚本直接列文件名。140 后缀指当前工作区新增的验收用例，结果以本轮最终报告为准。本表不能代替本轮回归、实机收件或商店发布证明。

**建议处理顺序**　先处理 3 项去重，再由维护者在最终构建和 CI 通过后确认 31 项 Issue 候选、9 项已移植 PR。移植项按等效实现说明来源后关闭，保留原作者署名，无需重复合并旧 JS。另有 7 项待验、3 项待决。关闭前需重新核对新增回复与提交。本清单未执行评论、关闭或合并。

2027-01-02 00:24（UTC+8）增量核对，双仓开放项数量不变，#367、#378 新增留言，已从候选移至待验。

## Issue（40）

|编号|建议|核对依据及剩余条件|
|---|---|---|
|[#328](https://github.com/LeisureLake/agy-hakimipara/issues/328)|候选|微信接续、别名与群风格。whale-input、media86、roles86|
|[#332](https://github.com/LeisureLake/agy-hakimipara/issues/332)|候选|群名片优先，缺失回退昵称。roles86|
|[#333](https://github.com/LeisureLake/agy-hakimipara/issues/333)|候选|纯 @ 和补充评论中的戳一戳共用限频，主人豁免。mention88、integration90|
|[#334](https://github.com/LeisureLake/agy-hakimipara/issues/334)|候选|切角色后重新解析身份、归纳和失败重放。persona86、self86|
|[#335](https://github.com/LeisureLake/agy-hakimipara/issues/335)|候选|日程生成字段精简，保留引用名。host88|
|[#336](https://github.com/LeisureLake/agy-hakimipara/issues/336)|候选|定时说说、图库授权撤销、重复投递控制。media88、qzone101、qzone111|
|[#341](https://github.com/LeisureLake/agy-hakimipara/issues/341)|候选|旧 QQ 键归一、歧义键保留、先筛选时间线再截取。session-catalog、sessions-and-live、safety86|
|[#343](https://github.com/LeisureLake/agy-hakimipara/issues/343)|候选|长期记忆、角色及插件备份，损坏包拒绝恢复。backup86、backup90|
|[#344](https://github.com/LeisureLake/agy-hakimipara/issues/344)|候选|Windows 插件 Python 环境与宿主路径隔离。console90、host88|
|[#346](https://github.com/LeisureLake/agy-hakimipara/issues/346)|候选|视频中断切镜像、刷新源，取消不入缓存。video86|
|[#349](https://github.com/LeisureLake/agy-hakimipara/issues/349)|候选|桌面配置与机器人运行目录隔离。updater86、console90|
|[#350](https://github.com/LeisureLake/agy-hakimipara/issues/350)|候选|普通好友私聊称谓和空历史。safety86|
|[#351](https://github.com/LeisureLake/agy-hakimipara/issues/351)|候选|Vertex 语音直接鉴权和缓存回收。media88，未实付|
|[#352](https://github.com/LeisureLake/agy-hakimipara/issues/352)|候选|工作室按请求选择后端和受控回退，支持取消。media88|
|[#354](https://github.com/LeisureLake/agy-hakimipara/issues/354)|候选|空间巡逻识图与可选主模型，撤权与轻量模式。media88|
|[#355](https://github.com/LeisureLake/agy-hakimipara/issues/355)|候选|长视频预算和已看标记，失败不提交。video86|
|[#356](https://github.com/LeisureLake/agy-hakimipara/issues/356)|候选|旧数据迁移、混合状态归一与损坏存档保护。safety86、upgrade127|
|[#357](https://github.com/LeisureLake/agy-hakimipara/issues/357)|候选|外部路由隔离和补充评论的真实回复状态。integration90|
|[#358](https://github.com/LeisureLake/agy-hakimipara/issues/358)|待验|反馈在 325d98c 仍漏图。vision115、vision119、compat-media140 已覆盖冷图及引用优先级，需在外部 API 实测引用图加 @、同人补问、不同人干扰，记录下载及缩图次数|
|[#359](https://github.com/LeisureLake/agy-hakimipara/issues/359)|候选|作用域统计、公开入口及评论追加的视觉标注与去重。stickers90|
|[#360](https://github.com/LeisureLake/agy-hakimipara/issues/360)|候选|Telegram 图片暂存受限路径，模型请求后清理。telegram86、integration90|
|[#367](https://github.com/LeisureLake/agy-hakimipara/issues/367)|待验|[追加复测](https://github.com/LeisureLake/agy-hakimipara/issues/367#issuecomment-8285202534) 报告首次投递、说话人回退与意图识别边界，需复验。ff29502a 的追加反馈已由跨轮水位、情绪、预构建、撤回重试及口语测试覆盖。water112、tactics112、retry112、intents113，另有第 112 轮独立三群复验|
|[#371](https://github.com/LeisureLake/agy-hakimipara/issues/371)|待验|verify-pet90.py 检查回读，需最新动画构建独立连续 30 小时资源曲线，旧版本时间不累计|
|[#375](https://github.com/LeisureLake/agy-hakimipara/issues/375)|候选|Telegram 引用、话题根排除及动态贴纸缩略图。issues375-376|
|[#376](https://github.com/LeisureLake/agy-hakimipara/issues/376)|候选|沉默判官档位及自定义标准兼容。issues375-376|
|[#377](https://github.com/LeisureLake/agy-hakimipara/issues/377)|候选|动图输入与转码。animation111，路径限制见 #388|
|[#378](https://github.com/LeisureLake/agy-hakimipara/issues/378)|待验|[追加复测](https://github.com/LeisureLake/agy-hakimipara/issues/378#issuecomment-8285203175) 涉及连续追问、旧开关范围和按需读取，需复验。日程分钟变化、历史和跨群片段去重。prompts111、time393|
|[#379](https://github.com/LeisureLake/agy-hakimipara/issues/379)|候选|关闭口吻注入时保留数值，阻止主动任务旁路。prompts111|
|[#380](https://github.com/LeisureLake/agy-hakimipara/issues/380)|候选|黑话确认与研究阈值分离。slang111|
|[#381](https://github.com/LeisureLake/agy-hakimipara/issues/381)|候选|定向制图与重发分流，保留冷却及文本锁。vision115|
|[#382](https://github.com/LeisureLake/agy-hakimipara/issues/382)|候选|Vertex 生图、令牌重试、配置写入失败保旧。vertex115，未实付|
|[#383](https://github.com/LeisureLake/agy-hakimipara/issues/383)|待验|host115、compat140 检查宿主授权及引擎诊断，需真实在线升级后核对仅客户端模式、进程重载和缺授权提示|
|[#384](https://github.com/LeisureLake/agy-hakimipara/issues/384)|去重|旧版智慧图谱投稿，关联 #385。保留 #398 和 #399 跟踪新版|
|[#386](https://github.com/LeisureLake/agy-hakimipara/issues/386)|待验|qzone115、compat140 覆盖纯 CLI 禁用桌面选项和可撤销。按提报的兼容方案复验撰文、巡检和配图，单列仍需桌面的能力|
|[#388](https://github.com/LeisureLake/agy-hakimipara/issues/388)|候选|动图 MP4 仅允许受控缓存直接子文件。issues126|
|[#389](https://github.com/LeisureLake/agy-hakimipara/issues/389)|候选|按作用域均衡取样、画像软配额、全局新热混排与索引。graph127、issues126|
|[#390](https://github.com/LeisureLake/agy-hakimipara/issues/390)|候选|睡眠归纳超时、积压分配和保活。sleep126、issues126|
|[#391](https://github.com/LeisureLake/agy-hakimipara/issues/391)|候选|默认关闭，按键迭代、撤权、重放及检索隔离。privacy127、compat-media140、dlq126、legacy-knowledge127，公开内容仍须人工抽查|
|[#397](https://github.com/LeisureLake/agy-hakimipara/issues/397)|待验|main 的工作流与镜像不同步。本地独立候选 e1f24946 仅更改文档镜像，待维护者另行授权合入原分支并验证 CI|
|[#398](https://github.com/LeisureLake/agy-hakimipara/issues/398)|待决|新版智慧图谱已转 #399，需确认授权卡片和原投稿的功能差异，保留为投稿跟踪入口|

## PR（13）

|编号|头提交|建议|核对依据及剩余条件|
|---|---|---|---|
|[#331](https://github.com/LeisureLake/agy-hakimipara/pull/331)|`79ca4900`|移植|商店预览、悬停及灯箱。verify-preview110.py|
|[#353](https://github.com/LeisureLake/agy-hakimipara/pull/353)|`a4d1b9e1`|移植|楼中楼解析、非零业务码及空结果区分。integration90、qzone115|
|[#362](https://github.com/LeisureLake/agy-hakimipara/pull/362)|`53ea174e`|移植|实时插话权限绑定、撤回、过期和未读保护。40d706f、6965d92、live86、live138|
|[#366](https://github.com/LeisureLake/agy-hakimipara/pull/366)|`48de04af`|移植|群画像按水位分批与失败恢复。business90|
|[#370](https://github.com/LeisureLake/agy-hakimipara/pull/370)|`2576a01b`|移植|只读查询续期。business90|
|[#373](https://github.com/LeisureLake/agy-hakimipara/pull/373)|`814bc59b`|移植|提及群友时按作用域召回及数量上限。member-recall90|
|[#385](https://github.com/LeisureLake/agy-hakimipara/pull/385)|`c4768660`|去重|由 #399 接续。旧版缺身份放行风险，禁止直接合入|
|[#387](https://github.com/LeisureLake/agy-hakimipara/pull/387)|`7ebc0c3f`|移植|空间楼中楼详情代理与回复归属。qzone115|
|[#394](https://github.com/LeisureLake/agy-hakimipara/pull/394)|`08eac5c7`|移植|后续增量已覆盖显式自然语言触发、持久缓存、计费限额、撤权、响应体上限。search394、search138，未实付|
|[#395](https://github.com/LeisureLake/agy-hakimipara/pull/395)|`89cb5005`|去重|原投稿与现行商店无差异。独立的 1.4.2 存档与身份修补需单独准入|
|[#396](https://github.com/LeisureLake/agy-hakimipara/pull/396)|`a272a5b4`|移植|生成图按会话授权归档、撤回、TTL 和容量上限、控制台。f413132、archive396、media-ui138|
|[#399](https://github.com/LeisureLake/agy-hakimipara/pull/399)|`e2927d00`|待决|仅采纳审核卡片方案。禁止自动读取冷库、群画像及跨会话记忆，不直接合入投稿|
|[#400](https://github.com/LeisureLake/agy-hakimipara/pull/400)|`a87b666c`|待决|六爻命令有独立候选，保存历史默认关闭。需核清 hepcat-bot 来源许可、移植权和历法准确性|

## 三个社区插件

本地商店评审记录见独立商店工作树 `review138/README.md`。从 da646e97 到 e4c89488 三个插件目录无差异。智慧图谱只接受授权卡片，今日人品单独修复了并发写和越权重置，六爻仍需来源核验。原投稿、独立修订包、宿主安装验证和公开上架分别判断。关闭旧投稿或空提交不代表批准新包。
