# V5 核心能力与持续维护

## 改动前从哪里开始

下表以 src 为根。先沿实际调用链核对错误、取消、资源和安装边界。表内是常用入口，不能据此跳过源代码核对。

|能力|决策和提交位置|回归重点|
|---|---|---|
|会话身份|core/platform-key.ts 的 parsePlatformKey、parseStoredSessionScope。core/routes/console-ops-hub.ts 中 displaySessionKind 只用于展示|大小写、旧键、非法键、两平台同号。展示兜底绝不能用于授权|
|唤醒历史|core/bridge/wake-prompt-and-scheduler.ts 的 buildCarryoverDigestV2 及 core/v5/qq-wake.ts 的 selectSnapshot|未读不重复，切代、切模型、撤回、过期和重试|
|投递确认|core/v5/qq-wake.ts 的 bindDeliveredCursor 仅绑定上一轮已交付的游标。core/v5/qq-prompt.ts 的 confirmDelivery 推进交付进度，qq-turn.ts 处理切换|同会话同代才能绑定，选择快照不推进序号，失败和取消不得造成重复投递|
|记忆写入|core/v5/memory-event-writes.ts 归一化，memory-event-recovery.ts 管理暂存、回执、重放与身份检查|暂存不等于入库。测试忙锁、账户变化、删除屏障、磁盘满、提交后重启。见 audit-memory101、audit-recovery100|
|人格操作|core/v5/role-management.ts 处理校验、备份和引用变更。core/bridge/bootstrap-fs-and-lock.ts 持久化及恢复，core/bridge.ts 在获取锁后等待恢复|当前人格、仅覆盖、未使用、两平台同号、文件冲突、重启与重试。见 audit-roles83、84、audit-io88、audit-maintenance107|
|微信联系人|core/whale/parity-helpers.ts 的 syncWhaleContactsBatch 和 mergeWhaleSyncedContactsIntoHost|验证平台隔离、合并和重放。新增群跟进策略避免耦合到联系人写入|
|启动与关闭|core/bridge.ts 和 core/bridge/v5-bridge-bootstrap.ts 负责组装。权限与路由在各自业务模块|检查初始化到一半失败、重复退出、资源只释放一次。底层禁止反向导入桥接实例|
|扩展及公共能力|core/v5/extension-management.ts、core/runtime-paths.ts、core/sensitive.ts、core/runtime-error-telemetry.ts|独立安装的 mod 和钩子不能依赖宿主私有文件。相同逻辑用合成向量核对，保留不同默认值和失败契约|
|导航|public/views/router.ts 中 navSpringCoefficients 选择前后沿参数，stepSpring 推进帧，页面生命周期管理取消|快速反向、长帧、拖拽、静止、减弱动态效果。运行 verify-nav-glass.py 和 verify-sidebar-glass90.py|

## 人格变更恢复协议

1. 删除先保存快照并复核原内容。没有关联时直接执行文件操作。存在当前人格或会话引用时，先在 current-role.json 原子写入目标状态和 pendingRoleChange，记录旧名、目标名或 null、是否当前人格、受影响的覆盖键，不保存人格正文。禁止降级为原地截断。
2. 在同一个同步临界区内移动或删除文件。失败则恢复原状态并向调用方返回错误。若回滚也失败，保留恢复记录并报告双重错误，当前进程继续展示与文件相符的引用并拒绝状态写入，重启后恢复。成功后清理标记，清理失败记录诊断并冻结状态写入直到恢复，不能自动重试删除。
3. 桥接拿到锁后、接入渠道前核对未完成记录。改名时只允许旧文件和新文件恰有一个存在。删除时检查原文件。旧文件存在则恢复原引用，否则确认已提交状态。提交前复查状态原文，拒绝覆盖冲突。恢复不移动或删除任何人格文件。
4. 遇到冲突，保留状态文件、两份人格文件和快照的副本，再核对实际版本。不要直接移除标记或用空配置覆盖。协议假设同一个宿主持锁且期间无外部程序复用已删除文件名，不能抵御任意外部并发编辑或磁盘损坏。不要把状态、密钥或正文附在工单里。

## 每次提交

- 使用 Node 24，在独立工作树依次执行 npm run baseline、npm run build:standalone 和 npm run build。两种输出都需要。不得在共享目录和发布验收同时构建。
- npm run check:boundaries、node tools/check-evolution92.mjs、node tools/check-maintenance80.mjs、node tools/check-runtime81.mjs、node tools/check-deltas77.mjs 和 npm run check:quality 共同约束依赖、复杂度、公开接口与行为命中。其余命令见 .github/workflows/source-ci.yml。
- node tools/run-source-audits.mjs --list 输出实际清单。去掉 --list 串行运行，失败、跳过、取消、待办均报错。源码 CI 的 run-remaining-audits 保留时钟探针等专用分组，再用同一清单补齐未分组入口。tools/release-gates.mjs 运行完整清单。平台专测 platform103.test.mjs 由 platform-evidence103.yml 管理。默认分支 CI 保留第 92 轮独立快速诊断。
- tools/check-coverage78.mjs 在旧 10 个行为目标之外检查人格准备、启动恢复、控制台分类、唤醒游标绑定。要求运行而非只加载。check-focus79.mjs 未传范围文件仅检查静态关注集。需要全范围证据时用 tools/audit-peak77.mjs 合并独立构建的 measure.log 与各批 V8 覆盖目录，再把输出 JSON 传给 check-focus79.mjs。未命中保持未知。
- 同步调用改动同时运行 node tools/check-blocking94.mjs 和 node tools/audit-io86.mjs --check。采样只用合成数据，核对调用签名、线程、模块哈希与来源。不能整表覆盖旧证据。本次复核 74、78 至 109、424、721 至 724 共 38 个位置，只有 424 的匿名上层行号移动，调用签名和同步归属均未变化。profile-io86 采样含新故障测试、io88、恢复、迁移和 bench-lite86。测试注入的 role-preset-files.js 中 atomicWriteText 直接指向测试替身，未记为新增生产调用。
- 发布验证执行 npm run check:release:windows，核对固定标签 196 个入口及 sing-cover。浏览器、压力和原测在独立目录执行。性能敏感的套件避免在同机叠加压测。

## 每周与每月

node tools/maintenance-report.mjs 在构建后汇总近 30 天非合并提交中触及至少 3 次且分支峰值至少 30 的发布模块。CI 写入运行摘要。无历史时展示复杂度候选并标明未知，浅克隆标注 shallow。每周选一至两个有实际变更成本的模块，用失败用例和前后数据验证改动。900 行只提醒，不鼓励缩行或转发包装。

每月核对例外表、审计清单和发布报告。记录唤醒至首次投递 P95、事件循环延迟 P99、队列最老记录年龄和重复确认次数，按平台和负载分组。只使用聚合指标。对未采集项写明未知，不能用本地合成测量替代线上数据。若删除重复规则，先证明新规则会拒绝旧的违规样本。

|例外|边界和责任角色|验证与退役条件|
|---|---|---|
|控制台媒体路由引用 bridge/media-pipeline|仅 core/routes/social-v2-media.ts，渠道维护者|边界检查禁止扩散。需要第二消费者时先独立验证三个纯媒体判断，再下沉|
|心情扩展、工作区钩子的独立实现|仅各自安装包，扩展维护者|检查独立安装与宿主行为。公开 SDK 可独立提供等价能力后再统一|
|角色和桌宠文件同步提交|已登记的改名、删除、移动与回滚，存储维护者|每次修改复测故障和慢盘。具备有序事务和等价回滚后再替换|

本次单独收紧四个模块预算。路由中等复杂函数最多 8、高复杂函数最多 5、超额分最多 140。唤醒超额分最多 75，控制台操作最多 65 且同步调用最多 1，人格管理同步及异步函数内同步调用均最多 4。保留既有逐函数与逐模块上限。不能以当次扫描结果自动更新预算。

### 人格改名与删除的故障处理

只有当前启用或被会话引用的人格需要在状态文件中持久化待完成记录。操作期间不要手工改动原名和目标文件。文件提交失败且状态回滚也失败时，进程继续按仍在磁盘的原人格提供读取。文件提交成功但恢复标识清理失败时，读取已提交的新状态。两种情况都必须保留恢复标识，并拒绝后续状态写入，防止重试冲掉恢复依据。

维护窗口重启桥接后，由启动流程持锁核对原名、目标文件、激活状态和会话覆盖。不得手工删除标识。存在歧义时保留原文件及记录，检查备份并处理冲突后再启动。涉及此路径的更改请构建独立版后串行运行以下回归，另跑完整发布验证。

```powershell
node --test --test-concurrency=1 tools/audit-maintenance107.test.mjs tools/audit-role-retry128.test.mjs
```

### QQ 唤醒游标的三个边界

普通旧消息因尾窗策略略过，只允许影响连续可读水位，不进入 modelSeenSeqs。被唤醒但仍未展示的发言优先补入后续快照，未确认前阻止水位跨越。选择快照、切换会话或收到上一令牌的迟到结果都不能代替真实投递。调整预算或去重逻辑时，需同时复核多群交错、迟到确认、消息变为触发项和截断后恢复。

```powershell
node --test --test-concurrency=1 tools/audit-water128.test.mjs tools/audit-wake88.test.mjs tools/audit-maintenance107.test.mjs
```
