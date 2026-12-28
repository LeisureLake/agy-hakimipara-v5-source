# Antigravity 桌面 client-ls 直连验收

**重复验证通过，2/2。** 本记录依据用户提供的反重力桌面端脱敏输出，按[原方案](antigravity-client-ls-validation.md)及[验证脚本](../tools/verify-client-ls-live.mjs)核对。Codex 未独立重跑这两次桌面测试。

| 检查时间（UTC） | backend | stage | connected | modelCount | passed | error | exitCode | accepted |
|---|---|---|---|---:|---|---|---:|---|
| 2026-12-28T08:54:58.781Z | client-ls | passed | true | 23 | true | null | 0 | True |
| 2026-12-28T08:55:15.996Z | client-ls | passed | true | 23 | true | null | 0 | True |

两次均通过宿主环境授权检查、工作区探测及同一端点的实时模型目录查询。模型数量一致，未比较具体模型列表。

- Antigravity 桌面端版本未记录，Node v24.23.0。桌面智能体通过 PowerShell 子进程运行，宿主主动提供授权。
- 宿主工作区为 `d:\antigrivity\插件`，命令切换到 `D:\codex\agyhakimipara-v5` 使用已有 `.runtime-ts`。据运行方报告，未重新构建或改动文件。
- 工作区探测检查 GetWorkspaceInfos 响应，未断言宿主当前打开的是 5.0 项目目录。切换命令目录不会证明宿主工作区已切换。
- [此前 Codex 环境记录](archive-rehearsal.md)中的授权阻塞仅适用于当时的启动入口。本次桌面入口没有该阻塞。
- 本次未测消息生成、流式增量、同一会话续聊及 QQ 投递。
