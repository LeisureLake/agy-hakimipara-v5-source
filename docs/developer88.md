# 第 88 轮插件开发者中心验收

版本为本地 BETA 5.0.0-beta.1，SDK 5.0.0，默认示例 1.0.0，插件协议 api 1。新插件使用 extension.json 和 index.mjs 默认导出。旧加载器、配置路径及授权逻辑未改动。旧 index.js、单脚本沿用原有支持范围。没有按清单字段为未测插件发放兼容标识。

## 入口与操作

插件商店 → 开发我的插件。窄屏在“更多操作”，亦可从“源与开发”、全局搜索或“提交 MOD”中的投稿清单打开。开发面板按需加载，文档以文本展示。表单和检查内容留在本机。只有在用户请求时才启动一次性的浏览器 Worker，退出、取消、失败、超时或结束后释放。模板与 SDK 都可离线运行，完整包另附协议原文及 AI 提示词。开发需求仅写入完整包的 REQUEST.md。

- [原作者指南](../resources/docs/guides/EXTENSION_AUTHORING.md)、[快速开始](../resources/docs/guides/plugin-development/QUICKSTART.md)、[API 与示例](../resources/docs/guides/plugin-development/API.md)、[权限和生命周期](../resources/docs/guides/plugin-development/PERMISSIONS.md)、[迁移](../resources/docs/guides/plugin-development/MIGRATION.md)、[AI 指南](../resources/docs/guides/plugin-development/AI-DEVELOPMENT-GUIDE.md)、[投稿清单](../resources/docs/guides/plugin-development/SUBMIT.md)。
- 构建时由 src/developer-kit.ts 读取白名单文档、SDK、校验与归档模块，写入 public/views/market-developer.js 和 public/views/v5-developer-worker.js。发布目录无需读取私库。宿主、市场检查与 SDK 复用开发规范校验中的能力规则及版本格式，发布器和自检复用敏感模式。投稿仍独立检查。
- 项目只需 Node 24 自带的 npm，零第三方依赖。进入可信项目执行 npm ci --offline、npm run dev、npm test、npm run check、npm run build、npm run pack。生成 plugin.zip。不要把 SDK 或包含需求的工程作为投稿包。TS 构建采用 Node 可擦除类型，未内置完整 TypeScript 编译器。

## 合成测试

Windows x64、Node v24.23.0、Chromium 159.0.8154.6。浏览器对全部网络请求做本地拦截，市场请求模拟 503，Lite 配置为合成值。未访问生产存档、真实私聊、真实外部模型和远端投稿服务。

| 验收 | 命令及实测 | 范围 |
|---|---|---|
| 新旧插件与静态规则 | `node --test tools/audit-developer88.test.mjs`，7/7 | 两种语言分开解包，六条命令，TS 类型契约，实际本地安装与命令，配置重载、预检、禁用和卸载。坏包、错误语法、未声明网络、模拟密钥、超限、链接和超时 |
| 浏览器 | `python -X utf8 tools/verify-developer88.py`，2/2 | 1240 浅色、360 深色。重进、刷新、返回、搜索、剪贴板拒绝、需求转义、离线下载、Worker 取消、ZIP 与目录自检。报告只有规则、相对路径与修复建议，未执行含副作用的入口 |
| 发布模块测量 | `node tools/verify-maintenance.mts --details` | 开发者视图 99 分，Worker、规则、ZIP 模块各 100 分。源文件及产物无超长函数 |

在成品根目录以外复验时，将环境变量 HAKIMI_DEVELOPER_PACKAGE 设为成品根目录，再执行浏览器命令。默认目录为 .runtime-ts。浏览器产出保存在 .data/developer88 下的 developer-1240.png、developer-360.png 和 synthetic-report.json。预演与最终原测结果由总报告单列。

## 兼容性与摘要

以下 SHA-256 对应 .data/developer88 中固定合成请求“# 隔离环境”的测试样本。根据界面修改需求后完整包摘要会变化。

| 项目 | SHA-256 | 实测范围 |
|---|---|---|
| sdk-5.0.0-ts.zip | 4f7e919883e586f4f0b8806b3647e86bfbc6c62994d67aa8d79c71e76ce41c11 | 解包后独立运行 |
| sdk-5.0.0-js.zip | 8424db7b9688f14ab5b105dc553e1ab09b077bdba861e928935ec89ac65763b1 | 解包后独立运行 |
| template-5.0.0-ts.zip | 9d6f845033af65ad7c6c8edd3d9ab6454e488bc92fe691a374ab2cf9afeac859 | TS 模板 |
| template-5.0.0-js.zip | a1077ec6cd70192a896e8c136357c6af1b23beddc900a38d8e0f34d1446184fa | JS 模板 |
| hello-hakimi 1.0.0 | 99125c9bf49ea56473aedcc5068b137147f4c4548d1375f814ceb0202961c0ea | TS 和 JS 生成同一运行包。沙箱命令、禁用、重载、卸载通过，投稿仅预检，远端写入 0 |
| sing-cover 1.0.4 | ee8823c8e013886b2fd2a28a2f486d05df28580b3982c78b5b635505a9fa97d8 | 固定 Git 对象 0169d308a15d46ef653d45cd5d1766f4657e8663 的 extension.json 与 index.mjs 两文件测试 ZIP。实际沙箱加载、命令菜单、保存、重启和禁用通过。未启动歌唱服务 |
| 4.x 风格单文件 | 见合成测试源 | 老命令参数、配置、异常、消息钩子、禁用、重启通过。未验证全市场 |

## 限制与回退

浏览器自检为静态检查，未运行插件或语法编译，必须本机执行可信 CLI 复核语法。检测到敏感模式可能误报，也不保证识别所有变体。只支持常规 ZIP 的 Stored 和 Deflate。模拟场景验证当前指令不携带其他插件密码和无关会话字段，不能证明所有第三方实现都不访问系统资源。宿主进程隔离不能替代操作系统访问控制。真实调度投递、真实模型、全量第三方插件、其他平台和云端 CI 留待另验。

回退时可先移除开发入口、搜索与投稿链接，保留共享校验模块，已安装插件不受影响。完整回退需同步恢复构建、安装清单、市场检查和发布器引用，再删除新增模块。不要删除用户配置和插件目录。
