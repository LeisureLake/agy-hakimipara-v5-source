# 5.0 独立版全链路审计

[原测结果与新增用例](audit68-results.json) · [逐模块覆盖明细](audit68-modules.csv) · [运行文件校验值](audit68-build.json) · [反重力验收方案](antigravity-audit68.md)

## 验收结论

最终构建单轮通过 196/196 组 Git v4.9.10 原测，失败、跳过、取消、超时和待办均为 0。固定标签提交 8b8878eab1ced5b8e4d557e9f41afa59c7604b84，sing-cover 扩展库提交 0169d308a15d46ef653d45cd5d1766f4657e8663。核对了 206 份受保护文件的 SHA-256。首轮第 154 组因重试日志遗漏次数标记失败。恢复标记并移至实际重试时刻后整轮通过，再加入记忆组件修复后完整复测。所有测试均使用原判定，未拼接各轮结果。

## 修复和验证

| 范围 | 修复 | 证据 |
|---|---|---|
| 客户端归档 | 对需要延迟归档的端点，写入前确认 IDLE 并检查当前任务归属。备用写入前再次确认。未获确认时放弃静默归档，禁止降级删除。这种情况下左侧列表可能保留会话。 | [归档测试](../tools/review-client-archive.test.mjs)与[故障测试](../tools/audit-client-faults.test.mjs)共 36 项 |
| 提交结果不明 | 受支持的桌面宿主在创建、续聊、备用通道提交后丢响应或缺少 ID 时停止盲目重发。首字超时后未确认停止的受保护会话不自动重试。不能证明远端是否已接收的请求仍可能无回复。 | 模拟断连、超时、502、会话切换和空响应。另用[实际回合执行器](../tools/audit-client-rounds.test.mjs)跑 20 个合成会话各 5 轮，提交与归档分别 100 次，提前归档 0 次 |
| 撤回与投递 | 附件处理完成后提交前再核对唤醒对象、消息状态及当前会话归属 | [投递审计](../tools/audit-delivery.mjs)覆盖 28 个媒体交接场景。32 路并发共 102,400 次模型提交，101,376 次成功、1,024 次注入应答丢失，未出现额外提交、串会话或乱序 |
| 中断迁移、快照 | 恢复前预检所需备份，去重前验证快照文件名和实际内容 | [存储审计](../tools/audit-storage.mjs)共 26 组，覆盖 3 类故障、8 种初始文件组合和不同故障位置，共 516 个注入点，另有两项恢复不变量验证 |
| 微信 ID 映射 | 临时占用最多尝试 5 次，磁盘写入成功后才更新内存双向索引与计数器 | [12 项专项检查](../tools/audit-wechat-map.mjs)。项目单测曾遇到 EPERM，修复后 418/418 |
| 记忆界面 | 绑定好感度表格事件的函数迁至记忆组件已加载的脚本，解决独立组件缺少依赖 | 原浏览器组件检查在 390 和 1280 像素通过。[离线控制台检查](../tools/audit-console-offline.mjs)在 390 和 1440 像素均加载 132 个脚本，64 个 section 元素，无未捕获异常 |

## 覆盖边界

全部 925 个独立发布模块通过解析、路径和维护指标检查。472 个标签原路径加 453 个新增模块，未发现 2,578 个原有静态导出名缺失。检查 2,561 处按文件去重的相对引用，含 24 处字面量动态导入。静态引用与路径核对不等于行为已验证。

最终包的 V8 记录包含 737 个加载过的模块，其中 719 个观察到至少一个内部函数被调用，18 个只观察到顶层执行。另有 132 个浏览器脚本加载记录，去重后两类合计 867 个模块。其余 58 个在 CSV 中标记为 execution=unobserved 且 browser_load=false，详见[待核对清单](audit68-unobserved.md)。[汇总](audit68-coverage.json)只统计能追溯到文件路径的记录。桌宠拼接脚本在虚拟机内通过了四种宿主模拟，无法逐个归入 V8 文件路径。浏览器使用模拟接口，不能确认每个控件与真实服务的行为。整体不能判定为 925 个模块已逐分支验证。

部署前备份了 896 个运行文件和清单项，5.0.0-alpha.1 已通过本地安装器更新。与安装前相比，891 个受检运行文件中 13 个变化。安装后均与独立构建一致。直接加载已安装的客户端代码再跑 36 项归档和故障测试，以及 1 组 100 轮合成回合，均通过。

[独立差异测试](../tools/audit-diff-v4910.test.mjs)比较 33 个模块、74 个函数、2,156 组参数，另有 576 组投递和 512 组优先级对照。合计 3,244 组输入，未将参数行算成独立测试文件。又对 5 个扩展做了[有状态行为对照](../tools/audit-extension-workflows.test.mjs)。

164 项独立版检查、33 项运行时检查、418 项项目测试、114 项独立专项检查均通过。其中有交集，未合计为单一数量。浏览器与压力测试均采用合成输入。未向真实 QQ 发送消息，未执行真实模型 100 轮与连续 24 小时观测。远端可能在本地状态检查与写入之间改变状态，仍须在隔离环境实测。

## 复跑

在项目根目录的 PowerShell 使用现有 Node 环境、Git 标签仓库和已准备好的 Windows 验证环境。若要生成新的 V8 覆盖表，先在独立终端中将 NODE_V8_COVERAGE 指向新的空目录，在构建后、开始测试前启用。运行结束后清除此进程变量。逐模块分析脚本接收本轮报告目录的 measure.log 路径和一个或多个 V8 输出目录。

```powershell
npm run build:standalone
node dist/standalone-check.js
npm --prefix .runtime-ts run check:runtime
node dist/build.js
node --import ./dist/test-environment.js --test dist/tests/*.test.js
node --test tools/audit-*.test.mjs tools/audit-storage.mjs tools/audit-wechat-map.mjs tools/review-*.test.mjs
node tools/audit-delivery.mjs
node tools/verify-memory-browser.mjs
node tools/audit-console-offline.mjs
node tools/verify-maintenance-release.mts --strict
```
