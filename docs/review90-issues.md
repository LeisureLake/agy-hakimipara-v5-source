# 第 90 轮 · 社区 Issue 投稿独立复核

2026-12-29 通过 GitHub API 读取 5 项开放投稿和作者的附件索引。仅在独立临时目录读取公开 ZIP，检查 SHA-256、长度、清单、压缩包 CRC 及关键实现。未解压到工作区、导入、运行或安装投稿，未代作者确认权限，未发布、关闭或回复。待审核的条目不纳入 BETA。

## 附件核对

| Issue | 清单 ID 与实际版本 | 文件数 / 字节 | 公示摘要及判断 |
| --- | --- | ---: | --- |
| [#372](https://github.com/LeisureLake/agy-hakimipara/issues/372) | wisdom-graph 2.0.0 | 4 / 63,239 | 一致，暂缓。需补齐记忆权限隔离 |
| [#361](https://github.com/LeisureLake/agy-hakimipara/issues/361) | hachioji-vocal-studio 3.2.1 | 16 / 111,761 | 不一致。公示 43 个文件、312,684 字节，要求作者核正包及清单 |
| [#348](https://github.com/LeisureLake/agy-hakimipara/issues/348) | hakimi-chess-club 1.4.3 | 6 / 64,859 | 不一致。标题和审查表写 1.4.0、65,631 字节，附件已是 1.4.3 |
| [#345](https://github.com/LeisureLake/agy-hakimipara/issues/345) | hakimi-chess-club 1.4.0 | 6 / 58,857 | 不一致。公示 59,498 字节，需和 #348 合并核对版本 |
| [#322](https://github.com/LeisureLake/agy-hakimipara/issues/322) | local-ncm-sense 1.2.0 | 6 / 28,789 | 一致，待 Windows 及隐私复验 |

5 包的 extension.json 均声明 API 1，均可读取且 CRC 通过。摘要不匹配只能说明本次下载的字节与投稿描述不同，重新压缩也可能导致变化。投稿者应提供最终制品、对应源码与重算后的哈希。

## 复核依据和准入条件

- **#372** · 声明 filesystem。index.mjs 第 525、1033、1048–1073、1183–1220 行显示，主人笔记进入私有索引，查询及唤醒使用会话字符串判断私聊，私聊下可见性条件变为 `1=1`。两条候选查询均缺少当前群及身份范围筛选。重建和扣分仅在 isOwner 显式为 false 时拒绝。应使用宿主认证的主人私聊身份，普通好友、跨群、跨机器人和跨角色分别限定数据范围，身份缺失时拒绝。意图查询与兜底查询均需合成隔离测试，验证未授权内容不会进入提示词和命令输出。
- **#361** · 声明 process、filesystem、network、onebot。附件在单层目录内。index.mjs 第 166–169 行启动子进程并传入投递凭据，src/onebot-http.mjs 第 65–81、501–595 行有回环限制及群私聊投递。重交后需核对进程退出与环境清理、外部模型下载授权、投递对象及失败重试。人工审核前不使用真实音频和账号。
- **#345 / #348** · 同作者、同插件、两版附件，按同一产品的两次提交跟踪。声明 process、filesystem、network、onebot、external-mcp。两版 cat-resident-worker.mjs 第 156–157 / 169–170 行中，未提供开关时主人记忆共享按开启处理，好友在场另有降级。需改为显式选择加入，检查观众、好友加入、房间变更、撤权期间不向对局带入私聊内容，战报回写和日志也需限定范围。作者确认最终版本前保留两条记录。
- **#322** · 声明 process、network、filesystem。index.mjs 第 556–561 行对非群会话只在 isOwnerSession 显式为 false 时返回，需明确未知身份或外部通道是否会进入此路径。ncm-detector.mjs 第 122、632、690 行涉及窗口标题解析和外部歌曲查询。建议仅允许经过认证的主人，群功能单独授权。复验非音乐窗口标题不外发、停止或卸载时清理轮询、无播放器和多播放器切换。未查询任何真实播放记录。

## 附件 SHA-256 实测

```text
372  bd4ae869906076e4b453127bb82695fde123dda895fe74d45d9fb097cc4e9beb
361  6063463490f54548f6674aca859b00f132f796e56387ffc17cebe3d538195e19
348  7a6ce3c5dca6dd0a3997286a0971ab93809ff65a8513324e40df897f314bda14
345  45647b6275c92f490e5b254f0831645bf159985d128ec5570305ebf1575a5e04
322  bb24d0799d087d9dc71c19b977034340a9f70887b74dceadcf0e47fdaecbb300
```
