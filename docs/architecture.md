# 架构概览

仓库只有一套产品：AI 产品工作台。

```text
apps/workbench-web ──同源 HTTP──> services/workbench-server
                                        │
                                        ├── packages/workbench-domain
                                        ├── 本机 workspace/ (Markdown + JSON + 附件)
                                        └── 受限 Git 同步（显式配置、用户触发）

浏览器原型预览 <──同源受限渲染── services/workbench-server
```

## AI 产品工作台

`apps/workbench-web` 是仅面向桌面浏览器的 React/Vite 前端。它只调用同源工作台服务；不直接读取工作台文件或 Git 服务。界面按产品决策组合项目资料、文档编辑和原型预览，文档与原型独立滚动并可调整或折叠。文档支持直接排版编辑、自动保存和图片插入；工作台不内置会话或模型选择。业务原型可包含多个目标设备视口，该能力不改变工作台自身的桌面 Web 运行范围。

`services/workbench-server` 监听 `0.0.0.0:57402`，负责 HTTP、请求来源校验、工作区持久化和显式配置的集成。写权限按连接到达的本机地址判定：回环地址可编辑，其他地址只读，见[决策 0015](./decisions/0015-workbench-lan-read-only-sharing.md)。背景图等本机素材不进入仓库，见[本机配置](./local-config.md)。数据根目录由 `PM_WORKBENCH_HOME` 覆盖，默认位于 `~/.local/share/pm-copilot-workbench`。在一个工作区内使用单进程写入队列和可恢复写入日志。项目、原型和集成映射存 JSON，文档正文及跨机同步资料使用 Markdown，附件按内容摘要命名；UI 偏好单独保存且不参与 Git 同步。原型截图由无同源权限的预览 iframe 在自身 DOM 内栅格化，并作为项目附件上传；服务端受限渲染器仍提供截图回退。两种方式都不读取桌面屏幕。

`packages/workbench-domain` 提供 Web 与服务端共用的框架无关领域类型及纯规则，例如首行标题识别。领域包不依赖浏览器、React、Node 文件系统或外部服务。跨工作台 Web/服务端的共享数据契约和纯业务规则放这里；只有确实需要被其他应用共同使用的 React 基础控件才进入 `packages/ui`。

原型通过服务端受限渲染器输出到无同源权限的 sandbox iframe。Markdown、粘贴内容、公开仓库片段和原型字段均视为不可信输入，不能执行生成代码，也不能开放任意本机文件、远程服务或网络访问。

工作台不再内置会话运行时、模型目录或 Codex CLI 调用。用户可在 Codex 等 harness 中直接修改工作区文件；Git 能力由工作台服务端受限适配器承载，并按其 ADR 规定验证私有状态、数据范围和用户触发边界。局域网只读分享与需求 Skill 下载由同一服务承载，只读接口不下发机器配置。文档的默认原型路由保存在 `project.json`，HTML 原型路由由服务端在沙箱响应内桥接，不改变外部网络边界；本机写入 Skill 直接保存在仓库的 `.agents/skills/pm-copilot-author`，不经过服务端接口提供。

工作台当前的产品行为和试用限制见[产品决策](./workbench-product.md)与[工作台试用](./workbench.md)。AI 的开发前/交付检查、代码边界、复用、UI/交互和验证要求见[工作台开发约束](./workbench-development-constraints.md)。

同源 `/canvas` 是需求白板入口，使用同一套 Markdown、原型与授权。入口、视图偏好和兼容约定见 [ADR 0019](./decisions/0019-workbench-requirement-whiteboard.md)。
