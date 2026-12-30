# 第 94 轮扩展同步操作专项

在隔离构建和临时合成数据上单进程串行执行。调用方显式指定构建根，避免取开发目录中过期的运行包。脚本不抓取网络资源，不登录真实平台。使用本地临时 Git、临时 SQLite 和固定合成字节，退出清理目录及子进程。

```sh
node tools/bench-expanded94.mjs .runtime-ts
```

可加第三个参数 `sql`、`git` 或 `zip` 单独复现一个领域。每个场景断言业务分支和结果。退出码代表脚本执行及断言，性能另看每行的 exceeds 以及末行 slow。心跳每 5 ms 采样，计入开始至首次和结束边界，不人为添加空闲采样来稀释峰值。P95、P99、最大间隔分别以 20、50、100 ms 为界。少于百个样本不能解释为持续分布。CPU 为当前进程的用户和系统时间之和，RSS 增量为边界及采样点上的进程常驻内存相对起始差值，未覆盖子进程内部瞬时峰值。普通线程号 0 指调用端。锁竞争记录单独的 Worker 线程号。此表覆盖代表性业务，不是全量静态位置的命中声明。

## 审查范围

沿用 [第 93 轮位置清单](indirect93-sites.csv) 逐项定位和 [第 94 轮门禁审查](gate94.md) 的变更键。核心扩展点共 410 处，本轮首版新增 SQLite 7 处、撤销同步子进程 2 处。另撤销 2 处同步文件操作，不并入扩展数。后续写锁修复单独增加 6 处 SQLite 临界区操作，扩展口径变为 421。

| 领域 | 静态分布与对应路径 | 证据及未覆盖项 |
|---|---|---|
| SQLite | 361 个既有点包括 prepare 87、exec 79、run 71、get 70、all 33、建连和关闭各 10、iterate 1。新增 7 个点仅适用离线升级候选检查 | 合成消息经过 recordWakeMessage → recordEvent，测群记忆查询、会话批量提交及装载、WAL 和归档子进程。只计选定入口，未模拟所有入群请求、私密主题、转账、持续归档或真实用户数据库分布 |
| 同步子进程 | 18 个 execFileSync 中 2 个控制台注册表查询已移除，另有 3 个 spawnSync。剩余主要涉及 Git 兼容读取、平台探测、启动与权限、媒体和桌面工具 | 使用真实本地仓库对照接口等价性。异常测试只替换目标可执行文件与参数，使用真实子进程及原超时、缓冲区和回收逻辑。未接触系统代理设置、真实授权、外部媒体和第三方软件 |
| 压缩 | inflate 6、gzip 4、deflateRaw 4、deflate 3、gunzip 2、inflateRaw 2、Brotli 各 1 | 控制台模板与合成大内容、HTTP 响应、小文件、插件 ZIP、更新 tar.gz 解包与取消。未将模板压缩等同于所有响应，未覆盖壁纸、全部媒体编码、二维码及词库 |
| Atomics.wait | 启动或运行目录替换 3 处，原子写兼容退避 2 处 | 结合 [第 93 轮实测](bench93.csv)、本轮 audit-write94 和原子写对照。仍需区别启动阶段、旧嵌入方同步入口和在线异步写，禁止把未触发的重试标作无阻塞 |
| 动态调用 | 全图待核数见 [门禁说明](gate94.md)，不能与旧版重点入口 895 个作用域直接相减 | 先检查能触发写入、登记、超时或主线程等待的回调。队列注入存在保守连边，需结合真实绑定。Worker 合成动态分派有线程身份与读取结果断言。其余未知仍保留 |

## 夹具

- 同一账号与角色下的 100 和 50,000 条公开群记忆，采用已初始化的业务表和来源约束，写入造数不计入业务时间。断言跨角色查询为空。首查是重新建立连接后的首次业务查询，不是操作系统冷缓存。100 次命中、10 次不命中均调用实际查询，复用预编译语句。记录提取自真实 prepare 的查询计划。独立连接持有写锁，检查 WAL 下读取、真实收件链写入及最终行数。热备接口和独立归档子进程分别取样，另核对备份完整性和提交行数。
- 2,000 条会话整体批写并重载，按键读取 500 次。仅取真实 SQLite 持久化与查询开销，不模拟模型和 QQ 网络。
- 临时仓库单个提交。Git 不存在、退出 13、输出 2 MiB 和定时 60 秒四种情况逐一验证。缺失命令须返回 ENOENT，超大标准输出须触发缓冲区上限，挂起须由产品超时终止。退出前检查子进程状态。
- 使用候选构建的控制台模板。另取 100,000 条合成 JSON 记录进行压缩压力对照，逐字节校验解压结果。静态资源 96 个文件、每个 8 KiB，最多并行 8 个。插件和 tar 包各 240 个条目，校验内容、解包总数和取消结果。

## 首版冻结实测 · 2026-12-30 05:44 +08:00

Windows、Node 24.23.0。首版 37 组完成，6 组超预算。此批保留同步写入旧链，在后续加入异步对照之前执行。所有数值仅对应所列 JS 指纹。

1. 主线程被写锁实质阻塞。Worker 1 持有 BEGIN IMMEDIATE 共 237.174 ms。WAL 读仅 0.391 ms，收件入口写入 252.485 ms、只有结束时的一个间隔，正常写为 3.716 ms。问题发生在真实记忆写入口，不能据此推断日常竞争频率。50,000 条夹具约 29.738 MiB。同步热备也出现 73.672 ms 长尾。独立进程归档累计 685.349 ms，调用线程最大间隔 25.144 ms。两者恢复检查范围不同，不能直接比较总吞吐。
2. 群事实查询计划命中 idx_group_origins_time 和主键。群片段先按 group_episodes_scope 收窄，再遍历受限片段和 JSON，排序涉及临时 B 树。两组均未插入真实聊天片段，不能据此断言复杂历史也同速。无匹配关键词时 instr 仍要逐个判断候选，50,000 条连续十次共 103.361 ms。记录的是候选总量和计划，不冒充 SQLite 实际扫描行数。
3. Git 元信息同步与异步返回相同，最大间隔由 186.496 降至 15.94 ms。挂起超时分支实测 325 个间隔，子进程已结束。异常退出和大输出的短样本 P95 分别 23.14 与 28.432 ms，保留超标，尚不能单凭心跳定位到具体阻塞语句。超时和主动取消是不同场景，Git 接口本身不提供外部取消参数。
4. 实际控制台模板 718,934 字节，冷启动 17.316 ms、复用 1.051 ms。4,682,219 字节合成压力样本冷压缩出现 50.893 ms 长尾，需要防止入口内容持续膨胀。旧脚本的 small-assets/warm 表示 96 个文件的同序二次访问，超过 64 个槽位，不能当作纯缓存命中。后续脚本将这个场景重命名为 turnover，另加 resident 并断言相同 Buffer 身份。

时间为 ms。RSS 列为 MiB。原始超预算样本、分支证据和模块指纹附表后。

| 场景 | 完成 | 间隔数 | P95 | P99 | 最大 | CPU | RSS | 判定 |
|---|---:|---:|---:|---:|---:|---:|---:|---|
| git-sync/control | 186.496 | 1 | 186.496 | 186.496 | 186.496 | 31 | 0.109 | 超标 |
| git-async | 122.208 | 11 | 15.94 | 15.94 | 15.94 | 0 | 0.09 | 本次未超 |
| git-missing | 1.043 | 1 | 1.043 | 1.043 | 1.043 | 0 | 0.289 | 本次未超 |
| git-exit | 74.601 | 6 | 23.14 | 23.14 | 23.14 | 16 | 0.035 | 超标 |
| git-large | 85.192 | 6 | 28.432 | 28.432 | 28.432 | 31 | 2.004 | 超标 |
| git-hang | 5030.991 | 325 | 15.968 | 16.133 | 22.824 | 63 | 0.25 | 本次未超 |
| open/100 | 3.877 | 1 | 3.877 | 3.877 | 3.877 | 0 | 0.031 | 本次未超 |
| recall-cold/100 | 2.392 | 1 | 2.392 | 2.392 | 2.392 | 0 | 0.324 | 本次未超 |
| recall-hit/100 | 9.978 | 3 | 4.984 | 4.984 | 4.984 | 16 | 0.355 | 本次未超 |
| recall-miss/100 | 0.97 | 1 | 0.97 | 0.97 | 0.97 | 0 | 0 | 本次未超 |
| record/100 | 3.891 | 1 | 3.891 | 3.891 | 3.891 | 0 | 0.125 | 本次未超 |
| wal-checkpoint/100 | 4.088 | 1 | 4.088 | 4.088 | 4.088 | 0 | 0 | 本次未超 |
| open/50000 | 3.563 | 1 | 3.563 | 3.563 | 3.563 | 0 | 0.324 | 本次未超 |
| recall-cold/50000 | 0.421 | 1 | 0.421 | 0.421 | 0.421 | 0 | 0.027 | 本次未超 |
| recall-hit/50000 | 8.197 | 2 | 4.553 | 4.553 | 4.553 | 16 | 0.098 | 本次未超 |
| recall-miss/50000 | 103.361 | 11 | 13.31 | 13.31 | 13.31 | 94 | 13.363 | 本次未超 |
| record/50000 | 3.716 | 1 | 3.716 | 3.716 | 3.716 | 0 | 0 | 本次未超 |
| read-under-lock | 0.391 | 1 | 0.391 | 0.391 | 0.391 | 0 | 0.004 | 本次未超 |
| write-under-lock | 252.485 | 1 | 252.485 | 252.485 | 252.485 | 0 | 0 | 超标 |
| hot-backup/control | 73.672 | 1 | 73.672 | 73.672 | 73.672 | 63 | 16.168 | 超标 |
| archive-job/child | 685.349 | 46 | 15.914 | 25.144 | 25.144 | 15 | 0.207 | 本次未超 |
| wal-checkpoint/50000 | 3.3 | 1 | 3.3 | 3.3 | 3.3 | 0 | 0 | 本次未超 |
| sessions/batch | 14.916 | 1 | 14.916 | 14.916 | 14.916 | 15 | 6.793 | 本次未超 |
| sessions/reload | 10.708 | 1 | 10.708 | 10.708 | 10.708 | 0 | 0.078 | 本次未超 |
| sessions/indexed | 5.868 | 2 | 4.388 | 4.388 | 4.388 | 31 | 0.582 | 本次未超 |
| console-template/cold | 17.316 | 1 | 17.316 | 17.316 | 17.316 | 15 | 4.129 | 本次未超 |
| console-template/warm | 1.051 | 1 | 1.051 | 1.051 | 1.051 | 0 | 0 | 本次未超 |
| console-index/cold | 50.893 | 1 | 50.893 | 50.893 | 50.893 | 47 | 6.824 | 超标 |
| console-index/warm | 32.868 | 6 | 6.837 | 6.837 | 6.837 | 31 | 0 | 本次未超 |
| json-sync/control | 9.764 | 1 | 9.764 | 9.764 | 9.764 | 0 | 1.922 | 本次未超 |
| json-async | 12.95 | 3 | 4.867 | 4.867 | 4.867 | 16 | 1.668 | 本次未超 |
| small-assets/cold | 14.108 | 3 | 4.956 | 4.956 | 4.956 | 62 | 3.496 | 本次未超 |
| small-assets/warm | 13.806 | 3 | 5.042 | 5.042 | 5.042 | 32 | 4.383 | 本次未超 |
| plugin/create | 6.568 | 1 | 6.568 | 6.568 | 6.568 | 16 | 5.344 | 本次未超 |
| plugin/unpack | 3.35 | 1 | 3.35 | 3.35 | 3.35 | 0 | 2.852 | 本次未超 |
| pack/create | 11.992 | 1 | 11.992 | 11.992 | 11.992 | 15 | 3.219 | 本次未超 |
| update/worker | 169.012 | 12 | 18.515 | 18.515 | 18.515 | 172 | 17.07 | 本次未超 |

<details>
<summary>模块哈希、计划、退出状态与间隔证据</summary>

```jsonl
{"node":"v24.23.0","platform":"win32","time":"2026-12-29T21:44:05.068Z"}
{"module":"v5/update-base","sha256":"be05d026b1427303daa2ddc50aa8f1e2c266a43b4c5c4d8251800d4c58fe5bb6"}
{"name":"git-sync/control","threadId":0,"elapsed":186.496,"samples":1,"p95":186.496,"p99":186.496,"max":186.496,"exceeds":true,"over20":[186.496],"cpuMs":31,"rssDeltaMiB":0.109,"verified":true}
{"name":"git-async","threadId":0,"elapsed":122.208,"samples":11,"p95":15.94,"p99":15.94,"max":15.94,"exceeds":false,"over20":[],"cpuMs":0,"rssDeltaMiB":0.09,"verified":true}
{"name":"git-missing","threadId":0,"elapsed":1.043,"samples":1,"p95":1.043,"p99":1.043,"max":1.043,"exceeds":false,"over20":[],"cpuMs":0,"rssDeltaMiB":0.289,"code":"ENOENT","signal":null,"killed":false,"stopped":true,"timeout":5000}
{"name":"git-exit","threadId":0,"elapsed":74.601,"samples":6,"p95":23.14,"p99":23.14,"max":23.14,"exceeds":true,"over20":[23.14],"cpuMs":16,"rssDeltaMiB":0.035,"code":13,"signal":null,"killed":false,"stopped":true,"timeout":5000}
{"name":"git-large","threadId":0,"elapsed":85.192,"samples":6,"p95":28.432,"p99":28.432,"max":28.432,"exceeds":true,"over20":[28.432],"cpuMs":31,"rssDeltaMiB":2.004,"code":"ERR_CHILD_PROCESS_STDIO_MAXBUFFER","signal":null,"killed":true,"stopped":true,"timeout":5000}
{"name":"git-hang","threadId":0,"elapsed":5030.991,"samples":325,"p95":15.968,"p99":16.133,"max":22.824,"exceeds":false,"over20":[22.824],"cpuMs":63,"rssDeltaMiB":0.25,"code":null,"signal":"SIGTERM","killed":true,"stopped":true,"timeout":5000}
{"module":"memory-sqlite","sha256":"58c1a65a76381da73baa482edbbb9436a2f24310e32d9615429d50f52ba41145"}
{"module":"v5/group-memory","sha256":"ac3a915917b1ef1a05f5c48e85a663700c7d01ba97f470bc32d4d57461645fc6"}
{"module":"v5/backup-archive","sha256":"645970f925dd440388d51464d7beef20ff76b4224a1012eaca71e00980f256b0"}
{"module":"bridge/v5-wake-inbox","sha256":"0d2eb9b89a10d8792d489a42b8cdd90f229c60f379cc7cd6c77e0b45168cdf42"}
{"name":"open/100","threadId":0,"elapsed":3.877,"samples":1,"p95":3.877,"p99":3.877,"max":3.877,"exceeds":false,"over20":[],"cpuMs":0,"rssDeltaMiB":0.031,"dbMiB":0.426}
{"name":"recall-cold/100","threadId":0,"elapsed":2.392,"samples":1,"p95":2.392,"p99":2.392,"max":2.392,"exceeds":false,"over20":[],"cpuMs":0,"rssDeltaMiB":0.324,"found":10}
{"rows":100,"plans":[["SEARCH o USING COVERING INDEX idx_group_origins_time (origin=? AND kind=? AND recorded_at>?)","SEARCH f USING INTEGER PRIMARY KEY (rowid=?)"],["CO-ROUTINE e","SEARCH group_episodes USING INDEX group_episodes_scope (scope=?)","SEARCH o USING COVERING INDEX idx_group_origins_time (origin=? AND kind=? AND recorded_at>?)","SEARCH r USING INTEGER PRIMARY KEY (rowid=?)","SCAN e","SCAN x VIRTUAL TABLE INDEX 1:","USE TEMP B-TREE FOR ORDER BY"]]}
{"name":"recall-hit/100","threadId":0,"elapsed":9.978,"samples":3,"p95":4.984,"p99":4.984,"max":4.984,"exceeds":false,"over20":[],"cpuMs":16,"rssDeltaMiB":0.355,"iterations":100,"retrievalStatements":200}
{"name":"recall-miss/100","threadId":0,"elapsed":0.97,"samples":1,"p95":0.97,"p99":0.97,"max":0.97,"exceeds":false,"over20":[],"cpuMs":0,"rssDeltaMiB":0,"iterations":10,"retrievalStatements":20}
{"name":"record/100","threadId":0,"elapsed":3.891,"samples":1,"p95":3.891,"p99":3.891,"max":3.891,"exceeds":false,"over20":[],"cpuMs":0,"rssDeltaMiB":0.125,"written":1}
{"name":"wal-checkpoint/100","threadId":0,"elapsed":4.088,"samples":1,"p95":4.088,"p99":4.088,"max":4.088,"exceeds":false,"over20":[],"cpuMs":0,"rssDeltaMiB":0,"busy":0,"log":412,"checkpointed":412}
{"name":"open/50000","threadId":0,"elapsed":3.563,"samples":1,"p95":3.563,"p99":3.563,"max":3.563,"exceeds":false,"over20":[],"cpuMs":0,"rssDeltaMiB":0.324,"dbMiB":29.738}
{"name":"recall-cold/50000","threadId":0,"elapsed":0.421,"samples":1,"p95":0.421,"p99":0.421,"max":0.421,"exceeds":false,"over20":[],"cpuMs":0,"rssDeltaMiB":0.027,"found":10}
{"rows":50000,"plans":[["SEARCH o USING COVERING INDEX idx_group_origins_time (origin=? AND kind=? AND recorded_at>?)","SEARCH f USING INTEGER PRIMARY KEY (rowid=?)"],["CO-ROUTINE e","SEARCH group_episodes USING INDEX group_episodes_scope (scope=?)","SEARCH o USING COVERING INDEX idx_group_origins_time (origin=? AND kind=? AND recorded_at>?)","SEARCH r USING INTEGER PRIMARY KEY (rowid=?)","SCAN e","SCAN x VIRTUAL TABLE INDEX 1:","USE TEMP B-TREE FOR ORDER BY"]]}
{"name":"recall-hit/50000","threadId":0,"elapsed":8.197,"samples":2,"p95":4.553,"p99":4.553,"max":4.553,"exceeds":false,"over20":[],"cpuMs":16,"rssDeltaMiB":0.098,"iterations":100,"retrievalStatements":200}
{"name":"recall-miss/50000","threadId":0,"elapsed":103.361,"samples":11,"p95":13.31,"p99":13.31,"max":13.31,"exceeds":false,"over20":[],"cpuMs":94,"rssDeltaMiB":13.363,"iterations":10,"retrievalStatements":20}
{"name":"record/50000","threadId":0,"elapsed":3.716,"samples":1,"p95":3.716,"p99":3.716,"max":3.716,"exceeds":false,"over20":[],"cpuMs":0,"rssDeltaMiB":0,"written":1}
{"name":"read-under-lock","threadId":0,"elapsed":0.391,"samples":1,"p95":0.391,"p99":0.391,"max":0.391,"exceeds":false,"over20":[],"cpuMs":0,"rssDeltaMiB":0.004,"locker":1}
{"name":"write-under-lock","threadId":0,"elapsed":252.485,"samples":1,"p95":252.485,"p99":252.485,"max":252.485,"exceeds":true,"over20":[252.485],"cpuMs":0,"rssDeltaMiB":0,"locker":1,"written":1}
{"lockHeldMs":237.174}
{"name":"hot-backup/control","threadId":0,"elapsed":73.672,"samples":1,"p95":73.672,"p99":73.672,"max":73.672,"exceeds":true,"over20":[73.672],"cpuMs":63,"rssDeltaMiB":16.168,"created":true}
{"name":"archive-job/child","threadId":0,"elapsed":685.349,"samples":46,"p95":15.914,"p99":25.144,"max":25.144,"exceeds":false,"over20":[25.144],"cpuMs":15,"rssDeltaMiB":0.207,"created":true}
{"name":"wal-checkpoint/50000","threadId":0,"elapsed":3.3,"samples":1,"p95":3.3,"p99":3.3,"max":3.3,"exceeds":false,"over20":[],"cpuMs":0,"rssDeltaMiB":0,"busy":0,"log":47,"checkpointed":47}
{"module":"runtime-db","sha256":"38ba072906f08c4a8558c0b8ae7ab13e0cb8dac686897887aab0dec08d14d51e"}
{"name":"sessions/batch","threadId":0,"elapsed":14.916,"samples":1,"p95":14.916,"p99":14.916,"max":14.916,"exceeds":false,"over20":[],"cpuMs":15,"rssDeltaMiB":6.793,"rows":2000}
{"name":"sessions/reload","threadId":0,"elapsed":10.708,"samples":1,"p95":10.708,"p99":10.708,"max":10.708,"exceeds":false,"over20":[],"cpuMs":0,"rssDeltaMiB":0.078,"rows":2000}
{"name":"sessions/indexed","threadId":0,"elapsed":5.868,"samples":2,"p95":4.388,"p99":4.388,"max":4.388,"exceeds":false,"over20":[],"cpuMs":31,"rssDeltaMiB":0.582,"queries":500,"plan":["SEARCH kv_session_states USING INDEX sqlite_autoindex_kv_session_states_1 (session_key=?)"]}
{"module":"bridge/v5-console-response","sha256":"c2a68915f6a9bd50e82637a10e208ab6ca4f4156545aaa27075a10f9a3d0451d"}
{"module":"console-template-assembler","sha256":"3122e30b7c1ff07e12e9e158bccf10420ed98abd55cffb33ccb6ae6e9d67f462"}
{"name":"console-template/cold","threadId":0,"elapsed":17.316,"samples":1,"p95":17.316,"p99":17.316,"max":17.316,"exceeds":false,"over20":[],"cpuMs":15,"rssDeltaMiB":4.129,"bytes":718934,"gzip":158486,"brotli":147953,"source":"runtime"}
{"name":"console-template/warm","threadId":0,"elapsed":1.051,"samples":1,"p95":1.051,"p99":1.051,"max":1.051,"exceeds":false,"over20":[],"cpuMs":0,"rssDeltaMiB":0,"bytes":718934,"gzip":158486,"brotli":147953,"source":"runtime"}
{"name":"console-index/cold","threadId":0,"elapsed":50.893,"samples":1,"p95":50.893,"p99":50.893,"max":50.893,"exceeds":true,"over20":[50.893],"cpuMs":47,"rssDeltaMiB":6.824,"bytes":4682219,"gzip":822029,"brotli":634067}
{"name":"console-index/warm","threadId":0,"elapsed":32.868,"samples":6,"p95":6.837,"p99":6.837,"max":6.837,"exceeds":false,"over20":[],"cpuMs":31,"rssDeltaMiB":0,"iterations":15}
{"name":"json-sync/control","threadId":0,"elapsed":9.764,"samples":1,"p95":9.764,"p99":9.764,"max":9.764,"exceeds":false,"over20":[],"cpuMs":0,"rssDeltaMiB":1.922,"bytes":864776}
{"name":"json-async","threadId":0,"elapsed":12.95,"samples":3,"p95":4.867,"p99":4.867,"max":4.867,"exceeds":false,"over20":[],"cpuMs":16,"rssDeltaMiB":1.668,"bytes":864776}
{"name":"small-assets/cold","threadId":0,"elapsed":14.108,"samples":3,"p95":4.956,"p99":4.956,"max":4.956,"exceeds":false,"over20":[],"cpuMs":62,"rssDeltaMiB":3.496,"files":96,"parallel":8}
{"name":"small-assets/warm","threadId":0,"elapsed":13.806,"samples":3,"p95":5.042,"p99":5.042,"max":5.042,"exceeds":false,"over20":[],"cpuMs":32,"rssDeltaMiB":4.383,"files":96,"parallel":8}
{"module":"extension-zip","sha256":"bbb3e18f379f899dd58ff7b9e2eda60caa3f83c5cbda4b849401c0e32e237a0e"}
{"module":"v5/pack-archive","sha256":"5ed339ac82532fea86aea04ad341b692c9727285cd01b56433792ae4a8bc5cfc"}
{"module":"v5/update-tar","sha256":"7755858bb671a1323711fd3c75d5e26dcecf8c6f5e76c3aaf9f005f1fca7498c"}
{"name":"plugin/create","threadId":0,"elapsed":6.568,"samples":1,"p95":6.568,"p99":6.568,"max":6.568,"exceeds":false,"over20":[],"cpuMs":16,"rssDeltaMiB":5.344,"files":240,"bytes":38202}
{"name":"plugin/unpack","threadId":0,"elapsed":3.35,"samples":1,"p95":3.35,"p99":3.35,"max":3.35,"exceeds":false,"over20":[],"cpuMs":0,"rssDeltaMiB":2.852,"files":240}
{"name":"pack/create","threadId":0,"elapsed":11.992,"samples":1,"p95":11.992,"p99":11.992,"max":11.992,"exceeds":false,"over20":[],"cpuMs":15,"rssDeltaMiB":3.219,"files":240,"bytes":12203}
{"name":"update/worker","threadId":0,"elapsed":169.012,"samples":12,"p95":18.515,"p99":18.515,"max":18.515,"exceeds":false,"over20":[],"cpuMs":172,"rssDeltaMiB":17.07,"files":240}
{"cancelledWorkerExit":true}
{"finished":true,"slow":["git-sync/control","git-exit","git-large","write-under-lock","hot-backup/control","console-index/cold"]}
```

</details>

## 写锁修复后同负载对照 · 2026-12-30 05:45 +08:00

Windows、Node 24.23.0。新增 waitForMemory 路径和小文件缓存驻留对照，故重测一次全套，40 组完成，7 组超预算。此次构建的 v5/memory-event-writes.js SHA-256 为 `cb7d8713dadf561ab2a212f7698da5d905f913bd32f5622700eda4d0f9bebf35`。

- 同一个 50,000 条数据库，两次独立工作线程的锁计划时长均为 230 ms。旧接口在锁占用 234.279 ms 时阻塞 295.652 ms。新入口在锁占用 232.324 ms 时完成耗时 232.254 ms，16 个间隔的 P95/P99/最大均为 16.073 ms。主线程最大间隔下降约 94.6%。两次写各增加一行，最终备份中读取三行，完整性检查通过。临时设置 busy_timeout、事务、回滚及恢复均在同一同步片段内，只有等待重试使用异步计时器。未对所有仍调用 recordEvent 的消费者证明同样效果。
- 真实模板冷、热路径为 19.342 与 1.22 ms。小文件 96 次请求的 8 文件驻留组确认重复获得相同 Buffer。较大的合成冷模板仍出现 48.95 ms。插件打包与解包、更新解包的文件校验及取消通过。更新 Worker 的 P95 为 25.667 ms，短样本未达 20 ms，保留复核。不能据此认定是主线程执行了解压。
- Git 同步、同步写锁和同步热备对照仍超预算。Git 两个异常短样本再现，上层已返回失败并清理对应子进程。数据库写锁改动的有效范围是本轮在线 QQ 收件入口，其他兼容入口与平台分支需分别复验。

时间为 ms。RSS 列为 MiB。原始超预算样本、分支证据和模块指纹附表后。

| 场景 | 完成 | 间隔数 | P95 | P99 | 最大 | CPU | RSS | 判定 |
|---|---:|---:|---:|---:|---:|---:|---:|---|
| git-sync/control | 188.926 | 1 | 188.926 | 188.926 | 188.926 | 47 | 0.16 | 超标 |
| git-async | 123.477 | 11 | 15.588 | 15.588 | 15.588 | 0 | 0.094 | 本次未超 |
| git-missing | 1.092 | 1 | 1.092 | 1.092 | 1.092 | 0 | 0.227 | 本次未超 |
| git-exit | 78.585 | 6 | 23.888 | 23.888 | 23.888 | 31 | 0.043 | 超标 |
| git-large | 86.599 | 5 | 28.671 | 28.671 | 28.671 | 16 | 1.887 | 超标 |
| git-hang | 5036.412 | 325 | 16.018 | 16.141 | 25.007 | 32 | 0.32 | 本次未超 |
| open/100 | 3.235 | 1 | 3.235 | 3.235 | 3.235 | 0 | 0.027 | 本次未超 |
| recall-cold/100 | 2.258 | 1 | 2.258 | 2.258 | 2.258 | 0 | 0.285 | 本次未超 |
| recall-hit/100 | 10.243 | 3 | 4.987 | 4.987 | 4.987 | 16 | 0.492 | 本次未超 |
| recall-miss/100 | 1.033 | 1 | 1.033 | 1.033 | 1.033 | 0 | 0 | 本次未超 |
| record/100 | 4.334 | 1 | 4.334 | 4.334 | 4.334 | 0 | 0.23 | 本次未超 |
| wal-checkpoint/100 | 4.633 | 1 | 4.633 | 4.633 | 4.633 | 15 | 0 | 本次未超 |
| open/50000 | 3.52 | 1 | 3.52 | 3.52 | 3.52 | 0 | 0.188 | 本次未超 |
| recall-cold/50000 | 0.489 | 1 | 0.489 | 0.489 | 0.489 | 0 | 0.027 | 本次未超 |
| recall-hit/50000 | 8.503 | 2 | 4.365 | 4.365 | 4.365 | 0 | 0.332 | 本次未超 |
| recall-miss/50000 | 107.699 | 11 | 13.365 | 13.365 | 13.365 | 109 | 13.363 | 本次未超 |
| record/50000 | 3.326 | 1 | 3.326 | 3.326 | 3.326 | 0 | 0 | 本次未超 |
| read-under-lock/sync | 0.391 | 1 | 0.391 | 0.391 | 0.391 | 0 | 0.004 | 本次未超 |
| write-under-lock/sync | 295.652 | 1 | 295.652 | 295.652 | 295.652 | 0 | 0 | 超标 |
| read-under-lock/async | 0.386 | 1 | 0.386 | 0.386 | 0.386 | 0 | 0.016 | 本次未超 |
| write-under-lock/async | 232.254 | 16 | 16.073 | 16.073 | 16.073 | 0 | 0.012 | 本次未超 |
| hot-backup/control | 70.205 | 1 | 70.205 | 70.205 | 70.205 | 62 | 16.281 | 超标 |
| archive-job/child | 689.873 | 46 | 16.147 | 23.561 | 23.561 | 16 | 0.141 | 本次未超 |
| wal-checkpoint/50000 | 3.917 | 1 | 3.917 | 3.917 | 3.917 | 0 | 0 | 本次未超 |
| sessions/batch | 15.531 | 1 | 15.531 | 15.531 | 15.531 | 16 | 4.25 | 本次未超 |
| sessions/reload | 6.984 | 1 | 6.984 | 6.984 | 6.984 | 15 | 0.023 | 本次未超 |
| sessions/indexed | 5.702 | 2 | 4.628 | 4.628 | 4.628 | 0 | 0.742 | 本次未超 |
| console-template/cold | 19.342 | 1 | 19.342 | 19.342 | 19.342 | 16 | 5.785 | 本次未超 |
| console-template/warm | 1.22 | 1 | 1.22 | 1.22 | 1.22 | 0 | 0 | 本次未超 |
| console-index/cold | 48.95 | 1 | 48.95 | 48.95 | 48.95 | 47 | 6.375 | 超标 |
| console-index/warm | 33.831 | 7 | 6.984 | 6.984 | 6.984 | 30 | 0 | 本次未超 |
| json-sync/control | 10.01 | 1 | 10.01 | 10.01 | 10.01 | 16 | 1.879 | 本次未超 |
| json-async | 11.853 | 3 | 5.091 | 5.091 | 5.091 | 16 | 1.656 | 本次未超 |
| small-assets/cold | 13.86 | 3 | 4.999 | 4.999 | 4.999 | 31 | 3.797 | 本次未超 |
| small-assets/resident | 0.336 | 1 | 0.336 | 0.336 | 0.336 | 0 | 0 | 本次未超 |
| small-assets/turnover | 12.207 | 3 | 4.995 | 4.995 | 4.995 | 31 | 4.547 | 本次未超 |
| plugin/create | 7.311 | 1 | 7.311 | 7.311 | 7.311 | 0 | 5.613 | 本次未超 |
| plugin/unpack | 3.385 | 1 | 3.385 | 3.385 | 3.385 | 15 | 2.824 | 本次未超 |
| pack/create | 12.113 | 1 | 12.113 | 12.113 | 12.113 | 16 | 3.316 | 本次未超 |
| update/worker | 178.33 | 12 | 25.667 | 25.667 | 25.667 | 157 | 16.773 | 超标 |

<details>
<summary>模块哈希、计划、退出状态与间隔证据</summary>

```jsonl
{"node":"v24.23.0","platform":"win32","time":"2026-12-29T21:45:14.886Z"}
{"module":"v5/update-base","sha256":"be05d026b1427303daa2ddc50aa8f1e2c266a43b4c5c4d8251800d4c58fe5bb6"}
{"name":"git-sync/control","threadId":0,"elapsed":188.926,"samples":1,"p95":188.926,"p99":188.926,"max":188.926,"exceeds":true,"over20":[188.926],"cpuMs":47,"rssDeltaMiB":0.16,"verified":true}
{"name":"git-async","threadId":0,"elapsed":123.477,"samples":11,"p95":15.588,"p99":15.588,"max":15.588,"exceeds":false,"over20":[],"cpuMs":0,"rssDeltaMiB":0.094,"verified":true}
{"name":"git-missing","threadId":0,"elapsed":1.092,"samples":1,"p95":1.092,"p99":1.092,"max":1.092,"exceeds":false,"over20":[],"cpuMs":0,"rssDeltaMiB":0.227,"code":"ENOENT","signal":null,"killed":false,"stopped":true,"timeout":5000}
{"name":"git-exit","threadId":0,"elapsed":78.585,"samples":6,"p95":23.888,"p99":23.888,"max":23.888,"exceeds":true,"over20":[23.888],"cpuMs":31,"rssDeltaMiB":0.043,"code":13,"signal":null,"killed":false,"stopped":true,"timeout":5000}
{"name":"git-large","threadId":0,"elapsed":86.599,"samples":5,"p95":28.671,"p99":28.671,"max":28.671,"exceeds":true,"over20":[28.671],"cpuMs":16,"rssDeltaMiB":1.887,"code":"ERR_CHILD_PROCESS_STDIO_MAXBUFFER","signal":null,"killed":true,"stopped":true,"timeout":5000}
{"name":"git-hang","threadId":0,"elapsed":5036.412,"samples":325,"p95":16.018,"p99":16.141,"max":25.007,"exceeds":false,"over20":[25.007],"cpuMs":32,"rssDeltaMiB":0.32,"code":null,"signal":"SIGTERM","killed":true,"stopped":true,"timeout":5000}
{"module":"memory-sqlite","sha256":"7ae11d681e67bb193ddd2f1e35493ce9d141a5d42f5f11f917e413e0892d549e"}
{"module":"v5/group-memory","sha256":"ac3a915917b1ef1a05f5c48e85a663700c7d01ba97f470bc32d4d57461645fc6"}
{"module":"v5/backup-archive","sha256":"645970f925dd440388d51464d7beef20ff76b4224a1012eaca71e00980f256b0"}
{"module":"bridge/v5-wake-inbox","sha256":"3cf8a16fc22a4f23b07307054550e1bf91638c74de35d789bb7538a8e4b0fb33"}
{"name":"open/100","threadId":0,"elapsed":3.235,"samples":1,"p95":3.235,"p99":3.235,"max":3.235,"exceeds":false,"over20":[],"cpuMs":0,"rssDeltaMiB":0.027,"dbMiB":0.426}
{"name":"recall-cold/100","threadId":0,"elapsed":2.258,"samples":1,"p95":2.258,"p99":2.258,"max":2.258,"exceeds":false,"over20":[],"cpuMs":0,"rssDeltaMiB":0.285,"found":10}
{"rows":100,"plans":[["SEARCH o USING COVERING INDEX idx_group_origins_time (origin=? AND kind=? AND recorded_at>?)","SEARCH f USING INTEGER PRIMARY KEY (rowid=?)"],["CO-ROUTINE e","SEARCH group_episodes USING INDEX group_episodes_scope (scope=?)","SEARCH o USING COVERING INDEX idx_group_origins_time (origin=? AND kind=? AND recorded_at>?)","SEARCH r USING INTEGER PRIMARY KEY (rowid=?)","SCAN e","SCAN x VIRTUAL TABLE INDEX 1:","USE TEMP B-TREE FOR ORDER BY"]]}
{"name":"recall-hit/100","threadId":0,"elapsed":10.243,"samples":3,"p95":4.987,"p99":4.987,"max":4.987,"exceeds":false,"over20":[],"cpuMs":16,"rssDeltaMiB":0.492,"iterations":100,"retrievalStatements":200}
{"name":"recall-miss/100","threadId":0,"elapsed":1.033,"samples":1,"p95":1.033,"p99":1.033,"max":1.033,"exceeds":false,"over20":[],"cpuMs":0,"rssDeltaMiB":0,"iterations":10,"retrievalStatements":20}
{"name":"record/100","threadId":0,"elapsed":4.334,"samples":1,"p95":4.334,"p99":4.334,"max":4.334,"exceeds":false,"over20":[],"cpuMs":0,"rssDeltaMiB":0.23,"written":1}
{"name":"wal-checkpoint/100","threadId":0,"elapsed":4.633,"samples":1,"p95":4.633,"p99":4.633,"max":4.633,"exceeds":false,"over20":[],"cpuMs":15,"rssDeltaMiB":0,"busy":0,"log":412,"checkpointed":412}
{"name":"open/50000","threadId":0,"elapsed":3.52,"samples":1,"p95":3.52,"p99":3.52,"max":3.52,"exceeds":false,"over20":[],"cpuMs":0,"rssDeltaMiB":0.188,"dbMiB":29.738}
{"name":"recall-cold/50000","threadId":0,"elapsed":0.489,"samples":1,"p95":0.489,"p99":0.489,"max":0.489,"exceeds":false,"over20":[],"cpuMs":0,"rssDeltaMiB":0.027,"found":10}
{"rows":50000,"plans":[["SEARCH o USING COVERING INDEX idx_group_origins_time (origin=? AND kind=? AND recorded_at>?)","SEARCH f USING INTEGER PRIMARY KEY (rowid=?)"],["CO-ROUTINE e","SEARCH group_episodes USING INDEX group_episodes_scope (scope=?)","SEARCH o USING COVERING INDEX idx_group_origins_time (origin=? AND kind=? AND recorded_at>?)","SEARCH r USING INTEGER PRIMARY KEY (rowid=?)","SCAN e","SCAN x VIRTUAL TABLE INDEX 1:","USE TEMP B-TREE FOR ORDER BY"]]}
{"name":"recall-hit/50000","threadId":0,"elapsed":8.503,"samples":2,"p95":4.365,"p99":4.365,"max":4.365,"exceeds":false,"over20":[],"cpuMs":0,"rssDeltaMiB":0.332,"iterations":100,"retrievalStatements":200}
{"name":"recall-miss/50000","threadId":0,"elapsed":107.699,"samples":11,"p95":13.365,"p99":13.365,"max":13.365,"exceeds":false,"over20":[],"cpuMs":109,"rssDeltaMiB":13.363,"iterations":10,"retrievalStatements":20}
{"name":"record/50000","threadId":0,"elapsed":3.326,"samples":1,"p95":3.326,"p99":3.326,"max":3.326,"exceeds":false,"over20":[],"cpuMs":0,"rssDeltaMiB":0,"written":1}
{"name":"read-under-lock/sync","threadId":0,"elapsed":0.391,"samples":1,"p95":0.391,"p99":0.391,"max":0.391,"exceeds":false,"over20":[],"cpuMs":0,"rssDeltaMiB":0.004,"locker":1}
{"name":"write-under-lock/sync","threadId":0,"elapsed":295.652,"samples":1,"p95":295.652,"p99":295.652,"max":295.652,"exceeds":true,"over20":[295.652],"cpuMs":0,"rssDeltaMiB":0,"locker":1,"written":1,"committed":2}
{"mode":"sync","lockHeldMs":234.279}
{"name":"read-under-lock/async","threadId":0,"elapsed":0.386,"samples":1,"p95":0.386,"p99":0.386,"max":0.386,"exceeds":false,"over20":[],"cpuMs":0,"rssDeltaMiB":0.016,"locker":2}
{"name":"write-under-lock/async","threadId":0,"elapsed":232.254,"samples":16,"p95":16.073,"p99":16.073,"max":16.073,"exceeds":false,"over20":[],"cpuMs":0,"rssDeltaMiB":0.012,"locker":2,"written":1,"committed":3}
{"mode":"async","lockHeldMs":232.324}
{"name":"hot-backup/control","threadId":0,"elapsed":70.205,"samples":1,"p95":70.205,"p99":70.205,"max":70.205,"exceeds":true,"over20":[70.205],"cpuMs":62,"rssDeltaMiB":16.281,"created":true}
{"name":"archive-job/child","threadId":0,"elapsed":689.873,"samples":46,"p95":16.147,"p99":23.561,"max":23.561,"exceeds":false,"over20":[23.561],"cpuMs":16,"rssDeltaMiB":0.141,"created":true}
{"name":"wal-checkpoint/50000","threadId":0,"elapsed":3.917,"samples":1,"p95":3.917,"p99":3.917,"max":3.917,"exceeds":false,"over20":[],"cpuMs":0,"rssDeltaMiB":0,"busy":0,"log":68,"checkpointed":68}
{"module":"runtime-db","sha256":"38ba072906f08c4a8558c0b8ae7ab13e0cb8dac686897887aab0dec08d14d51e"}
{"name":"sessions/batch","threadId":0,"elapsed":15.531,"samples":1,"p95":15.531,"p99":15.531,"max":15.531,"exceeds":false,"over20":[],"cpuMs":16,"rssDeltaMiB":4.25,"rows":2000}
{"name":"sessions/reload","threadId":0,"elapsed":6.984,"samples":1,"p95":6.984,"p99":6.984,"max":6.984,"exceeds":false,"over20":[],"cpuMs":15,"rssDeltaMiB":0.023,"rows":2000}
{"name":"sessions/indexed","threadId":0,"elapsed":5.702,"samples":2,"p95":4.628,"p99":4.628,"max":4.628,"exceeds":false,"over20":[],"cpuMs":0,"rssDeltaMiB":0.742,"queries":500,"plan":["SEARCH kv_session_states USING INDEX sqlite_autoindex_kv_session_states_1 (session_key=?)"]}
{"module":"bridge/v5-console-response","sha256":"c2a68915f6a9bd50e82637a10e208ab6ca4f4156545aaa27075a10f9a3d0451d"}
{"module":"console-template-assembler","sha256":"3122e30b7c1ff07e12e9e158bccf10420ed98abd55cffb33ccb6ae6e9d67f462"}
{"name":"console-template/cold","threadId":0,"elapsed":19.342,"samples":1,"p95":19.342,"p99":19.342,"max":19.342,"exceeds":false,"over20":[],"cpuMs":16,"rssDeltaMiB":5.785,"bytes":718934,"gzip":158486,"brotli":147953,"source":"runtime"}
{"name":"console-template/warm","threadId":0,"elapsed":1.22,"samples":1,"p95":1.22,"p99":1.22,"max":1.22,"exceeds":false,"over20":[],"cpuMs":0,"rssDeltaMiB":0,"bytes":718934,"gzip":158486,"brotli":147953,"source":"runtime"}
{"name":"console-index/cold","threadId":0,"elapsed":48.95,"samples":1,"p95":48.95,"p99":48.95,"max":48.95,"exceeds":true,"over20":[48.95],"cpuMs":47,"rssDeltaMiB":6.375,"bytes":4682219,"gzip":822029,"brotli":634067}
{"name":"console-index/warm","threadId":0,"elapsed":33.831,"samples":7,"p95":6.984,"p99":6.984,"max":6.984,"exceeds":false,"over20":[],"cpuMs":30,"rssDeltaMiB":0,"iterations":15}
{"name":"json-sync/control","threadId":0,"elapsed":10.01,"samples":1,"p95":10.01,"p99":10.01,"max":10.01,"exceeds":false,"over20":[],"cpuMs":16,"rssDeltaMiB":1.879,"bytes":864776}
{"name":"json-async","threadId":0,"elapsed":11.853,"samples":3,"p95":5.091,"p99":5.091,"max":5.091,"exceeds":false,"over20":[],"cpuMs":16,"rssDeltaMiB":1.656,"bytes":864776}
{"name":"small-assets/cold","threadId":0,"elapsed":13.86,"samples":3,"p95":4.999,"p99":4.999,"max":4.999,"exceeds":false,"over20":[],"cpuMs":31,"rssDeltaMiB":3.797,"requests":96,"files":96,"parallel":8}
{"name":"small-assets/resident","threadId":0,"elapsed":0.336,"samples":1,"p95":0.336,"p99":0.336,"max":0.336,"exceeds":false,"over20":[],"cpuMs":0,"rssDeltaMiB":0,"requests":96,"files":8,"parallel":8}
{"name":"small-assets/turnover","threadId":0,"elapsed":12.207,"samples":3,"p95":4.995,"p99":4.995,"max":4.995,"exceeds":false,"over20":[],"cpuMs":31,"rssDeltaMiB":4.547,"requests":96,"files":96,"parallel":8}
{"module":"extension-zip","sha256":"bbb3e18f379f899dd58ff7b9e2eda60caa3f83c5cbda4b849401c0e32e237a0e"}
{"module":"v5/pack-archive","sha256":"5ed339ac82532fea86aea04ad341b692c9727285cd01b56433792ae4a8bc5cfc"}
{"module":"v5/update-tar","sha256":"7755858bb671a1323711fd3c75d5e26dcecf8c6f5e76c3aaf9f005f1fca7498c"}
{"name":"plugin/create","threadId":0,"elapsed":7.311,"samples":1,"p95":7.311,"p99":7.311,"max":7.311,"exceeds":false,"over20":[],"cpuMs":0,"rssDeltaMiB":5.613,"files":240,"bytes":38202}
{"name":"plugin/unpack","threadId":0,"elapsed":3.385,"samples":1,"p95":3.385,"p99":3.385,"max":3.385,"exceeds":false,"over20":[],"cpuMs":15,"rssDeltaMiB":2.824,"files":240}
{"name":"pack/create","threadId":0,"elapsed":12.113,"samples":1,"p95":12.113,"p99":12.113,"max":12.113,"exceeds":false,"over20":[],"cpuMs":16,"rssDeltaMiB":3.316,"files":240,"bytes":12203}
{"name":"update/worker","threadId":0,"elapsed":178.33,"samples":12,"p95":25.667,"p99":25.667,"max":25.667,"exceeds":true,"over20":[25.667],"cpuMs":157,"rssDeltaMiB":16.773,"files":240}
{"cancelledWorkerExit":true}
{"finished":true,"slow":["git-sync/control","git-exit","git-large","write-under-lock/sync","hot-backup/control","console-index/cold","update/worker"]}
```

</details>
