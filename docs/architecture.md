# 架构概览

仓库只有一套产品：AI 产品工作台。

```text
apps/workbench-web ──同源 HTTP──> services/workbench-server
                                        │
                                        ├── packages/workbench-domain
                                        ├── 本机 workspace/ (Markdown + JSON + 附件)
                                        ├── 隔离 Codex CLI / 显式 Responses 网关
                                        └── 受限 Git 同步（显式配置、用户触发）

浏览器原型预览 <──同源受限渲染── services/workbench-server
```

旧需求管理器、统一需求库包与写库插件已删除，见[决策 0057](./decisions/0057-workbench-replaces-requirement-manager.md)；飞书发布已移除，见[决策 0056](./decisions/0056-remove-feishu-from-workbench.md)。旧需求库目录与旧配置已清理。

## AI 产品工作台

`apps/workbench-web` 是仅面向桌面浏览器的 React/Vite 前端。它只调用同源工作台服务；不直接读取工作台文件、不直连模型或 Git 服务。界面按产品决策组合项目资料、文档、停靠会话和原型预览，文档与原型独立滚动并可调整或折叠。会话输入停靠在底部，发送消息以一次性气泡动效离开输入框，最新回复以可点击破碎的玻璃气泡落入正文两侧；完整消息仍保存在本机会话存储中，不在界面展开消息列表。业务原型可包含多个目标设备视口，该能力不改变工作台自身的桌面 Web 运行范围。

`services/workbench-server` 监听 `0.0.0.0:57402`，负责 HTTP、请求来源校验、工作区持久化、任务调度以及显式配置的集成。写权限按连接到达的本机地址判定：回环地址可编辑，其他地址只读，见[决策 0055](./decisions/0055-workbench-lan-read-only-sharing.md)。数据根目录由 `PM_WORKBENCH_HOME` 覆盖，默认位于 `~/.local/share/pm-copilot-workbench`。在一个工作区内使用单进程写入队列和可恢复写入日志；跨项目模型任务可并行。项目、原型和集成映射存 JSON，文档正文及跨机同步资料使用 Markdown，附件按内容摘要命名；本机会话和 UI 偏好单独保存且不参与 Git 同步。用户手动截图由无同源权限的预览 iframe 在自身 DOM 内栅格化，并作为项目附件上传；AI 配图仍由服务端受限渲染器重放，服务端截图也作为客户端栅格化失败时的回退。两种方式都不读取桌面屏幕。

`packages/workbench-domain` 提供 Web 与服务端共用的框架无关领域类型及纯规则，例如首行标题识别。领域包不依赖浏览器、React、Node 文件系统或外部服务。跨工作台 Web/服务端的共享数据契约和纯业务规则放这里；只有确实需要被其他应用共同使用的 React 基础控件才进入 `packages/ui`。

原型通过服务端受限渲染器输出到无同源权限的 sandbox iframe。Markdown、粘贴内容、模型输出、公开仓库片段和原型字段均视为不可信输入，不能执行生成代码，也不能开放任意本机文件、远程服务或网络访问。

会话运行时通过独立 Codex CLI app-server 的 stdio RPC 接入显式配置的 Responses 网关。运行时只获得应用提供的上下文，不获得通用命令、文件或网络工具。Git 能力由工作台服务端受限适配器承载，并按其 ADR 规定验证私有状态、数据范围和用户触发边界。局域网只读分享与需求 Skill 下载由同一服务承载，只读接口不下发会话、模型与机器配置。

工作台当前的产品行为和试用限制见[产品决策](./workbench-product.md)与[工作台试用](./workbench.md)。AI 的开发前/交付检查、代码边界、复用、UI/交互和验证要求见[工作台开发约束](./workbench-development-constraints.md)。
