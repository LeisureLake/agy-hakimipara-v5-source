# 初次见面

适用于 HakimiPara API 1。向已启用插件发送 /hello-kit，返回欢迎语一次。普通消息无动作。控制台可修改欢迎语。无需附加权限。

作者使用 Node 24，自带 npm，项目无第三方依赖，首次安装也可离线。运行 npm ci --offline，然后按顺序执行 npm run dev、npm test、npm run check、npm run build、npm run pack。开发命令只重放合成事件一次。TS 使用 Node 的可擦除类型语法，构建不做类型检查。可在本机编辑器搭配 sdk.d.ts 检查。仅提交 plugin.zip，宿主只加载 ESM。

仅在确认源码可信后运行 dev 或 test。要检查陌生包，在自己的可信模板目录执行 npm run check -- ./candidate.zip，不要运行陌生包中的脚本。
