# 工作台组件库同场景选型实验

- 状态　已接受，正式工作台组件库待选
- 日期　2026-12-09

## 背景

工作台包含资料导航、富文本编辑、AI 会话和交互原型，需要长期统一基础控件、面板操作和视觉规则。仅用“简洁、好看”描述目标，难以判断组件库的真实观感与维护成本。用户确认以同一场景比较三个成熟组件库，通过可操作页面选择正式方向。

## 决策

- 在 `apps/workbench-style-lab` 建立独立 React/Vite 演示应用，通过 `pnpm style-lab` 启动。开发服务器固定监听 `127.0.0.1:57406` 并启用 `strictPort`。自动化验证可通过 Vite 参数使用 `127.0.0.1:57407`。
- 三个方案共享同一组中文虚构项目、需求文档、会话和订单原型，以及相同的业务状态和操作。各方案使用真实组件库的输入、按钮、选择、菜单、弹窗、提示和面板分隔能力。演示内的 `UiKit` 只适配这组比较场景所需的组件接口。
- Mantine 方案使用 `@mantine/core`、`@mantine/hooks`、`@mantine/tiptap` `9.9.0`，验证轻量阅读与集成编辑工具栏。Ant Design 方案使用 `antd` `6.7.3` 和 `@ant-design/x` `2.10.0`，验证紧凑工作台与聊天组件。Radix 方案使用 `@radix-ui/themes` `3.3.0`，结合 `react-resizable-panels` `4.27.0` 验证克制的编辑界面与组合成本。版本以 `pnpm-lock.yaml` 为准。[Mantine](https://mantine.dev/) · [Ant Design](https://ant.design/) · [Ant Design X](https://x.ant.design/) · [Radix Themes](https://www.radix-ui.com/themes/docs/overview/getting-started) · [React Resizable Panels](https://github.com/bvaughn/react-resizable-panels)
- 演示沿用 React `19.2.8`、Tiptap `3.35.2` 和 Lucide `0.468.0`。Tiptap 管理正文编辑、选区和撤销历史，各方案采用组件库提供的控件表达编辑操作。
- 保存、回复、连接状态和订单操作使用页面内存中的模拟数据，刷新后恢复初始内容。文档内容在该演示中以编辑器 HTML 状态比较，不产生正式工作台数据或持久化格式。
- 正式组件库、色彩、字号、间距、圆角和界面密度在用户体验三个方案后确定。选定后的通用控件整体迁移单独实施，现行共享控件与富文本保存规则继续由既有决策管理。[共享基础控件](./0035-shared-ui-primitives.md) · [Markdown 富文本编辑](./0037-workbench-rich-document-editor.md)

## 后果

同一组业务内容能直接比较中文阅读、操作密度、组件状态和面板行为。实验应用承担三套组件库的临时依赖和构建成本，正式工作台的选型会收敛到一个主要组件体系。

根级构建纳入演示应用。交付同时执行仓库检查与真实浏览器验证，记录实际覆盖的屏幕尺寸、交互和模拟边界。长期开发约束以草案维护，待选型后补全最终组件映射、Token 和迁移验收。[工作台开发约束草案](../workbench-development-constraints.md)

## 本次验证边界

Chrome 自动化覆盖 `1440 × 900`、`1280 × 800`，包括正文编辑与取消、内存保存、文档进展隔离、菜单和弹窗关闭、焦点恢复、模拟会话、订单状态、备注、面板拖动与折叠恢复，以及组件库切换后的样式一致性。三个方向均提供真实浏览器截图。

本机未安装 Edge，中文输入法组合输入尚需人工验证。正式文件写入、真实 AI 回复与外部连接仍由正式工作台各自的验收范围管理。
