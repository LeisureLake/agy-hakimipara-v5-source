# Antigravity 桌面验收

本轮只做隔离试装。请在获准的测试环境中使用独立账号和存档副本，不向真实群或联系人发送测试消息。

## 核对待测实例

在项目根目录运行以下 PowerShell。如果测试实例使用自定义目录，将 $plugin 指向该实例实际加载的位置。构建不匹配时停止验收。确认桥接进程加载了新构建，再记录 Node 和桌面版本。

~~~powershell
$plugin = Join-Path $HOME '.gemini/config/plugins/agy-hakimipara'
$list = (Get-Content -Raw docs/architecture69-build.json | ConvertFrom-Json).files
$bad = @($list | Where-Object {
  $file = Join-Path $plugin $_.path
  !(Test-Path -LiteralPath $file -PathType Leaf) -or (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash -ne $_.sha256
})
if ($list.Count -ne 895 -or $bad.Count) { throw "构建不匹配，差异文件数 $($bad.Count)" }
~~~

## 验收矩阵

| 场景 | 操作 | 通过条件 |
|---|---|---|
| 首轮与续聊 | 私聊发送随机短串，要求分段回答，再要求复述 | 增量与最终文本一致，续聊上下文正确，每轮只投递一次 |
| 归档 | 使用桌面正常提供的连接，观察运行、等待、空闲三个阶段 | 未知版本和 2.41+ 确认空闲前无归档，生成不被自动取消 |
| 取消与重发 | 同会话连续提交 A、B，排队时撤回 B，再发 C | A、C 正常结束，B 无投递。重置后立即发 D，旧回调不能取消 D |
| 长历史 | 在副本上加载长历史，同时取消第二个等待任务 | 第一轮正常生成，无重复请求 |
| 唤醒替换 | 在附件解析时替换唤醒，再触发提醒并在排队时关闭提醒 | 旧唤醒和已关闭的提醒无投递，新唤醒只执行一次 |
| 数据 | 从脱敏副本导出、导入、恢复快照并重启 | 角色、黑话、配置与所选版本一致，未选部分和原始数据不变 |

逐组记录成功、失败、跳过及原因、消息条数和阶段耗时。不要记录账号、会话标识、原文、凭据或原始日志。模型探测单独记录，不能据此认定消息链路通过。
