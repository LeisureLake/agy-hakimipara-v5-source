# 事件与示例

SDK 的 sdk.d.ts 只声明模板会用到的子集，完整 API 1 字段见 AUTHORING.md。按签名返回对象或 Promise。默认沙箱命令与普通钩子单次预算 3 秒，动作默认 10 秒。超时或异常可能触发熔断，不能假设回调一定重试。回调应尊重 signal，及时释放资源。全部例子默认不申请额外系统能力。

```js
commands: {
  '/hello-kit': ({ rawText, config }) =>
    rawText === '/hello-kit' ? { handled: true, reply: String(config.note) } : {}
}
```

命令匹配时才进入 commands。对象写法接收 command、rawText、字符串 args、本插件 config 与会话上下文。返回空对象继续处理。用户消息到达时 onMessage({text,sessionKey,config}) 可返回 {block:true,reply:'收到'}。唤醒前 onBeforeWake({recentUserText,config}) 可按主题返回 {extraPrompt:'公开提示'}，无关时返回 {}。禁止在提示中携带私人资料。

```js
hooks: { onTick: ({minuteKey}) => ({
  deliveries: [{target:'owner_private',text:'提醒 '+minuteKey}]
}) }
```

定时只在获准时执行。nowMs、minuteKey、config 不含目标账号。无效投递会被过滤。新作者先用完整包 examples.mjs 试跑，面板、媒体及模型示例都不访问真实服务。
