# 工作台 UI 方向演示与后续选型

- 状态　`console` 方向进行 DSH 源码移植验证，正式视觉和组件库待用户评审
- 日期　2026-12-09

## 历史背景

工作台包含资料导航、富文本编辑、AI 会话和交互原型，需要长期统一基础控件、面板操作和视觉规则。初始实验在同场景下比较 Mantine、Ant Design 与 Radix Themes，但三套方案共享大部分布局和 CSS，主要展示组件库控件差异。用户实际评审后确认这些页面不能代表完整视觉方向，不能据此决定正式视觉或组件库。

## 历史实验

- 在 `apps/workbench-style-lab` 建立独立 React/Vite 演示应用，通过 `pnpm style-lab` 启动。开发服务器固定监听 `127.0.0.1:57406` 并启用 `strictPort`。自动化验证可通过 Vite 参数使用 `127.0.0.1:57407`。
- 三个方案共享同一组中文虚构项目、需求文档、会话和订单原型，以及相同的业务状态和操作。各方案使用真实组件库的输入、按钮、选择、菜单、弹窗、提示和面板分隔能力。演示内的 `UiKit` 只适配这组比较场景所需的组件接口。
- Mantine 方案使用 `@mantine/core`、`@mantine/hooks`、`@mantine/tiptap` `9.9.0`，验证轻量阅读与集成编辑工具栏。Ant Design 方案使用 `antd` `6.7.3` 和 `@ant-design/x` `2.10.0`，验证紧凑工作台与聊天组件。Radix 方案使用 `@radix-ui/themes` `3.3.0`，结合 `react-resizable-panels` `4.27.0` 验证克制的编辑界面与组合成本。版本以 `pnpm-lock.yaml` 为准。[Mantine](https://mantine.dev/) · [Ant Design](https://ant.design/) · [Ant Design X](https://x.ant.design/) · [Radix Themes](https://www.radix-ui.com/themes/docs/overview/getting-started) · [React Resizable Panels](https://github.com/bvaughn/react-resizable-panels)
- 演示沿用 React `19.2.8`、Tiptap `3.35.2` 和 Lucide `0.468.0`。Tiptap 管理正文编辑、选区和撤销历史，各方案采用组件库提供的控件表达编辑操作。
- 保存、回复、连接状态和订单操作使用页面内存中的模拟数据，刷新后恢复初始内容。文档内容在该演示中以编辑器 HTML 状态比较，不产生正式工作台数据或持久化格式。
- 原始控件库实验保留为选型历史。`apps/workbench-style-lab` 和 `pnpm style-lab` 当前用于下列视觉方向演示。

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
| 文档纸面（`editorial`） | Notion 文档阅读表面的内容优先层级，参考 [Notion 产品页](https://www.notion.so/product) | 编辑区形成独立纸面，正文窄栏利于连续阅读。编辑器会从 Tiptap 标题生成“本文结构”目录，点击可定位正文标题。借鉴阅读表面，不复制 Notion 产品布局。 |
| 深林工作台（`console`） | 移植官方 DSH 的消息气泡与社区 Everforest Dark Soft 皮肤的部分源码。来源及适配范围见下节。 | 用户消息用右对齐的反色气泡呈现，助手回复保留在会话画布上。侧栏选中项与气泡共享强调色，正文标题、引用和表格采用皮肤的内容层次。 |
| 蓝图界面（`studio`） | 现有 Demo 中以结构线和位置标示表达的蓝图方向。 | 富文本编辑工具带分为标题、文字、段落、插入和历史五组，每组有可见标签和语义名称，编辑动作由同一 Tiptap 实例执行。 |

各方向复用同一工作区、业务数据和操作。文档纸面从现有 Tiptap 正文提取标题并提供章节导航，深林工作台为同一会话数据组合消息气泡，蓝图界面为同一编辑动作提供分类工具带。

三版固定区域关系：项目资料在左，文档与会话位于中间上下区域，原型位于右侧。`editorial` 和 `studio` 保留原演示的 `18/82`、`64/36`、`66/34` 面板比例；`console` 使用 DSH AppFrame 的 `280px` 默认资料侧栏和按工作区宽度计算的右栏，文档/会话主栏最小宽度为 `320px`。文档、会话及原型数据相同，正文编辑与保存、发送会话、切换优惠状态、折叠面板和拖动分隔线行为一致。可按[工作台 UI 实现与复核流程](../workbench-visual-workflow.md#可复现的比较方法)在 Ego 使用同一视口、初始状态和动作顺序逐项比较，记录截图与具体观察。

演示采用现有 Mantine、Tiptap 及业务交互。保存、会话和订单使用页面内存中的模拟数据。组件库、正式视觉系统和生产迁移范围待用户评审。

### DSH 源码移植范围

用户提供官方仓库和社区皮肤市场后，`console` 方向从自定义深色样式调整为基于 DSH 及 Everforest 的源码适配。适配集中于独立演示应用的消息组件与呈现样式。皮肤市场用于定位社区包，移植固定到社区包的源码版本。 [DSH 皮肤市场](https://github.com/kingOfSoySauce/dsh-skin-market)

| 固定来源 | 对应上游文件 | Demo 中的适配 |
| --- | --- | --- |
| DeepSeek Harness `da0d9842537f4ce472691d53ad9467eaa5a0b0a8` | `packages/client/ui-layout/src/client/AppFrame.tsx` / `.module.css`，`packages/client/ui-primitives/src/client/UserMessageBubble.tsx` / `.module.css`，`packages/client/ui-conversation/src/client/skeleton/InputBar.module.css` | 三栏工作区改用 DSH AppFrame 的真实结构、分栏几何和键盘/指针调整行为，需求编辑器与会话组合进主栏，订单原型作为右栏。用户消息气泡作为可复用组件接入会话面板。Composer 沿用官方输入卡片的浮起表面、24px 圆角、输入区和底部左右分组工具行，仅复用可迁移视觉结构。官方 Composer 的 Lexical 与会话运行时不引入，演示继续使用 Mantine 输入及现有发送状态。 [官方 AppFrame 与输入栏源码](https://github.com/deepseek-ai/deepseek-harness/tree/da0d9842537f4ce472691d53ad9467eaa5a0b0a8/packages/client/ui-layout/src/client) |
| FormalistBlue `dsh-everforest` `1.7.3`，`d9a68d8971ba7311d3e9364d50695ded3a6b5020` | `src/palette.js`、`src/tokens.js` | 采用 Dark Soft 色阶，通过语义 Token 接入表面、文字、边界、控件和状态。 [皮肤源码](https://github.com/FormalistBlue/dsh-everforest/tree/d9a68d8971ba7311d3e9364d50695ded3a6b5020/src) |
| 同一 Everforest 版本 | `src/active-session.js`、`src/chat-bubble.js`、`src/color-mode.js` | 将当前会话行的选中样式映射到资料导航，将深色反色气泡映射到用户消息，将 Markdown 标题、引用和表格的内容层次映射到 Tiptap 正文。 |

皮肤适配通过 Demo 自己的组件和样式作用域运行。DSH 宿主、插件注入、主题设置与偏好持久化属于上游功能，本次范围是 Demo 的界面呈现。版权、许可证与源码链接记录在 [第三方源码声明](../../apps/workbench-style-lab/THIRD_PARTY_NOTICES.md)。

## 适用范围

本决策记录保留早期组件库实验和被否决布局候选的来源与限制，并记录当前 UI 方向 Demo 的评审边界。用户选择、正式组件库决策和迁移范围，以后续评审结果及相应的新 ADR 为准。
