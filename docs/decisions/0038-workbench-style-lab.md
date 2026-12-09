# 工作台 UI 方向演示与后续选型

- 状态　新一轮 UI 视觉实现调整中；当前三版尚未通过用户评审，组件库和正式视觉系统未定
- 日期　2026-12-09

## 历史背景

工作台包含资料导航、富文本编辑、AI 会话和交互原型，需要长期统一基础控件、面板操作和视觉规则。初始实验在同场景下比较 Mantine、Ant Design 与 Radix Themes，但三套方案共享大部分布局和 CSS，主要展示组件库控件差异。用户实际评审后确认这些页面不能代表完整视觉方向，不能据此决定正式视觉或组件库。

## 历史实验

- 在 `apps/workbench-style-lab` 建立独立 React/Vite 演示应用，通过 `pnpm style-lab` 启动。开发服务器固定监听 `127.0.0.1:57406` 并启用 `strictPort`。自动化验证可通过 Vite 参数使用 `127.0.0.1:57407`。
- 三个方案共享同一组中文虚构项目、需求文档、会话和订单原型，以及相同的业务状态和操作。各方案使用真实组件库的输入、按钮、选择、菜单、弹窗、提示和面板分隔能力。演示内的 `UiKit` 只适配这组比较场景所需的组件接口。
- Mantine 方案使用 `@mantine/core`、`@mantine/hooks`、`@mantine/tiptap` `9.9.0`，验证轻量阅读与集成编辑工具栏。Ant Design 方案使用 `antd` `6.7.3` 和 `@ant-design/x` `2.10.0`，验证紧凑工作台与聊天组件。Radix 方案使用 `@radix-ui/themes` `3.3.0`，结合 `react-resizable-panels` `4.27.0` 验证克制的编辑界面与组合成本。版本以 `pnpm-lock.yaml` 为准。[Mantine](https://mantine.dev/) · [Ant Design](https://ant.design/) · [Ant Design X](https://x.ant.design/) · [Radix Themes](https://www.radix-ui.com/themes/docs/overview/getting-started) · [React Resizable Panels](https://github.com/bvaughn/react-resizable-panels)
- 演示沿用 React `19.2.8`、Tiptap `3.35.2` 和 Lucide `0.468.0`。Tiptap 管理正文编辑、选区和撤销历史，各方案采用组件库提供的控件表达编辑操作。
- 保存、回复、连接状态和订单操作使用页面内存中的模拟数据，刷新后恢复初始内容。文档内容在该演示中以编辑器 HTML 状态比较，不产生正式工作台数据或持久化格式。
- 上述 `apps/workbench-style-lab` 和 `pnpm style-lab` 仍可用于查看原始控件库实验，但不构成完整视觉方向，不应据此推断用户已选定风格或正式组件库。

## 后续评审口径

- 此记录中的“清读 / 工作间 / 留白”是被用户否决的页面方案，禁止继续作为候选、改名复用或仅做颜色/间距微调后重新评审。
- 后续设计先建立当前工作台基线、检查真实设计参考和开源实现方法，再依据真实业务内容、现有组件和可测量的布局约束形成比较材料。步骤和证据要求见[工作台 UI 实现与复核流程](../workbench-visual-workflow.md)。
- 用户要求直接提供可比较的完整 UI Demo。当前反馈明确指出目标是调整 UI，不是布局，并认为现有三版质量不合格。因此，当前版本不能标记为已交付评审或要求用户从中选择。后续在固定已确认的工作区布局和信息架构的前提下，改进视觉系统、字体层级、颜色、组件外观、交互细节和状态呈现。
- 视觉方向和组件库仍是分开的决策。此 ADR 不确认工作台最终视觉风格或第三方组件库。
- 选型前工作台继续复用 `packages/ui` 和已有工作台组件。共享边界见[基础表单控件决策](./0035-shared-ui-primitives.md)，Markdown 编辑保存规则见[富文档编辑决策](./0037-workbench-rich-document-editor.md)。

## 新一轮 UI 方向演示

上一轮 Demo 只调整文档、会话与原型面板的位置，没有提供足以比较的 UI 差异，用户已指出这不符合需求。`review`、`document`、`dock` 不再作为当前候选。新一轮 Demo 固定工作区关系、几何比例、业务内容和交互，在同一页面通过 `/?style=editorial`、`/?style=console` 和 `/?style=studio` 比较三种组件表达。

| 候选 | 设计依据 | 映射到工作台的可见表现 |
| --- | --- | --- |
| 文档纸面（`editorial`） | Notion 文档阅读表面的内容优先层级，参考 [Notion 产品页](https://www.notion.so/product) | 编辑区形成独立纸面，正文窄栏利于连续阅读；工具栏按操作分组，标题、正文、表格和引用建立排版层次。借鉴阅读表面，不复制 Notion 产品布局。 |
| 深林工作台（`console`） | DSH 的 Everforest Soft 低饱和调色与语义状态层级，源码入口为 [DeepSeek Harness 仓库](https://github.com/deepseek-ai/deepseek-harness) | 侧栏、面板和编辑器使用不同表面层次；文档工具的 hover/active、保存和异常状态使用语义对比；原型保留可辨识的嵌入预览表面。借鉴 Token 和状态分层，不直接复制依赖 DSH DOM 的皮肤 CSS。 |
| 蓝图界面（`studio`） | DSH EVA-00 技术图纸的精确结构线与蓝色定位轨道，源码入口为 [DeepSeek Harness 仓库](https://github.com/deepseek-ai/deepseek-harness) | 文档列表以选中轨道定位，面板标题、元信息、表格和设备预览以边界与对齐线表达结构，会话保持轻量文本流。借鉴结构表达，不复用 DSH 私有选择器或 EVA 角色素材。 |

组件差异落在演示已有的语义节点：`.project-sidebar` 与 `.document-link[aria-pressed="true"]` 表达导航及选中态；`.pane-heading`、`.document-meta` 与 `.save-actions` 表达面板标题、文档状态和保存动作；`.lab-rich-editor`、`.mantine-RichTextEditor-controls-group`、`.mantine-RichTextEditor-control` 与 `.tiptap` 表达工具和正文；`.message`、`.composer` 表达会话；`.prototype-controls`、`.prototype-canvas` 与 `.checkout-preview` 表达原型控制与预览。这些基于现有 React/Mantine/Tiptap 组件的工作台 CSS 类，不要求依赖第三方皮肤的内部 DOM 类。

三版固定区域关系和比例：项目资料在左；文档与会话位于中间上下区域；原型位于右侧；比例分别为 `18/82`、`64/36` 和 `66/34`。文档、会话及原型数据相同，正文编辑与保存、发送会话、切换优惠状态、折叠面板和拖动分隔线行为一致。可按[工作台 UI 实现与复核流程](../workbench-visual-workflow.md#可复现的比较方法)在 Ego 使用同一视口、初始状态和动作顺序逐项比较，记录截图与具体观察。

候选名称和方向均尚未获用户批准。此次 Demo 不确认组件库、正式视觉系统或生产迁移方案。演示继续复用现有 Mantine、Tiptap 及业务交互；保存、会话和订单仍是页面内存中的模拟行为。DSH 源码可用于参考 Token、皮肤边界和状态组织方式，但其样式依赖 DSH 自己的页面结构，不能直接作为本工作台皮肤或组件库使用。

## 适用范围

本决策记录保留早期组件库实验和被否决布局候选的来源与限制，并记录当前 UI 方向 Demo 的评审边界。用户选择、正式组件库决策和迁移范围，以后续评审结果及相应的新 ADR 为准。
