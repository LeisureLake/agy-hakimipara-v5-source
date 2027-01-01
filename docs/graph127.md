# 第 127 轮 · #389 记忆星图实测

## 方法

在 Windows 上用 Node 24.23.0，分别以独立进程在内存加载 ec15397 和本轮源码。所有数据由 `tools/bench-graph127.mjs` 在临时目录生成，每档新建 SQLite，调用真实的 `createSqliteMemoryEngine → getStarMapGraph`。只插入事实，覆盖 23 个群、QQ 历史键及现行键、全局卡、私聊、归档、DM 和画像。固定时间与确定性序列，热身 8 次，每档每视图采 100 次，每次让出事件循环。没有读取生产存档或使用长测进程。独立构建后可运行以下命令，旧版对比需将相同的 bench 脚本放到单独的旧版构建中。

```powershell
node --expose-gc tools/bench-graph127.mjs
node --test tools/audit-graph127.test.mjs
```

## 结果

各项数据均为实测。主调用是同步函数，耗时近似调用期间的主线程占用。额外在调用前排入 setImmediate 观察下一轮恢复，包含宿主调度和 GC。分位取排序后最近上秩。RSS 为采样时的进程峰值，堆增量为相对预热后显式 GC 基线的最大增量，均按 MiB 计。RSS 包含 Node 和 SQLite 等开销，采样不覆盖同步调用内部瞬时峰值。进程顺序执行，同机有其他负载，不能把尾延迟变化归因于单一因素。

| 事实条数 | 视图 | 版本 | 同步 P50 / P95 / P99 ms | 下一轮 P50 / P95 / P99 ms | 峰值 RSS | 堆增量 | SQLite MiB |
|---:|---|---|---:|---:|---:|---:|---:|
| 1000 | 总览 | 前 | 2.171 / 2.918 / 2.971 | 2.239 / 2.946 / 2.999 | 153.941 | 7.717 | 0.633 |
| 1000 | 总览 | 后 | 1.466 / 2.001 / 2.026 | 1.531 / 2.055 / 2.384 | 153.965 | 7.766 | 0.672 |
| 1000 | 单群 | 前 | 0.602 / 0.885 / 0.978 | 0.617 / 0.981 / 1.169 | 155.277 | 6.573 | 0.633 |
| 1000 | 单群 | 后 | 0.484 / 0.806 / 0.88 | 0.507 / 0.882 / 0.97 | 154.969 | 6.629 | 0.672 |
| 10000 | 总览 | 前 | 11.644 / 14.48 / 15.093 | 11.718 / 14.504 / 15.127 | 159.406 | 7.709 | 2.766 |
| 10000 | 总览 | 后 | 1.819 / 2.351 / 2.487 | 1.867 / 2.418 / 2.621 | 158.398 | 7.735 | 3.105 |
| 10000 | 单群 | 前 | 1.182 / 1.716 / 2.438 | 1.239 / 1.836 / 2.47 | 163.121 | 7.189 | 2.766 |
| 10000 | 单群 | 后 | 1.134 / 1.592 / 1.771 | 1.148 / 1.795 / 1.932 | 163.328 | 7.646 | 3.105 |
| 30000 | 总览 | 前 | 33.943 / 39.13 / 41.328 | 33.968 / 39.157 / 41.667 | 163.992 | 7.466 | 7.883 |
| 30000 | 总览 | 后 | 1.432 / 1.969 / 2.228 | 1.465 / 1.98 / 2.239 | 161.828 | 7.589 | 8.895 |
| 30000 | 单群 | 前 | 2.035 / 2.701 / 2.909 | 2.082 / 2.722 / 2.931 | 163.422 | 7.325 | 7.883 |
| 30000 | 单群 | 后 | 1.082 / 1.358 / 1.516 | 1.118 / 1.478 / 1.663 | 161.969 | 7.333 | 8.895 |
| 100000 | 总览 | 前 | 137.023 / 149.871 / 155.54 | 137.333 / 150.048 / 155.755 | 177.066 | 4.649 | 28.496 |
| 100000 | 总览 | 后 | 1.576 / 2.183 / 2.9 | 1.606 / 2.298 / 3.119 | 160.844 | 4.721 | 32 |
| 100000 | 单群 | 前 | 6.757 / 8.354 / 9.239 | 6.8 / 8.442 / 9.284 | 178.363 | 4.18 | 28.496 |
| 100000 | 单群 | 后 | 1.082 / 1.354 / 1.545 | 1.138 / 1.498 / 1.555 | 165.191 | 4.04 | 32 |

八组视图的事实数和顺序 ID 散列全部一致。四档总览 SHA-256 前 16 位分别为 eb1ad459a28310e8、3a27d7ec342309df、1389138acf2a0ae0、88f5d9ea78e92c53，单群依次为 53fa92953cd4e4cc、f1fe674bdd331eef、41aa7c4617af6fa8、26537f9ed1e4d56f。独立测试另用全量窗口作为参考，逐项断言高偏斜、同分、旧新键、小群、画像补位及跨平台选择。

## 计划与取舍

- 第 126 轮总览通过 idx_facts_active_vis 读取全部活跃行，再经 USE TEMP B-TREE FOR ORDER BY 做窗口分区排序。LIMIT 65 在排名后执行。全局热榜也要排序。
- 第 127 轮通过递归 MIN(scope) 逐个跨过实际键，按类别使用 idx_facts_graph_rank 排名索引取前缀，通过整数主键回表。窗口排序及类别配额仍存在，输入已缩成作用域候选。单群直接绑定历史及现行键。热榜通过 idx_facts_global_rank，近期仍复用 idx_facts_scope_time。脚本输出每个规模与视图的 EXPLAIN QUERY PLAN 明细。
- 先按可见性、归档和群作用域筛选。总览先取每个物理键每类前 4 条，再按 QQ 逻辑键合并排序，微信分开。未取条目在自身分区至少排第 5，别名合并只会增加其前驱。每类满 65 且最末排名不超过 4，或未满且最末排名小于 4，才直接使用。否则完整取每个物理键每类前 65 条重算。第 66 条已有 65 个同类前驱，不可能进入该类前 65。不同物理键不共用提前截断额度。保持按轮次及 ID 破同分、画像软配额及全局约七成热门三成近期的混排。
- 私聊仍使用原有兼容键与身份簇条件，不按群预选。历史自动知识过滤在全局与私聊查询的 LIMIT 或排名之前执行，避免已拒绝的候选挤掉合规卡。没有引入结果缓存。
- 两个局部索引在原列迁移后幂等创建，旧数据不重写。首次建索引与后续写入有额外成本，回退代码无需删除索引。使用旧库结构合成副本，验证连续两次打开、原 id 与文本及命中数不变、两个索引均存在且 integrity_check 正常。此专项没有测首次升级锁等待、极大量不同作用域、密集私聊身份簇、全局大量不合规卡、真实生产存档或长时间运行。

<details><summary>优化前的 SQL 查询计划</summary>

```text
总览
CO-ROUTINE chosen
COMPOUND QUERY
LEFT-MOST SUBQUERY
CO-ROUTINE ordinary
MATERIALIZE ranked
MATERIALIZE ordered
CO-ROUTINE (subquery-8)
SEARCH memory_facts USING INDEX idx_facts_active_vis (archived=?)
USE TEMP B-TREE FOR ORDER BY
SCAN (subquery-8)
SCAN ordered
SCAN ranked
USE TEMP B-TREE FOR ORDER BY
SCAN ordinary
UNION ALL
CO-ROUTINE portraits
SCAN ranked
USE TEMP B-TREE FOR ORDER BY
SCAN portraits
SCAN c
SEARCH f USING INTEGER PRIMARY KEY (rowid=?)
USE TEMP B-TREE FOR ORDER BY

SEARCH memory_facts USING INDEX idx_facts_active_vis (archived=? AND scope=?)
USE TEMP B-TREE FOR ORDER BY

SEARCH memory_facts USING INDEX idx_facts_scope_time (scope=?)
USE TEMP B-TREE FOR LAST TERM OF ORDER BY

单群
CO-ROUTINE chosen
COMPOUND QUERY
LEFT-MOST SUBQUERY
CO-ROUTINE ordinary
MATERIALIZE ranked
MATERIALIZE ordered
CO-ROUTINE (subquery-8)
SEARCH memory_facts USING INDEX idx_facts_active_vis (archived=? AND scope=?)
USE TEMP B-TREE FOR ORDER BY
SCAN (subquery-8)
SCAN ordered
SCAN ranked
USE TEMP B-TREE FOR ORDER BY
SCAN ordinary
UNION ALL
CO-ROUTINE portraits
SCAN ranked
USE TEMP B-TREE FOR ORDER BY
SCAN portraits
SCAN c
SEARCH f USING INTEGER PRIMARY KEY (rowid=?)
USE TEMP B-TREE FOR ORDER BY
```
</details>

<details><summary>优化后的 SQL 查询计划</summary>

```text
总览
CO-ROUTINE chosen
COMPOUND QUERY
LEFT-MOST SUBQUERY
CO-ROUTINE ordinary
MATERIALIZE ranked
MATERIALIZE ordered
CO-ROUTINE (subquery-15)
MATERIALIZE graph_scopes
SETUP
SEARCH memory_facts USING COVERING INDEX idx_facts_active_vis (archived=?)
RECURSIVE STEP
SCAN s
CORRELATED SCALAR SUBQUERY 2
SEARCH memory_facts USING COVERING INDEX idx_facts_active_vis (archived=? AND scope>?)
MATERIALIZE types
SCAN 2 CONSTANT ROWS
SCAN s
SCAN t
SEARCH f USING INTEGER PRIMARY KEY (rowid=?)
CORRELATED LIST SUBQUERY 6
SEARCH memory_facts USING INDEX idx_facts_graph_rank (scope=? AND <expr>=?)
USE TEMP B-TREE FOR ORDER BY
SCAN (subquery-15)
SCAN ordered
SCAN ranked
USE TEMP B-TREE FOR ORDER BY
SCAN ordinary
UNION ALL
CO-ROUTINE portraits
SCAN ranked
USE TEMP B-TREE FOR ORDER BY
SCAN portraits
SCAN c
SEARCH f USING INTEGER PRIMARY KEY (rowid=?)
USE TEMP B-TREE FOR ORDER BY

SEARCH memory_facts USING INDEX idx_facts_global_rank (scope=?)

SEARCH memory_facts USING INDEX idx_facts_scope_time (scope=?)
USE TEMP B-TREE FOR LAST TERM OF ORDER BY

单群
CO-ROUTINE chosen
COMPOUND QUERY
LEFT-MOST SUBQUERY
CO-ROUTINE ordinary
MATERIALIZE ranked
MATERIALIZE ordered
CO-ROUTINE (subquery-14)
MATERIALIZE graph_scopes
SCAN 2 CONSTANT ROWS
MATERIALIZE types
SCAN 2 CONSTANT ROWS
SCAN s
SCAN t
SEARCH f USING INTEGER PRIMARY KEY (rowid=?)
CORRELATED LIST SUBQUERY 5
SEARCH memory_facts USING INDEX idx_facts_graph_rank (scope=? AND <expr>=?)
USE TEMP B-TREE FOR ORDER BY
SCAN (subquery-14)
SCAN ordered
SCAN ranked
USE TEMP B-TREE FOR ORDER BY
SCAN ordinary
UNION ALL
CO-ROUTINE portraits
SCAN ranked
USE TEMP B-TREE FOR ORDER BY
SCAN portraits
SCAN c
SEARCH f USING INTEGER PRIMARY KEY (rowid=?)
USE TEMP B-TREE FOR ORDER BY
```
</details>

## 与旧版共享初始化器的兼容性

首次严格发布检查检出直接添加两条索引使旧版共用建库接口的 sqlite_master 不再相同。撤去两条索引的独立对照中，3 万和 10 万条总览 P95 分别为 17.272 和 61.272 ms。最终保留默认初始化接口的 100 项原结构，由 5.0 星图引擎在初始化时显式请求这两条性能索引，不改业务表、写锁策略或 schema 版本。普通 5.0 引擎实际创建的数据库会多两条持久化索引。首次创建需要额外磁盘及写入时间，按需保留旧库全量备份。

原 verify-memory-schema.mts 原样通过。新增 audit-index127 从 8b8878ea 加载原始初始化器，逐条检查旧结构未变，索引差异严格限于上述两条。旧初始化器再次打开后写入及更新事实，新版复读、完整性检查通过。原有建库 exec 的 SQL 组成变化经人工复核更新单一签名，调用点与次数未增加。撤销时回退对应代码、签名及台账。回退程序不会自动丢弃既有索引。若要求物理结构与旧库完全一致，使用升级前全量备份，先单独保全升级后的新写入。
