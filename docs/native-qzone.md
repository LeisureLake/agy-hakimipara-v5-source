# QQ 空间原生配图与发布前检查

## 行为边界

- `bridge/v5-companion-qzone.ts` 中的手动触发和定时任务共用发布流程。只读预检在准备文案前执行，等账号级去重锁后、生成配图前再次执行。手动触发可以跳过日程窗口，仍受发布间隔、每日上限和熔断限制。实际发送时由 `publishEmotion` 再做最终判断。
- `v5/qzone-actions.ts` 的 `evaluatePostLimits` 统一判断限额。`v5/qzone-ledger.ts` 的 `peekPostWindow` 只读取内存中的计数与状态。北京时间跨日只重算当天配额，保留跨日冷却。预检不写盘、不预占次数。重启沿用原账本，无需迁移。发布回执、失败重试和未知投递的去重规则不变。
- `v5/studio-fallback.ts` 在桌面原生生图时提示模型根据本轮已挂载的能力选择一个入口。有 `image-generator` 时使用 `invoke_subagent`，仅提供同步工具的旧客户端可用 `generate_image`。不通过试调用探测能力。CLI 沿用单独的原有提示与权限策略。
- 桌面执行器负责监听子代理回调。确认派发后如果文件还未出现，工作室在任务剩余时间内额外检查最多 2.5 秒。读取完成或退出前保留本轮临时参考图。仅接收当前会话目录内的新图片，不依赖模型回复的路径。取消时丢弃未交付输出，不触发图库回退。失败时日志只标明已观察到的生图通道或缺少调用记录。
- 动态配图失败仍按已有设置决定是否使用图库，关闭后不会自动塞入头像。原生通道均不可用的客户端仍可能无法生成配图。未增加绘图额度，未开启任何额外收费接口。

## 回归与维护

构建独立版后执行下列离线测试。使用临时目录、合成图片和模拟的桌面引擎与 Webhook。测试覆盖新旧客户端、异步落图、失效授权、错误路径、手动和定时触发、跨日计数及文案生成期间的并发发布。未在反馈者的客户端上联调。

```sh
node --test --test-concurrency=1 tools/review-native-qzone.test.mjs tools/review-qzone-studio-flow.test.mjs tools/audit-qzone111.test.mjs tools/audit-qzone128.test.mjs
```

原发布流程在每日上限和间隔不足两处调用 `getLedgerSummary`。两个拒绝分支现在共用一处，因此仅把 `tools/blocking94.tsv` 中 `checkPostLimits → getLedgerSummary` 的静态调用次数从 2 收紧到 1。新增预检没有同步写入路径。若再引入第二处调用，阻塞检查将失败。账本 705–709 的读写签名、位置及调用链保持一致。用 `profile-io86.mjs` 在新增原生配图测试和空间回归 101、111 中重新采样，更新这五处的构建摘要和合成记录，未改其他位置的预算。
