# HakimiPara 5.0｜Antigravity 桌面 client-ls 直连验证方案

## 交给反重力的任务

请在 Windows 本机对当前 5.0 独立构建执行下方只读验证，逐项返回脱敏结果。核心问题是 **5.0 能否通过桌面宿主明确授权的连接访问当前工作区，并从同一连接实时获取模型目录**。此前在 Codex 环境中停在授权阶段，错误为 `desktop_host_authorization_required`。CLI 对话成功和 196 组原版回归通过均不能代替这项验证。

- 在已登录的 Antigravity 桌面端打开 `D:\codex\agyhakimipara-v5`，等待工作区就绪。使用桌面宿主支持的、明确向子进程提供授权的运行入口。仅打开内置终端并不能保证该进程获得授权。
- 使用已有的 `.runtime-ts`。不修改项目、原版测试、验证脚本或系统设置，不启动 QQ、不读写真实存档，不提交聊天消息。
- 只使用宿主主动提供给该进程的授权。不要搜索进程、端口、日志或凭据，不输出环境变量、地址、请求头、原始响应和会话标识。不要手动复制令牌。
- 不允许回退到 CLI、外部 API、缓存模型目录或测试替身。若宿主只支持进程内注入，本脚本无法验证该方式，请记录为“当前入口不适用”。

## 第一步　运行 PowerShell 验证

以下命令使用项目现有的 [直连检查脚本](../tools/verify-client-ls-live.mjs)。在同一 PowerShell 会话一次执行完整代码块。

```powershell
Set-Location -LiteralPath 'D:\codex\agyhakimipara-v5'
$ErrorActionPreference = 'Stop'
foreach ($file in @('tools/verify-client-ls-live.mjs', '.runtime-ts/src/client-ls-runner.js', '.runtime-ts/src/client-ls/model-catalog-and-bootstrap.js')) {
  if (!(Test-Path -LiteralPath $file -PathType Leaf)) { throw "缺少文件 $file" }
}
node --version
node --check tools/verify-client-ls-live.mjs
if ($LASTEXITCODE -ne 0) { throw '脚本语法检查未通过' }
$raw = node tools/verify-client-ls-live.mjs --live
$rc = $LASTEXITCODE
$r = ($raw -join [Environment]::NewLine) | ConvertFrom-Json
$ok = $rc -eq 0 -and $r.backend -eq 'client-ls' -and $r.stage -eq 'passed' -and $r.connected -eq $true -and $r.modelCount -gt 0 -and $r.passed -eq $true -and !$r.error
$r | Select-Object checkedAt,backend,stage,connected,modelCount,passed,error | ConvertTo-Json
"exitCode=$rc  accepted=$ok"
```

如果缺少独立构建文件，记录缺失项并停止本轮。在项目副本中执行 `npm run build:standalone` 后才可验证新构建，报告需注明构建发生变化。若没有 JSON 或无法解析，记为执行异常，勿粘贴未经检查的原始日志。

## 第二步　判定与复核

通过须同时满足子进程退出码为 0、backend 为 client-ls、stage 为 passed、connected 和 passed 均为 true、modelCount 大于 0 且无 error。模型数量取决于账号和当前目录，不固定为 23。

首次通过后，在同一个授权入口再次执行完整代码块。第二次会启动新的 Node 进程。两次均通过才标为“重复验证通过”。一次成功一次失败记为“不稳定”，保留两次结果。若首次被授权条件阻塞，不要反复重试相同入口。

| 结果 | 判定和下一步 |
|---|---|
| desktop_host_authorization_required | 当前子进程未获脚本认可的宿主授权。若有受支持的授权启动入口，改从该入口复测。否则报告阻塞，桌面服务是否可用尚未确认。 |
| invalid_host | 宿主配置无效。通过宿主正常启动方式重新建立授权后复测。 |
| workspace_probe_failed | 已进入工作区探测，尚未确认连接。确认桌面工作区已加载且宿主服务可用。 |
| live_catalog_unavailable | 工作区探测成功，但未取得非空实时目录。检查桌面端正常界面中模型是否可用。 |
| verification_failed | 记录 stage 及脱敏错误类别。按 load、authorization、workspace、catalog 定位失败阶段。 |
| live_flag_required | 确认运行的是上方带 --live 的命令。 |

## 第三步　回传给 Codex

```text
桌面版本 / Node 版本：
启动方式（仅说明入口类型）：
使用原构建还是重新构建：
第 1 次脱敏 JSON、exitCode、accepted：
第 2 次脱敏 JSON、exitCode、accepted，或未运行原因：
结论（重复验证通过 / 单次通过 / 不稳定 / 授权阻塞 / 探测失败）：
阻塞阶段及需要的宿主支持：
```

本方案只验证授权、工作区探测与实时模型目录，不覆盖消息生成、流式增量、同一会话续聊或 QQ 投递。即使两次通过，也请把这些项目标为“本次未测”。
