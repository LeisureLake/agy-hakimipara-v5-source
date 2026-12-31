# 第 115 轮 BETA 本地修复与复验

2026-12-31，基于第 114 轮本地 72afcc4 的独立工作树 qa/issues115。保留两仓 main、线上 beta、现有安装、工单与长测。构建沿用 5.0.0-rc.2 版本字段，不能用版本号把本地修复混同于成品仓 325d98cb。以下是相关行为覆盖，未代替每个反馈人的环境复现或远端审查。

## 34 个 Issue 和 8 个 PR

|编号|处理|范围与限制|测试线索|
|---|---|---|---|
|[#383](https://github.com/LeisureLake/agy-hakimipara/issues/383)|本轮修复|授权宿主诊断和升级指引，区分检测结果、已保存和就绪。宿主未授权无法直连，不从其他进程提取凭据。|host115|
|[#358](https://github.com/LeisureLake/agy-hakimipara/issues/358)|本轮修复|引用图片、裸 @、同人短时追问，外部 API 冷图等待与同批去重。保留用户超时、消息身份及事实核查限制。|vision115、原测 batch5|
|[#381](https://github.com/LeisureLake/agy-hakimipara/issues/381)|本轮修复|制图和补发分流、定向上下文、租约前限额检查、节省预设。不能控制插件外部独立调用的计费。|vision115、verify-studio115|
|[#382](https://github.com/LeisureLake/agy-hakimipara/issues/382)|新增通道|Vertex 复用服务账号授权。最多三张参考图，授权失效仅刷新一次，禁跨供应商回退。模拟传输，未实付验证。|vertex115、media88、verify-studio115|
|[#386](https://github.com/LeisureLake/agy-hakimipara/issues/386)|兼容保护|采用提报者的第二方案。纯 CLI 禁止误走桌面主模型撰文、巡检和原生配图，界面说明并可撤销旧配置。未新增 CLI 原生绘图能力。|qzone115|
|[#387](https://github.com/LeisureLake/agy-hakimipara/pull/387) [#353](https://github.com/LeisureLake/agy-hakimipara/pull/353)|本轮修复|楼中楼详情改用 taotao.qq.com，独立测试评论与回复归属。未采用改动原版测试的 PR 测试文件。|qzone115、integration90|
|[#384](https://github.com/LeisureLake/agy-hakimipara/issues/384) [#385](https://github.com/LeisureLake/agy-hakimipara/pull/385)|隔离审查|同一份 wisdom-graph 2.3.0 投稿。独立补丁，尚未准入商店。|见下文|
|[#328](https://github.com/LeisureLake/agy-hakimipara/issues/328) [#332](https://github.com/LeisureLake/agy-hakimipara/issues/332)|既有复验|微信接续、别名、群风格，QQ 群昵称展示。|roles86、media86|
|[#333](https://github.com/LeisureLake/agy-hakimipara/issues/333) [#334](https://github.com/LeisureLake/agy-hakimipara/issues/334) [#335](https://github.com/LeisureLake/agy-hakimipara/issues/335)|既有复验|群防刷、跨角色和身份隔离、日程简洁约束。|mention88、self86、host88|
|[#336](https://github.com/LeisureLake/agy-hakimipara/issues/336) [#354](https://github.com/LeisureLake/agy-hakimipara/issues/354)|既有复验|定时发空间的失败处理、撤权和巡检多模态。|qzone110、qzone111|
|[#341](https://github.com/LeisureLake/agy-hakimipara/issues/341) [#350](https://github.com/LeisureLake/agy-hakimipara/issues/350) [#356](https://github.com/LeisureLake/agy-hakimipara/issues/356) [#357](https://github.com/LeisureLake/agy-hakimipara/issues/357)|既有复验|时间线、普通好友称谓、存档保护与 hybrid 归一化、外部会话隔离。|safety86、integration90|
|[#343](https://github.com/LeisureLake/agy-hakimipara/issues/343) [#344](https://github.com/LeisureLake/agy-hakimipara/issues/344) [#349](https://github.com/LeisureLake/agy-hakimipara/issues/349)|既有复验|备份恢复、独立 Python 环境、配置与宿主目录隔离。|backup86、backup90、console90、updater86|
|[#346](https://github.com/LeisureLake/agy-hakimipara/issues/346) [#355](https://github.com/LeisureLake/agy-hakimipara/issues/355)|既有复验|视频换源、码率上限和失败不记已看。|video86|
|[#351](https://github.com/LeisureLake/agy-hakimipara/issues/351) [#352](https://github.com/LeisureLake/agy-hakimipara/issues/352)|既有复验|Vertex 语音与工作室回退、取消。|media88|
|[#359](https://github.com/LeisureLake/agy-hakimipara/issues/359) [#360](https://github.com/LeisureLake/agy-hakimipara/issues/360) [#375](https://github.com/LeisureLake/agy-hakimipara/issues/375) [#376](https://github.com/LeisureLake/agy-hakimipara/issues/376)|既有复验|表情可见性、Telegram 图片与引用、精判档位。|stickers90、telegram86、issues375-376|
|[#367](https://github.com/LeisureLake/agy-hakimipara/issues/367)|既有复验|跨轮未见水位、防串人、重试撤回、意图分类。|water112、retry112、tactics112、intents113|
|[#371](https://github.com/LeisureLake/agy-hakimipara/issues/371)|部分复验|桌宠强制 2D 与自动模式均零回读，不能等价于 30 小时长测。|verify-pet90|
|[#377](https://github.com/LeisureLake/agy-hakimipara/issues/377) [#378](https://github.com/LeisureLake/agy-hakimipara/issues/378) [#379](https://github.com/LeisureLake/agy-hakimipara/issues/379) [#380](https://github.com/LeisureLake/agy-hakimipara/issues/380)|既有复验|动图、日程去重、人设软化旁路和黑话阈值。|animation111、prompts111、slang111|
|[#331](https://github.com/LeisureLake/agy-hakimipara/pull/331)|既有复验|插件图预览、重试、触控和切页取消。|verify-preview110|
|[#362](https://github.com/LeisureLake/agy-hakimipara/pull/362) [#370](https://github.com/LeisureLake/agy-hakimipara/pull/370)|既有复验|实时插话权限、取消及只读租约续期失败处理。|live86、business90|
|[#366](https://github.com/LeisureLake/agy-hakimipara/pull/366) [#373](https://github.com/LeisureLake/agy-hakimipara/pull/373)|既有复验|分批画像、专用模型、群成员召回隔离。|business90、member-recall90|

## 实测

- 构建 npm run build:standalone，995 个模块，0 遗漏。增加 vertex-client 和 vertex-image，并登记安装清单。质量、依赖边界、演进、差异、维护比较通过。995/995 静态评分至少 95，0 空 catch、0 超 150 行函数、0 超 1000 行文件、0 循环依赖。
- Git v4.9.10 8b8878ea 与 sing-cover 0169d308。首次环境预检缺 MSYS 标准库，补齐同一解释器配套库后验证真实符号链接。首次完整测试 192/196，按消息隔离已完成的图片缓存并对三个非首屏面板启用既有无损压缩，3445.36 KiB → 3441.41 KiB。最终从头执行 196 个唯一入口，196 通过，失败、跳过、取消、超时、遗漏、待办均为 0，8 份夹具与标签 SHA-256 一致。本地 compat 既有 3 处非换行差异未更改，使用标签原件，regression-hashes.json 未动。完整结果在本机 dist/tag-4910-with-singer.json。
- 54 个测试文件串行 322/322，含本轮 15 个新增 Node 用例。专项及关联 21/21、采样 15/15、间接阻塞 7/7，存在交叉，不相加。Chromium 测试通过插件预览、桌宠、控制台、导航、首次使用与异常恢复、工作室 1240/390 两视口。预设保留严格限制且仅显式保存时提交。新增测试已接入源码 CI，未推送。
- 同步 I/O 复采 10 个受影响点位。1107 行台账，1063 个活跃点位中 1049 个有合成命中，2698 条轨迹。14 个仍缺运行证据。两条变更路径逐边复核，见 gate94.md。间接检查最终无未登记新增或退役，4110 个待动态确认的调用归属不能视为已消除。
- 三组独立旧长测只读检查，21:45 北京时间分别为 109 轮 1235/4320、111 轮 557/4320、113 轮 248/4320。超预算窗口分别为 5、4、4 个，未重置。北京时间 21:04、21:06、21:11、21:13 三者同时超过 100 ms，最高 392.7 ms，同窗口被记录的同步 I/O 峰值不超过 4.3 ms。尚不足以区分系统调度、机器负载或未采样操作。不能用这三组旧提交作本轮长稳通过证明。

## 社区插件独立审查

PR 385 快照 c4768660。发现主人校验对缺失身份放行、私人日记进入 global:diary 和可选远程提炼按流水号跨群混批风险。独立修补包在本机上级目录 wisdom385.patch。对照 GitHub 文件对象校验后，git apply --check 和 node --check 通过。使用内存 SQLite 对补丁的卡片和节点查询做 10 项过滤检查。没有加载第三方插件、授予网络权限或向外部接口提交数据。完整插件在沙箱的旧索引、跨群联想、撤权、外部接口及文件访问仍需审核，暂不合入商店。

## 实机复验条件

1. 在隔离副本从 4.9.10 升级。无授权时检查控制台显示原因且不会误报就绪，再用桌面宿主正常授权启动验证 client-ls。仅记录状态，不记录令牌。
2. 仅在获准测试群验证引用图、同人连续发图、新消息复用同 URL、超额拒绝、撤回与补发。确认无非目标图片和重复计费。宿主自行发起的工具调用不在插件完全控制范围内。
3. 在授权测试号验证 QQ 空间楼中楼和桌面巡检。纯 CLI 检查禁用及已配置项可撤销。Vertex 需专用测试项目、模型可用性及费用授权，不能把模拟网络当作真实生成成功。
4. 双仓 BETA 更新、远端 CI、正式安装、独立长稳和工单关闭均未执行。
