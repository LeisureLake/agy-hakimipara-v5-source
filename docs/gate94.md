# 第 94 轮同步阻塞防回归门禁

在源码仓库根目录、Node 24 和锁定依赖下运行。一条本地只读命令检查当前源码，不执行产品代码，不使用旧构建。

```sh
node tools/check-blocking94.mjs
```

源码工作流 `.github/workflows/source-ci.yml` 在 Windows、Linux 运行，`tools/release-gates.mjs` 的源码预演步骤也显式执行同一命令。公开包不需要私库工具。正反例和动态验证均在源码 CI 及预演按文件串行执行，使用与候选一致的独立构建。

```sh
node --test --test-concurrency=1 tools/audit-indirect93.test.mjs tools/audit-blocking94.test.mjs
node --test --test-concurrency=1 tools/audit-write94.test.mjs
node tools/check-blocking94.mjs --pending
```

## 判定与证据边界

- 初始参考来自第 93 轮隔离源码。与 [位置表](indirect93-sites.csv) 对账，2,172 行中 2,130 个活跃位置，24 处具名导入统一加 fs 前缀后方法计数一致。按重复次数压缩为 2,116 个位置键和 3,744 个调用关系键，分别代表 2,130 次静态出现和 4,243 条直接关系。保留原有 [运行证据](io88-ledger.csv)、[扩展证据](expanded93.csv) 及全部旧门禁。参考状态并不等同于零阻塞证明。
- 复用 `indirect93.mjs` 的 TypeScript 符号和类型解析，覆盖 fs、zlib、child_process、Atomics.wait、node:sqlite 同步访问。同步位置由归一化相对文件、词法作用域、线程类别、操作、循环、分支形态和参数语法树指纹确定，不使用行号。指纹保留参数字面量差异，报告中不打印语句或 SQL。回退提示单独列出当前行号供定位。
- 从所有同步位置反向遍历所有可解析边，检查直接调用、别名、再导出、包装、回调、定时器、循环和可解析的依赖注入。按来源符号、边类型、目标符号、线程和重复次数比较，即使旧函数未变，新调用者也能触发门禁。无逐目录豁免。新增位置或路径失败，删除后残留的旧许可也失败，避免以后无声恢复。仅直接受 node:worker_threads 的 isMainThread 反向分支保护的操作或调用边可静态证明 Worker 隔离。不能仅凭文件名、函数名、局部同名变量或 async 修饰符排除。
- 不能静态确定的动态调度按作用域和行号输出，另见 [重点入口待核清单](indirect93-unresolved.csv)。全图清单包括非业务入口，口径大于重点入口。注册不保证实际执行，注入可能产生保守的额外路径。动态属性、跨函数别名、反射、运行时加载、同作用域内等量调用移位、未带类型的外部数据库和动态 SQL 的成本仍需独立实测。未知路径不能计作安全。正反例包含真实 Worker 动态分派，核对实际执行线程及结果。
- 业务故障试验要求实际触发重试，校验响应、提交、重试计数及心跳间隔 P95 ≤ 20 ms、P99 ≤ 50 ms、最大 ≤ 100 ms。不能用旧版本报告替代候选实测。保留超标样本，诊断性兼容对照单列。合成短测不可推算生产频率或 72 小时稳定性。

## 如何核定一次变更

1. 在冻结源码上先运行默认门禁，将每个新增或移除键与业务改动和实际调用栈对照。检查调用方是否在线，失效路径能否回退到同步实现，是否可能跨入主线程。旧位置不允许按整个模块或目录授权。
2. 优先消除主线程风险。确需保留的调用逐条注明发起入口、定位键、线程、理由、验证命令和失效条件。新线程边界需验证 Worker 身份，无法证实的按可能主线程评审。运行正反例及对应动态业务测试，未触发、超预算或缺少依据时不予核定。
3. `node tools/check-blocking94.mjs --candidate` 只将当前候选 TSV 发往标准输出。可保存到仓库外临时文件，用 `git diff --no-index -- tools/blocking94.tsv <临时文件>` 对照。仅将已审查的具体增减行手工纳入 `tools/blocking94.tsv`，保留评审依据与独立差异。禁止在 CI、预演或本地检查中直接覆盖许可表。
4. 再运行默认门禁，要求新增及过期均为零，再执行本轮动态及全量回归。许可只在指定入口、方向和同步位置仍满足审查条件时有效，调用者、线程、参数语义、阻塞分布或频率改变即重审。历史兼容接口退休时同步删除对应键。

## 第 94 轮首版冻结审查

第一轮比较实际阻断 33 个新增键、5 个退休键。审核对象为输出中的具体调用点，并对照当前来源和实际依赖绑定。没有采用候选整表覆盖。初审通过后记录 1,006 个文件、2,133 个位置、4,064 个待核动态作用域，新增和过期均为零。历史门禁与旧基线不变。

| 审查范围 | 核定内容与理由 | 独立验证及撤销条件 |
|---|---|---|
| `upgrade-assistant.ts` 离线 CLI | `prepareDatabase` 的 DatabaseSync、trusted_schema、两次 prepare 与 get、finally.close 共 7 项，另 10 条调用关系涉及 command、isolated、hardenDir、snapshot、buildCandidate 与恢复入口。停桥后独立进程操作隔离副本，检查未完成任务，网页仅导入 upgradeSummary | `audit-upgrade94.test.mjs` 核对 WAL、回切、锁及管理接口。禁止从在线桥接或控制台直接执行迁移、检查候选库或改变原库 |
| 黑话登记、权限保存、发送游标 | 16 个关系键涉及 inOrder、ensureSlangLearnerSession、handleAccess、postSecurity、advance、flushSession、markTurnStarted、markTurnDelivered、replayCompletedTurns 及其调用者。主线程入口共用按文件排队器，图上合并了不同 task 参数。只在黑话实际绑定中可回到旧的小文件读取及失效时的 unlinkSync。游标及权限绑定不执行黑话逻辑。保留既有失效清理是为阻止过期会话复活，持久化走 writeJsonAsync | `audit-write94.test.mjs` 核对占用、故障、注销和重放。若兼容同步写入器被在线注入、回调跨文件执行、新增同步重试或失效清理出现长尾，必须撤销核定 |
| 控制台打开工作区 | 删除 `console-admin.ts#resolveWindowsDefaultBrowserExe` 中 2 项同步子进程、2 项同步存在性检查及 handleWorkspace 对应风险边。当前用 async 入口及限时子进程 | 若回到同步注册表读取或同步路径校验，原许可已删除，必须阻断 |

本轮只读核验命令 `node --test --test-concurrency=1 tools/audit-blocking94.test.mjs tools/audit-indirect93.test.mjs` 实测 7/7。包含注入、重导出、同步 API 直接当回调、异步正例、身份遮蔽和 Worker 实际动态读取。业务回归结果及冻结版本指纹见总报告。

## 写锁修复后增量审查

首版之后单独审核 `v5/memory-event-writes.ts`。新版本增加 6 个 SQLite 位置及 8 个关系键，撤销 2 个失效关系键。当前检查 1,006 文件、2,139 位置、4,066 个全图待核作用域，0 新增、0 过期。位置表共 5,900 个键，历史文件无改动。

- 限定于 `recordWakeMessage` 收件 → 注册 waitForMemory → `createEventWriter.recordEventAsync` 及其排队任务。由类型接口注入的入口用动态断言补证。涉及的直接同步操作为读取当前超时、将忙等待临时设为零、尝试 BEGIN IMMEDIATE、提交、必要时回滚、恢复原超时。每次重试重新校验来源，提交和异常清理期间不跨 await。旧录入函数和新入口共用 applyEvent。
- [合成对照](expanded94.md) 证明主线程未在锁上等待，核对真实写入行数、WAL 及备份。若后续扩大事务、改为非零阻塞等待、跨 await 持锁、未恢复原超时、跳过身份复核或绕开调用端的写入等待，必须撤销许可。长期运行、多个生产写者和未接入异步入口的消费者不在本次证明范围内。

## 旧版内存学习会话兼容复核

Windows 固定标签黑话窗口在无存档路径、有活动会话时 1/5，因路径解析失败而未提交请求。当前会话获取共用具名 acquire，文件路径仍经过 inOrder，内存分支要求会话已存在，缺少两者时拒绝。主线程复核两条匿名回调边改名为 acquire，新增仅一条从 ensureSlangLearnerSession 到 acquire 的内存直连。未增加同步操作、线程豁免或全局阈值。合计 5,901 个键。固定标签该组复验 5/5，写入专项 10/10。128 号文件撤销点重新采样两次，136 和 143 微秒。若内存适配器开始持久化，或释放时可发生磁盘等待，必须撤销直连许可，按实际存储重新串行化。

## 第 107 轮在线更新交接复核

仅限主线程可能触达的 usage-and-system.ts 中 handleUpdate。原异步路径直接注册 then，成功后调用 schedulePostApply。现在等待异步快照发布，再由 setImmediate 在主线程注册同一 then。人工删除旧 callback 和 call 两行，增加 timer、callback、call 三行。直接同步操作增量为零。同步更新、已有的后处理定时器和重启路径均不变。没有豁免动态调用或改变线程分类。

audit-handoff107 与 audit-recovery100 实测复制期间和远端执行期间均拒绝重复请求，最多四路复制，磁盘满不进入应用阶段。performOnlineUpdate 和 refreshMcp 为注入调用，合成用例不证明生产网络或重启耗时。若改成交接前释放忙锁、快照未完成即应用、增加同步等待或变更重启路径，须撤销并重审上述三条关系。Windows 本地严格验收入口先执行调用图检查，避免仅跑原测时遗漏。

## 第109轮 账单写锁与后台轮询

人工核对 runtime-db.ts 的两处主线程写操作。领取任务的 BEGIN IMMEDIATE 和回收过期任务的单条 UPDATE 各移入 pollQueueWrite 回调，新增这两个调用方和 pollQueueWrite 到 withoutLockWait 的三条调用边。同步站点总量不变，保留 potential-main。只有未进入事务且遇 SQLITE_BUSY 才延后到下一次轮询，恢复原超时后再做领取事务。若扩大豁免错误、延后已开始事务或取消后续重试，须撤销并重审。

audit-queue109 双连接实测，空队列、待办、过期任务三种场景的账本落盘由 3327、3336、3323 ms 降至 4.04、1.08、1.30 ms。保留 2500 ms 限时。audit-billing109 检查跨进程恢复与分批回放再次遇锁。

## 第110轮 旧式受理记录和群员画像争用

旧协议实测持锁退出后两笔均丢失。仅缺少回合或步骤的实时账单沿 recordSessionUsage → recordUnindexedUsage → recordLiveBill 调用现有 appendLine 和 maybeCompact。人工核对四条边和一个解构引用，均保留 potential-main。主线程每个有效旧式帧增加一次原有 JSONL 提交路径，保留同步返回前持久化语义，不另建账本或新增文件操作。快照与正常有序帧不触发。追加失败不允许绕过日志直接累加，压缩保留未确认记录。若扩大到历史快照、引入额外文件写入或改变压缩与回放边界，撤销并重审。

画像任务忙碌与正常下一页互斥，各调用一次 continueTask，登记两个源码调用位置。人工核对该条件更新和过期回收的 prepare/run 四个 SQL 指纹，原子条件更新和无等待回收策略保持不变。忙时延后 30 秒并退回本次领取次数，画像回收至少等待 120 秒。若移除条件保护、允许单次多写或缩短回收期，须重审。audit-memory110 与 audit-legacy110 验证重试、恢复、快照隔离和故障回滚。

## 第111轮 动图媒体处理

手工复核 renderAnimation → renderAnimationVideo → runFfmpeg 两条潜在主线程调用边，登记到 blocking94。没有增加直接同步站点。仅明确支持视频的 CLI 通道可触发转码，复用异步子进程及异步文件读取，不传同步错误文件。限 15 秒、480 像素、两线程及既有大小和超时约束，静音。失败仍使用图片通道，投递前复查后端。新增 audit-animation111 验证格式、缓存隔离和短动图降级。若改为同步等待、扩展后端范围、传入错误文件或取消资源上限，须重审上述两条边。

第 111 轮补查：动态空间配图的首次配置读取改为调用已有 currentStudio，同一入口仍只读一次。撤销与回退复查仍取最新配置。移除原直接调用边，登记 resolveDynamicQzoneImages 到 currentStudio 的调用边。后者到 getStudioConfig 的既有同步文件读取仍计入 potential-main，未新增文件访问或改变频率。

## 第 115 轮 QQ 空间与工作室

手工复核 resolveDynamicQzoneImages 到 createIndex.list 的原有直接调用，现经 readReferenceImages 调用一次。保留 potential-main 追踪，两条边替换一条边。原有列表可能逐文件 statSync，图片内容继续用异步 readFileBuffer。仅定时动态配图使用，显式 CLI 模式要求桌面原生时在读取前退出。audit-qzone115 覆盖拒绝路径。若改为轮询、增加列表读取次数或扩展热路径，须重新测量并审查。

同步点 163 为参考头像存在性检查，284 为安装清单核验，710–714 为工作室配置写入与失败清理。调用表达式与函数链未变，使用本轮成品重采样并更新 7 个点位，保留历史编号。新增 Vertex 通道复用原授权复查，提交请求前复核，服务账号和图片文件走异步 I/O。合成数据不能证明生产环境无阻塞。

原测发现已完成的预热结果不能仅按图片源共享。现在先按事实核查允许的消息去重，再从受限批次生成任务。原 preCacheWakeSnapshotImages 循环到 loadSnapshotImages 改经 Array.from 映射回调，登记 callback 与 call 两条 potential-main 边。调用次数仍不超过 maxImages，未扩大等待或新增文件访问。若允许其他会话、未纳入快照的消息或超过图片数限制，必须重新审查。原测 batch5 与 audit-vision115 分别核验跨消息隔离和同批同源去重。

控制台配置迁移、机器人权限和接入检查清单三个非首屏区域复用原压缩器，未新增资源读取。619–621 的源位置和表达式未变，使用本次构建重新采集 CSS 和解压器资源读取证据。


## 第 116 轮 · 插件宿主服务

核对 11 条 potential-main 调用关系，涉及 4 个入口。原有同步调用点和调用次数预算均不变。以下每行对应 blocking94.tsv 中的具名边，全部按照主线程执行审查。

| 入口与定位 | 方向和次数 | 核对内容 |
|---|---|---|
| extension-execution / createCommandDispatch.dispatchCommand | call、repeat 各一条 → serviceReply | 沙箱和进程内两种命令分发。仅处理显式声明的宿主请求，普通命令不触发存储。 |
| 同一 serviceReply | call → plugin-services / createPluginServices.execute | 根据宿主注册的命令所有者、授权代际和会话键检查，不接受插件指定的目标会话。 |
| execute 和 storage | call → storage，call → atomic-json-writer / inOrder | 仅对当前插件当前会话的文件排队。读使用 promises.readFile；写使用 publishAtomicText 异步提交。每个文件限制 64 键、16 KiB。 |
| routes/extensions-and-stickers / handleExtensions | call → setHostAccess，后者 call → inOrder | 控制台保存授权，失效旧代际。授权文件使用独立队列，拒绝过期指纹。 |
| extension-management / createReloadQueue.doReload | call → refresh | 在装载、更换插件时核对入口摘要，不在每条普通消息上读盘。 |
| refresh | repeat → inOrder，repeat → revokeRemoved | 仅在声明能力时异步读授权，卸载时删除授权。 |
| revokeRemoved | call → inOrder | promises.rm 删除独立授权文件，保留会话数据。 |

inOrder 是多个模块复用的任务队列。本轮这四个队列调用点只传异步文件操作，未引入同步回退。若将来加入同步读写、引入其他任务、扩大文件上限、改变触发频率或允许跨会话访问，必须撤销对应核定并重新采样。

在当前独立构建执行 node --import ./tools/profile-io86.mjs --test --test-concurrency=1 tools/audit-plugin116.test.mjs tools/audit-portable80.test.mjs，设置 HAKIMI_IO_PROFILE 为独立空目录。使用 audit-io88 的 consume 核对编译摘要、实际调用位置和调用栈，另以 LITE86_ROUNDS=1 运行 node tools/bench-lite86.mjs，重新采集 139、235、239–247、284、631–632、X048–X049。仅更新这 16 个旧同步点的证据。共执行 10 项合成测试及一轮模式切换。旧配置写入前两轮最高分别为 1348 和 23492 微秒（位置 241，管理员配置保存，非每条消息执行）。本次复采位置 241 最高 2019 微秒，16 处最高 2333 微秒（位置 242）。保留此前结果，旧接口需要另行评估异步迁移。未匹配其余模块的调用不作为本次证据。计时不能推算生产磁盘延迟或长稳结果。

## 第 117 轮 · 成语查询调用关系

成语命中后，tryIdiom 原来直接调用 lookupIdiomLocal 和 resolveIdiomEntry。两条边分别迁至 idiom-plugin.ts 的 planIdiom。新增的 tryIdiom → planIdiom 只负责每次触发后一次决策，模型分支仅查本地，本地分支按配置决定是否补充在线查询，不并发执行两条分支。触发检测仍在原位置。三条边均按 potential-main 复核，不增加同步点或提高调用次数预算。若引入循环、重试、预读或改变本地词典加载方式，需要重新审查。

用 Node 24 的 profile-io86 复核安装清单和沙箱传输模块。测试包含第 88 轮的共享下载、断管、短包，插件 116、portable80 和成语宿主 117，共 19 项。重新采样 284、692、693、694、X085，最高分别为 107、342、707、668、2641 微秒，使用合成文件。未改写其他点位或据此推算生产磁盘表现。

## 第 118 轮 · 接管权限清理

手工核对 plugin-services.ts 的两条 potential-main 边。refresh 调用 revokeAbsentPolicies 一次，后者遍历两个固定功能 ID，按需调用 revokeRemoved。此前仅从活动表判断卸载，会漏掉停用后重启、已无活动实例的包。现按安装清单判断，缺席状态缓存到该 ID 再次出现。冷启动只读授权状态，确有残留指纹才在原有异步队列中原子更新，不持有数据库事务，不在收消息路径轮询。未增加同步点。若改为遍历任意插件、按消息执行或引入新文件操作，必须重新核对这两条边。

实测反例见 audit-market118.test.mjs 的停用、重启、卸载和重装用例。原行为会恢复旧权限，当前重装后授权为空。用合成安装与沙箱场景重新采集 235、239–247、692–694、X085 共 14 个位置，最高 2421 微秒。未以合成采样替代真实长测。

## 第 120 轮 · B 站轮询计时器

逐段核对 wireTransport → createBiliDispatch.scheduleBiliWatch → createBiliPollRuntime.scheduleBiliWatch → createResourceScope.register。每段各一个直接调用，启用时给同一 biliRuntime 登记一个 timers 释放函数。注册操作按对象覆盖 Map 项，停止时清除 interval 并使旧代失效，不读写文件，不新建第二条轮询链。关闭后尝试注册会调用清理并报错。三条边保持 potential-main 分类。未调整既有次数、同步点或线程预算。若改为每轮注册、增加重试或在释放函数中进行存储操作，需重新审查。audit-social120 覆盖轮询、图片缓存、投递等待阶段停用及停机清理。

## 第 123 轮 · 受控搜索、随包安装与停用

- 搜索原先的闭包移至 createRankedWebLookup。测试注入与默认调用是同一条件表达式的两个互斥分支，静态解析命中两处，运行时每次只调用一家。移除旧闭包引用。授权只影响结果顺序，异常不重复联网。若新增请求、并发或重试需重新审查。
- 组合安装在原本的远程刷新之外新增本地索引分支。读取后执行同一源代际检查，避免异步切换后写入。保留现有本地目录存在检查，用户点击才触发，每次最多四项。合成 659 点位 38 次，最长 604 微秒。不允许移入轮询。若目录迁往网络盘需改为异步快照。
- 抖音配置保存成功且禁用时调用原有停止流程，先撤销计时器，再按既有行为暂停播放。只有正在播放且有历史时才走现有同步日报落盘，不在每轮轮询增加写入。保留关停前生成日报的兼容语义，实际慢盘耗时未测。若改为后台高频自动切换或有长尾证据，应先处理报告和状态写入顺序再迁移。

均保留 potential-main 分类，不更改同步位置、线程判定或上限。独立用例见 audit-search123、audit-presets123 和 audit-social123。

### 第 125 轮搜索配置

删除 webSearch → loadSearchConfig 这一条允许的同步依赖。在线请求通过异步 readSearchConfig 读取并复用本次快照。旧同步导出仍保留 918、919 的登记与合成测试。新增 audit-providers125 覆盖配置切换、缓存清空与定时器释放。恢复同步边将重新触发门禁。

在线 DeepSeek 查询还移除了 deepseekSearch → resolveSearchApiKey 这一条同步回退边。相同的文件解析器保留指定引用和配置优先级。audit-resolver125 使用临时合成配置验证两次查询从两次同步读取降为零，坏地址与缺失配置均在联网前终止。

## Issues 126 · 夜间任务心跳

人工核对 blocking94.tsv 的三条旧边和六条新边。原 runQueuedMember 的计时器和 heartbeatTask 调用移至 withTaskHeartbeat，原 finishNightlyMember 调用移至其回调。runQueuedMember 与慢队列的睡眠归纳、死信重放共用同一处理函数。慢队列串行取任务，不并发开启多个心跳。原 SQLite 语句仍是按任务 ID、running 状态和 attempts 限定的一次更新时间写入。新增的两种任务运行超过 30 秒时会产生额外写入，不在每条消息上执行，不跨模型等待持有事务。

测试 tools/audit-issues126.test.mjs 用模拟时钟验证抛错后清理，不能推断磁盘锁等待为零。仍有 SQLite 同步写的风险。若提高频率、改为并行、增加语句或变更 SQLite 等待策略应撤销该核定并实测。安装清单仅加入 sleep-knowledge.js，第 284 点路径校验逻辑未变，按实际编译产物重新采样。

## 第 128 轮 · 进程指纹与空间命令行

手工复核两条消失与两条新增的间接边。版本请求过去经 handleUsageAndSystemRoutes → handleVersion → computeBridgeCodeFingerprint 读取安装目录。现在由 createUsageAndSystemRoutes 装配时捕获一次，避免同版本替换磁盘后旧进程报告为新版本。需在重启后重新捕获。audit-process128 在临时目录模拟替换并校验。

另一条边是 qzoneCliTurn 回调 → executeAgyCliPrintTurn。仅在选用 CLI 且发起空间任务时复用现有命令行执行器，涉及可执行文件解析与运行目录初始化。策略文件和媒体访问走异步路径。没有给普通 QQ 收发增加 CLI 探测。audit-qzone128 验证隔离与取消，不代表外部 CLI 的启动延迟已实测。若将来用于每条消息或改变二进制解析路径，需重新取证。回滚任一改动时同步恢复其调用链记录，预算、检查器和排除规则保持不变。

原版七文件 OneBot 安装不会复制单独的 v5/mcp-stdio.js。packageClient 将该构建期依赖与现有两个内部模块一起内联，文件读取的根目录从 dist/core/onebot-mcp 调整为 dist/core，匹配集合从两个明确文件变为三个。已人工核对此处构建期 readFileSync 的签名替换，运行中不新增读取。原测第 14、42 组及 audit-process128 核验单独分发。

## 第 129 轮 · PR #393

人工对照 runtime-db 的十条 SQLite 调用签名。五个 prepare 及其执行一一对应。账单排行与总额共用会话条件，旧版直接调用的裸键仍支持全局排行。领取排除已耗尽行，完成和失败按尝试次数匹配。过期回收在同一条 UPDATE 中通过 RETURNING 回传状态和耗尽任务的载荷，锁释放后才通知。无新增 SQL 往返。大量历史堆积时返回集合会占用额外内存，不能据此认定无阻塞。

视觉结果从处理期间的回调改在任务完成令牌生效后应用。原回调到同步 recordEvent 的兼容边转移至 commitVisionResult，补录慢队列循环与它之间的直接调用。该入口只处理已确认的图像摘要，生产优先等待 recordEventAsync，按 vision 消息键去重。只有缺少异步方法的旧接口走原同步写。audit-tasks393 校验迟到、无权提交和异步写，repair-state 覆盖空下载、重试与借用旧尝试。新增调用入口或普通消息进入该循环时需重新审查。回退需连同 SQL、回调和对应签名整体回退；未修改检查器、阈值或忽略名单。

## 第 129 轮 #394 的异步设置队列

逐条复核 14 个调用键。主线程入口 wireInbound 或 createIncomingCommandAndChatHandler → assembleIncomingCommandAndChatHandler → createReverseImageSearch 在启动预读。dispatchIncoming → start 在显式命令后进入 run 或限流 reply，run 有 6 个 reply 分支。构造、run 和 reply 分别调用 reloadReverseImageSettings。控制台 createReverseImageRoutes 的 GET 调用 reloadReverseImageSettings，POST 调用 saveSettings。两者各经过一次 inOrder。没有新的同步位置。

inOrder 按路径串联 Promise，图分析会合并其他调用方传入的任务，包括旧同步写入。这里两个回调只用 fs.promises 和 publishAtomicText，未注入旧 writer。audit-image129 实测并发编辑、损坏保护及 7 项同步文件调用均为零。repair-image 通过桥接触发并覆盖引用失效、换号、撤权和回帖。若回调引入同步操作、扩大到普通消息读盘、或改为跨路径共享任务，必须重新审查这些键。代理路径不核准同步探测，改用启动阶段准备的环境配置，单次 POST 拒绝重定向和失败重投。测试只对本地拒绝连接的模拟代理发起 CONNECT。

追加的 Lens 模式在最终版本使用 run → search → 调度器 run。调度器直接调用 authorized 两次，或通过 specialist 调用 authorized，后者注入 refreshAccess 并调用 reloadReverseImageSettings。七个调用键均回到已审查的异步加载器，专用服务也只通过 uploadHttpsOnce 上传，备用上传前必须重新核对授权。桌面启动从逐项同步检查两份依赖清单改为对 RUNTIME_DEP_FILES 并行异步 access，移除两处 existsSync。Lens 浏览器候选只用异步 stat，保留抖音旧接口及其原有检查。
