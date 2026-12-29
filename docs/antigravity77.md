# AGY HakimiPara 5.0 独立版 · 第 77 轮发布候选实机验收

给 Antigravity 的任务是核验已安装的候选构建，完成能安全执行的项目，再按文末表格返回脱敏记录。不要重建、重装或拉取其他版本。没有明确授权的测试账号、测试群或外部投递目标时，仅执行本机只读检查，将相应项目列为待测。不要在生产数据上注入故障。

## 1. 先确认运行版本

安装时间为 2026-12-29 12:43（UTC+8）。安装后桥接已自动换新，4 个 MCP 进程仍由旧宿主持有。请先保存工作，完全退出 Antigravity 后重新打开，重新进入插件工作区。不要并行手动启动第二个 bridge.js。若已在更新后完整重启，直接核对。

| 核验项 | 预期 |
|---|---|
| 插件目录 | `C:\Users\heish\.gemini\config\plugins\agy-hakimipara` |
| 数据目录 | `D:\antigravity\qq-cat-data`，只确认路径，勿打印配置内容 |
| 独立源码 | `9440a200c9c4ce735bb06763bb652dbed854392c` |
| 本地标签 | `local/architecture-77`，含审计记录的提交为 `1a8baf9` |
| 版本名 | `5.0.0-beta.1`，沿用原字符串，仅作候选验收，未发布正式 RC 标签 |
| 965 模块指纹 | `8dbc388cae0cbcce12b0f3aef2e59528007c81fd082da53ffc5956f108808c3e` |
| 桥接代码指纹 | `377d17878e12`，更新前为 `6c3006d3a49d` |
| 本地回归基线 | Git v4.9.10 原测已挂载 sing-cover，196/196 通过，0 失败、0 跳过 |

在反重力桌面工具的 PowerShell 内执行下面的只读检查。脚本只返回版本、进程判定和校验结果，不输出授权值。不要在命令行手动填入授权信息。

```powershell
$ErrorActionPreference = 'Stop'
$plugin = Join-Path $env:USERPROFILE '.gemini\config\plugins\agy-hakimipara'
Push-Location -LiteralPath $plugin
try {
  node --version
  @'
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {resolveDataDir} from './src/runtime-paths.js';
import {computeBridgeCodeFingerprint,isVerifiedBridgeLockPid,probeBridgeVersionInfo} from './src/bridge-lifecycle.js';
import {readConsoleToken} from './src/v5/console-config.js';
import {verifyPluginRuntimeFiles} from './src/install-manifest.js';
const meta=JSON.parse(fs.readFileSync('.local-build.json','utf8'));
assert.equal(meta.source,'9440a200c9c4ce735bb06763bb652dbed854392c');
assert.equal(meta.build,'standalone');
const csv=fs.readFileSync('D:/codex/agyhakimipara-v5/docs/architecture77-modules.csv','utf8');
const rows=csv.trimEnd().split(/\r?\n/).slice(1).map(s=>s.split(','));
assert.equal(rows.length,965);
const h=createHash('sha256');
for(const r of rows.sort((a,b)=>a[1]<b[1]?-1:a[1]>b[1]?1:0)){
  const bytes=createHash('sha256').update(fs.readFileSync(r[1])).digest();
  assert.equal(bytes.toString('hex'),r[14],r[1]);
  h.update(r[1]).update(Buffer.from([0])).update(bytes);
}
assert.equal(h.digest('hex'),meta.moduleSetSha256);
assert.equal(meta.moduleSetSha256,'8dbc388cae0cbcce12b0f3aef2e59528007c81fd082da53ffc5956f108808c3e');
verifyPluginRuntimeFiles(process.cwd(),{includeDeps:true});
const dir=resolveDataDir();
assert.equal(dir.toLowerCase(),'d:/antigravity/qq-cat-data'.replaceAll('/',String.fromCharCode(92)));
assert.equal(isVerifiedBridgeLockPid(dir).verified,true);
const disk=computeBridgeCodeFingerprint(process.cwd());
const live=await probeBridgeVersionInfo({port:3120,consoleToken:readConsoleToken(),timeoutMs:4000});
assert.equal(live?.ok,true);
assert.equal(live.codeFingerprint,disk);
assert.equal(disk,'377d17878e12');
console.log(JSON.stringify({source:meta.source,modules:rows.length,code:disk,matched:true}));
'@ | node --input-type=module -
  if ($LASTEXITCODE -ne 0) { throw '候选版本核对失败，暂停写入类验收' }
} finally { Pop-Location }
```

预期为退出码 0、matched 为 true。通过宿主检查只运行一个桥接，控制台和 MCP 状态查询均正常。如果版本不符、数据目录意外变化、出现两个桥接，立即停止后续写入和发送，记录失败阶段。端口 3120 是安装时核验值，若更改过需先核对实际配置。

## 2. 必测链路

先记录测试前会话数量、抽样历史记录时间和自定义设置，均只保留脱敏摘要。使用专用测试会话，每个场景连续两轮。计时从发出输入到首次有效回复和完整回复结束，记录空文本、重复与串聊。

| 编号 | 操作 | 通过条件 |
|---|---|---|
| A1 宿主直连 | 使用桌面宿主注入的授权走 client-ls。查询可用模型，发一条短消息，再要求一段较长的分段回复。 | 模型数大于 0，确有输出，启用流式时有增量及最终结果。只列出模型不能算通过。 |
| A2 续聊与归档 | 第一轮给出随机测试代号，第二轮在同一会话要求复述。检查脱敏事件时序，再让会话空闲。 | 保持上下文，生成过程中无强制归档或意外 USER_CANCELED。配置需要归档时，完成并进入 IDLE 后才归档。 |
| A3 取消和恢复 | 主动取消一条长回复，再发新问题。在测试环境中断并恢复客户端连接一次。 | 仅被取消的回合中止，迟到输出不进入新会话，重连后无重复投递，下一轮恢复正常。 |
| A4 QQ 私聊和群聊 | 在获准的测试私聊与群内分别触发普通聊天、引用、@唤醒和同一会话续聊。两边交替使用不同代号。 | 收到、唤醒、生成、投递、对端实收可对应，消息顺序正确，无空回复、跨群串聊或重复发送。 |
| A5 存档与重启 | 抽检历史会话、联系人、群独立唤醒配置、角色、长期记忆、表情及用量统计。重启后再查，并确认新测试消息可读。 | 原有记录与配置未被清空，未意外新建空库，旧记录与新记录可同时读取，统计无重复累计。 |
| A6 插件能力 | 检查 OneBot、控制台、插件宿主和已启用的扩展。若已配置简洁模式，核验基本 QQ 收发及切回完整模式。 | 已启用模块按原配置可用，切换不会丢失数据。原测使用的 sing-cover 挂载只属于测试环境，无需在实机额外安装。 |

## 3. 本轮重点与隔离项目

| 编号 | 验证动作 | 重点观察 |
|---|---|---|
| B1 表情与并发 | 本地预览同一张自有图片，交替预览内置与用户同名表情，再连续打开超过 24 张不同表情。同时保持测试对话。 | 用户覆盖优先，无错图、长时间卡死、重复发送。不要向真实群压测。 |
| B2 外观与会话 | 在测试配置副本中并发保存侧栏和外观偏好，重启核对。读取未读和最近消息详情、联系人与好友唤醒设置。 | 非本次修改的字段保留，未读优先级正确，联系人去重，自己和主人不会错误进入候选列表。 |
| B3 旧格式 | 在副本中导入脱敏 JSON、CSV、制表符词条，核对重复项、覆盖开关和分组范围。验证跑团连写、中文别名与普通英文词。 | 词条不跨组，旧指令仍可识别，普通英文词不误触。 |
| B4 更新和回滚 | 仅在断开真实外部投递的独立插件与数据工作副本中检查更新暂存、拒绝覆盖、模拟失败后的清理及重试。 | 原目录不受影响，临时文件无残留，旧包可恢复，锁释放。没有独立环境就标记待测。 |
| B5 其他通道 | 按实际启用情况核验微信、语音、图片、桌宠、扩展和角色预览。外发仅限明确授权的测试对象。 | 预览不落盘，角色与音色保持，重启后可正常使用。不具备条件的通道逐项列出。 |

## 4. 结果与回退

遇到版本不符、数据丢失、授权异常、误投、重复投递、非主动取消或可复现空回复，停止相关操作，保留脱敏时间线。缺少条件写“待测”，不计为通过。A 项全部通过且无阻断问题后才能给出核心链路通过结论，B 项欠测要单列。

```text
桌面版本 / Node 版本 / 核对脚本退出码 / 桥接指纹 / 是否完整重启
项目编号 | 第一次 | 第二次 | 首次响应和总耗时 | 实收次数 | 脱敏证据
失败时序及复现步骤
未测项目与原因
结论（通过 / 有条件通过 / 阻断）
```

不要回传令牌、完整日志、用户 ID、真实聊天内容、数据库或备份。不要自动回滚。必要时先停止桥接并完全退出宿主，另备份最新数据，按本机备份目录的 README.md 恢复。仅回退代码时保留验收期间新增数据。

备份目录为 `C:\Users\heish\AppData\Local\HakimiPara-Backups\pre-77-20261229-124054`。
