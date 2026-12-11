# 架构概览

仓库包含两个相互独立的本地产品：需求管理器与 AI 产品工作台。它们不共享业务数据目录或运行服务。

```text
plugins/pm-copilot -> packages/library -> Markdown 需求库
apps/manager-web -> services/local-server -> packages/library + packages/core
```

插件从目标项目读取代码与可选本地页面，正式输出只写入统一需求库。管理页只访问同源服务；服务提供集中索引、受控资产读取和编辑会话保护的写接口。`packages/core` 不依赖浏览器或文件系统。`requirements/` 不提交，不使用数据库、云同步或遥测。

索引在每次读取时从磁盘重建，读取会反映插件直接写入的文件。重建在内存中完成后一次性换入并串行执行，读取方获得完整快照。`POST /api/refresh` 提供等价的显式重建入口。响应携带递增 `snapshotVersion`，前端集中应用快照并忽略延迟到达的旧版本。性能测量见[管理器性能测量](./performance.md)。

`packages/library` 封装本机配置、库目录解析、跨进程写入锁和内容修订。管理器和 MCP 在锁内重新读取原始 Markdown、核对修订，使用 core 的共享校验及保真更新后原子替换。前端按需求保存当前标签页内存草稿，导航和刷新索引会保留编辑快照，保存成功或取消后清除。

服务固定监听 `0.0.0.0:57391` 供可信局域网阅读，常规运行不接受其他端口；测试进程才可使用隔离端口。写请求需要当前浏览器完成编辑口令解锁，解锁令牌持久保存在 Git 忽略的本机需求库中，公开接口不返回本机路径。

## AI 产品工作台

```text
apps/workbench-web ──同源 HTTP──> services/workbench-server
                                        │
                                        ├── packages/workbench-domain
                                        ├── 本机 workspace/ (Markdown + JSON + 附件)
                                        ├── 隔离 Codex CLI / 显式 Responses 网关
                                        ├── 飞书 REST（显式配置、用户触发）
                                        └── 受限 Git 同步（显式配置、用户触发）

浏览器原型预览 <──同源受限渲染── services/workbench-server
```

`apps/workbench-web` 是仅面向桌面浏览器的 React/Vite 前端。它只调用同源工作台服务；不直接读取工作台文件、不直连模型或飞书/Git 服务。界面按产品决策组合项目资料、文档、停靠会话和原型预览，文档与原型独立滚动并可调整或折叠。会话输入停靠在底部，发送消息以一次性气泡动效离开输入框，最新回复以可点击破碎的玻璃气泡落入正文两侧；完整消息仍保存在本机会话存储中，不在界面展开消息列表。业务原型可包含多个目标设备视口，该能力不改变工作台自身的桌面 Web 运行范围。

`services/workbench-server` 绑定 loopback 地址，负责本机 HTTP、请求来源校验、工作区持久化、任务调度以及显式配置的集成。数据根目录由 `PM_WORKBENCH_HOME` 覆盖，默认位于 `~/.local/share/pm-copilot-workbench`。在一个工作区内使用单进程写入队列和可恢复写入日志；跨项目模型任务可并行。项目、原型和集成映射存 JSON，文档正文及跨机同步资料使用 Markdown，附件按内容摘要命名；本机会话和 UI 偏好单独保存且不参与 Git 同步。用户手动截图由无同源权限的预览 iframe 在自身 DOM 内栅格化，并作为项目附件上传；AI 配图与发布流程仍由服务端受限渲染器重放，服务端截图也作为客户端栅格化失败时的回退。两种方式都不读取桌面屏幕。

`packages/workbench-domain` 提供 Web 与服务端共用的框架无关领域类型及纯规则，例如首行标题识别。领域包不依赖浏览器、React、Node 文件系统或外部服务。跨工作台 Web/服务端的共享数据契约和纯业务规则放这里；只有确实需要被其他应用共同使用的 React 基础控件才进入 `packages/ui`。

原型通过服务端受限渲染器输出到无同源权限的 sandbox iframe。Markdown、粘贴内容、模型输出、公开仓库片段和原型字段均视为不可信输入，不能执行生成代码，也不能开放任意本机文件、远程服务或网络访问。

会话运行时通过独立 Codex CLI app-server 的 stdio RPC 接入显式配置的 Responses 网关。运行时只获得应用提供的上下文，不获得通用命令、文件或网络工具。飞书和 Git 能力分别由工作台服务端受限适配器承载，并按其 ADR 规定验证资源归属、私有状态、数据范围和用户触发边界。

工作台当前的产品行为和试用限制见[产品决策](./workbench-product.md)与[工作台试用](./workbench.md)。AI 的开发前/交付检查、代码边界、复用、UI/交互和验证要求见[工作台开发约束](./workbench-development-constraints.md)。

## Codex + 飞书原生工作台

```text
Codex 对话
└── plugins/feishu-workbench (stdio MCP)
        │
        ├── packages/feishu-workbench → 飞书 Docx / Drive / Bitable OpenAPI
        └── 飞书原生文档 + 多维表格 + 云盘
```

飞书原生工作台不在本机运行常驻 H5 或 AI 服务。Codex 负责对话和生成，插件只把明确确认的结果写回飞书。需求正文保存在飞书文档，项目索引、段落检索、原型版本和同步回执保存在多维表格，原型 HTML 和截图保存在云盘。插件令牌保存在本机用户配置中，不进入仓库；默认只在用户要求同步时执行外部写入。

入口形态是多维表格应用模式（`总览` + 每个项目一页），不是文档里的 HTML 面板。数据模型、插件边界和原型/block 写入决策见 [ADR 0043](./decisions/0043-feishu-native-workspace-data.md)、[ADR 0044](./decisions/0044-codex-feishu-workbench-plugin.md) 和 [ADR 0045](./decisions/0045-feishu-prototype-and-block-write.md)；应用模式入口见 [ADR 0046](./decisions/0046-feishu-base-app-workbench-entry.md)，纯原生组件改版见 [ADR 0048](./decisions/0048-feishu-native-component-dashboard.md)，需求表冗余项目名见 [ADR 0049](./decisions/0049-feishu-document-project-name.md)。使用说明见[飞书原生工作台](./feishu-workbench.md)。
