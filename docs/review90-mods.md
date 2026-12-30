# 第 90 轮社区插件 PR 静态审核

审核范围为 11 个指向 mods-registry 的 PR。未执行投稿内容，未安装第三方依赖，未连接外部服务，未合并或回复。这里的风险等级用于安排审核，不能代替实机验收。

## 检查范围与结果

对照 registry 快照 `a360bfe2f36389a8d24222055ae1cea8bf942ea5`。用 Git 对象读取投稿目录的 200 个普通文件，按每个 PR 与 registry 的共同祖先核对变更；均未发现目录内符号链接。11 份清单均声明 API 1 及 MIT，包含 LICENSE。新插件 8 个、升级 3 个。

宿主 developerCheck 对 11 个目录未给出阻断。10 个目录触发 IO01 建议（包括测试代码）；#369 和 #364 有依赖复核提示。额外单独对 67 个 JS 文件用 Node --check、18 个 Python 文件用 ast.parse 验证语法，均通过。未执行投稿脚本或插件自带测试，HTML 内嵌代码、依赖来源、许可与运行时行为仍需人工确认。

## 按快照逐项记录

### [#369](https://github.com/LeisureLake/agy-hakimipara/pull/369) hakimi-qq-call · 0.2.1 → 0.2.2

**高 · 退回补证**　[审核快照](https://github.com/LeisureLake/agy-hakimipara/tree/22700723d31022d834d718806922170a8ffc4e97/extensions/hakimi-qq-call)　目录 11 文件，变更 9 文件。声明权限 `process, filesystem, network`。

index.mjs:93–99 的 hasPython313 仅看 py.exe -3.13 --version 的退出码。安装入口 248–255 和诊断入口 292–293 仍依赖该检测。主人命令 223 已检查 isOwner、private 和会话键。setup_call.py:84–88 创建 venv 并执行 pip 安装。

不能把本 PR 当成 #344 的结单依据。要求独立的 3.13 x64 检查、解释器选择与安装使用同一路径、分开报告启动器不可用与位数不符。仅允许最小宿主环境，不透传整个用户环境。用模拟来电检查白名单、拒绝回拨、退出及音频设备释放。

### [#368](https://github.com/LeisureLake/agy-hakimipara/pull/368) seele-image-search · 新增 → 1.0.0

**高 · 暂缓**　[审核快照](https://github.com/LeisureLake/agy-hakimipara/tree/ae1834e4f055f3358ef99b9e6011ef531f495392/extensions/seele-image-search)　目录 9 文件，变更 9 文件。声明权限 `network, process, filesystem, onebot`。

media.mjs:25–28、60、79 提供网络超时、图像大小和 FFmpeg 子进程限制。index.mjs:7–10 组合外部溯源和本机 OneBot 发图。

明确图片传给外部服务的范围与授权，默认不传历史或私密图片。补异常下载、超时清理、原生投递结果不确定时不重复回图和多会话隔离测试。

### [#365](https://github.com/LeisureLake/agy-hakimipara/pull/365) kurobbs-query · 新增 → 1.6.0

**高 · 暂缓**　[审核快照](https://github.com/LeisureLake/agy-hakimipara/tree/868fd701e5ef096d65fe5c99e0000eb5c6cda31c/extensions/kurobbs-query)　目录 12 文件，变更 12 文件。声明权限 `network, filesystem, process, onebot`。

adapter-crypto.mjs:25、59–62 通过系统进程调用 DPAPI，失败时降级为本机密钥文件。index.mjs:404、473 支持定时及手动签到。

需要明确降级保护差异并让用户决定。验证账号隔离、解绑清理、定时手动并发去重、密钥不可用时不覆盖已有绑定。将阻塞式平台调用退出消息热路径。

### [#364](https://github.com/LeisureLake/agy-hakimipara/pull/364) hakimi-miyoushe · 新增 → 1.0.0

**高 · 暂缓**　[审核快照](https://github.com/LeisureLake/agy-hakimipara/tree/205c5de78f33ca9128cc19b0b14a2ab7a9e3395d/extensions/hakimi-miyoushe)　目录 81 文件，变更 81 文件。声明权限 `network, filesystem, process, onebot`。

index.mjs:21–29 在模块载入时调用 prepare，加载失败会被忽略。onebot-delivery.mjs:15–22、94–106 解析群与私聊目标。

改为明确确认后安装依赖并展示版本来源及失败原因。补离线导入不联网、注销清理、账户切换与卡片投递的隔离测试，并复核随包图像授权。

### [#363](https://github.com/LeisureLake/agy-hakimipara/pull/363) yihuan-panel · 新增 → 1.8.2

**高 · 暂缓**　[审核快照](https://github.com/LeisureLake/agy-hakimipara/tree/57660fe4044170741bac48727ec2d03285b31d4f/extensions/yihuan-panel)　目录 15 文件，变更 15 文件。声明权限 `network, filesystem, process, onebot`。

adapter-crypto.mjs:46–62 也有 DPAPI 降级。adapter-render.mjs:16、319–327 处理浏览器选择、关闭和超时退出。

补无浏览器、渲染中断、重复任务、子进程回收、账号切换后缓存隔离验证。密钥降级与定时签到需分别授权。

### [#347](https://github.com/LeisureLake/agy-hakimipara/pull/347) owner-quiet · 1.5.4 → 1.5.5

**高 · 暂缓**　[审核快照](https://github.com/LeisureLake/agy-hakimipara/tree/cb18ea7040eb41bee8a69a1b2601f437e22b3e24/extensions/owner-quiet)　目录 13 文件，变更 6 文件。声明权限 `filesystem, network`。

index.mjs:58–96 对主人账号、会话、确认动作进行校验，122 行涉及群内主人身份。groups.mjs:10 存在本机状态缓存。

确认群内主人的能力边界不能隐含授予 5.0 的主人私聊总控。补多账号同号、重复确认、群目标变更、撤销及确认过期案例；管理员动作逐项复核。

### [#340](https://github.com/LeisureLake/agy-hakimipara/pull/340) poke-guard · 新增 → 1.5.0

**中 · 先隔离测试**　[审核快照](https://github.com/LeisureLake/agy-hakimipara/tree/ea21deeca264471aad2ab87fd0e10944cc806e00/extensions/poke-guard)　目录 7 文件，变更 7 文件。声明权限 `filesystem`。

index.mjs:91–96 有按会话与成员划分的窗口。353–365 在会话读取时同步 stat，变化后读取并解析完整社交状态。含 tests/poke-guard.test.mjs，本次未执行。

建议改用宿主传入的会话快照，核对大存档与频繁消息下的延迟、统计边界以及与 #333 连续提及限流同时启用时的行为。

### [#339](https://github.com/LeisureLake/agy-hakimipara/pull/339) book-companion-bridge · 新增 → 1.0.0

**高 · 暂缓**　[审核快照](https://github.com/LeisureLake/agy-hakimipara/tree/b5943e720b6574cedbcc7297ae813f05a3395cf0/extensions/book-companion-bridge)　目录 12 文件，变更 12 文件。声明权限 `filesystem`。

index.mjs:27–32 指向桌面插件和共享书架目录，157–164 有主人私聊判断，184–196 提供安装配套 AGY 插件的动作。

书架读取和桌面插件安装需分开许可，写入前备份并支持撤销。核对机器人运行面隔离、书籍内容不跨群、工具侧权限、EPUB 解压上限与解析取消。

### [#338](https://github.com/LeisureLake/agy-hakimipara/pull/338) followup-judge · 新增 → 1.0.0

**高 · 暂缓**　[审核快照](https://github.com/LeisureLake/agy-hakimipara/tree/35a65e5c4cf8f7ba54de616275c9bcbdb2941971/extensions/followup-judge)　目录 6 文件，变更 6 文件。声明权限 `network`。

index.mjs:124、154 体现跟进判定和降级逻辑。llm-judge.mjs:131–133、179–192 处理外部请求与取消。

要求默认离线、按群明确授权外发及最小上下文，列明第三方、费用与保留范围。验证拒绝授权和超时后不外发、不重复续聊，不把外部调用宣传为零成本。

### [#337](https://github.com/LeisureLake/agy-hakimipara/pull/337) haidou-hex · 新增 → 1.3.0

**中 · 先隔离测试**　[审核快照](https://github.com/LeisureLake/agy-hakimipara/tree/60cd3c72be24ff1e9f60551ea960470abd3eb01a/extensions/haidou-hex)　目录 7 文件，变更 7 文件。声明权限 `filesystem, network`。

haidou-client.mjs:13–17 定义缓存和超时；1916–1923 有预热计时器和代际控制。

验证 Lite、暂停、热卸载和网络中断时取消预热；核对缓存上限、数据标注和同步 I/O 的触发频率。

### [#329](https://github.com/LeisureLake/agy-hakimipara/pull/329) buckshot-dealer · 2.0.0 → 2.0.1

**高 · 暂缓**　[审核快照](https://github.com/LeisureLake/agy-hakimipara/tree/b3e5d301db6add98ba08379eddac9d33e8edf9cb/extensions/buckshot-dealer)　目录 27 文件，变更 7 文件。声明权限 `network, filesystem, process, onebot, plugin-config`。

src/router.mjs:43、135、371 归一群会话并判断合并转发。src/delivery.mjs:50–64 处理直接发图、合并转发和投递队列。

验证多机器人同群的回合与队列隔离、与 group-duel 同装时命令消歧、提醒取消、投递去重及对其他插件配置的最小读取范围。

## #344 与 #369 的专项验收

在临时用户配置中组合测试旧 py.exe 和 WindowsApps 启动器、仅 3.12、仅 3.13 x64、3.13 x86、多个 Python 并存、沙箱限制 LOCALAPPDATA、已有独立 venv。记录平台、位数、启动器与最终解释器是否一致以及失败提示。不得使用真实电话或真实群消息。本次仅做静态审查，不宣称这些组合已经通过。

审核范围不含仅以 Issue 投稿、没有 PR 快照的插件。变更提交后需重新核对差异。
