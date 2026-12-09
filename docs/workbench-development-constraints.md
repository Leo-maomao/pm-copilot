# 工作台开发约束草案

本文覆盖工作台的资料导航、文档、会话与原型预览。平台范围与组件复用原则已确认，正式组件库和视觉 Token 等待用户体验演示后选择。产品目标、当前能力和技术边界分别见对应文档。[产品决策](./workbench-product.md) · [试用说明](./workbench.md) · [组件库选型实验](./decisions/0038-workbench-style-lab.md)

## 平台与布局

- 工作台面向桌面 Web，验证当前稳定版 Chrome、Edge。设计与开发围绕键盘、鼠标和桌面多面板创作展开。
- 业务原型按项目需要表达 Web、手机和平板等目标设备，设备视口属于业务原型能力。
- 保持资料、文档、会话、原型的工作关系。分隔线、折叠与恢复入口清晰可见，文档、会话和原型拥有独立滚动区域。AI 更新正文时保留用户阅读位置和当前焦点。

## 成熟组件优先与复用

- 新增界面前，先查现有组件、业务组合、组件库官方组件和已采用扩展，记录实际缺口再实施。
- 按钮、输入、选择、菜单、弹窗、提示、面板拖动等通用交互优先采用选定组件体系。焦点管理、键盘导航、浮层定位、滚动锁定和拖动机制交给成熟库维护。
- 自有代码负责业务规则、数据流、业务组件组合和布局。提取被实际复用的业务组件，适配层保持业务语义清晰，避免重复维护组件库已有的交互与状态体系。
- 同一交互区域使用一致的基础组件体系。新增库先核对现有体系的能力、维护状态、许可证、React/Tiptap 兼容范围及主题覆盖方式，依照仓库规则记录依赖决策。
- 应用内的业务组件就近维护。跨应用 React 基础控件沿用 `packages/ui` 的现有边界，框架无关的领域逻辑进入 `packages/core`。提取跨包接口时保留已有调用行为并补充决策记录。
- 用户选定后，一次迁移工作台内相应的通用自有控件，删除被替代实现并统一交互入口。现有 ADR 0035 允许应用维护独立下拉菜单，迁移时应明确更新其适用范围。[现有共享控件决策](./decisions/0035-shared-ui-primitives.md)

## 用实际页面选择视觉方向

三个演示采用同一份中文内容、相同信息结构和业务状态，默认浅色。比较时同时查看正文、侧栏、会话、原型、下拉与弹窗，体验编辑、保存、长内容、面板拖动与折叠恢复。

| 候选 | 演示方向 | 维护时需要核对的内容 |
| --- | --- | --- |
| Mantine | 轻量阅读，清楚的正文层级 | 官方 RichTextEditor 与 Splitter 的覆盖范围、主题 Token 和中文密度 |
| Ant Design + Ant Design X | 紧凑专业，明确的操作与状态 | compact 算法、中文本地化、Splitter 与 Bubble 的组合效果 |
| Radix Themes | 克制编辑，较少的视觉装饰 | Themes 基础控件与 Tiptap、面板库之间的组合和样式维护量 |

官方组件示例与主题能力作为选型依据，实际项目中的兼容性以安装版本、类型检查和浏览器验证为准。[Mantine 编辑器](https://mantine.dev/x/tiptap/) · [Mantine 面板](https://mantine.dev/core/splitter/) · [Mantine 示例](https://ui.mantine.dev/) · [Ant Design 面板](https://ant.design/components/splitter-cn) · [Ant Design 主题](https://ant.design/docs/react/customize-theme-cn) · [Ant Design X 示例](https://x.ant.design/docs/playground/ultramodern-cn) · [Radix Playground](https://www.radix-ui.com/themes/playground) · [Radix 主题](https://www.radix-ui.com/themes/docs/theme/overview)

选型后补齐项目级 Token 表和组件映射，至少包含字体、正文行高、字号层级、间距、面板边界、圆角、主色、文本色、选中、悬停、禁用、错误及键盘焦点。使用具名 Token 与组件变体表达这些规则，页面中的个别数值应有具体布局原因。

## AI 前端设计方法的取用

这些开源来源提供可借鉴的方法。调研与演示采用其工作方式，技能安装由独立任务管理。

| 来源 | 适用方法 | 项目内的适用范围 |
| --- | --- | --- |
| Oil UI | 同一 brief 生成可辨别的方向，真实浏览器评审 | 用于选型比较。已有产品改造与设计治理部分包含 Pro 内容，公开案例和作者测试结果按来源背景理解。[仓库](https://github.com/oil-oil/oil-ui) · [案例](https://ui.oiloil.org/works/ledgerpulse/) |
| Impeccable | critique、audit、extract、polish，按使用场景调整密度 | 借鉴操作型产品的可扫描性、一致性和阅读模式。安装流程中的二进制、hooks 和遥测选项需另行核对。[仓库](https://github.com/pbakaus/impeccable) |
| UI Skills | 成熟可访问基础组件，具体样例提取视觉规则 | 采用焦点与键盘交互、组件体系一致性的原则。Tailwind、cn 和动画库偏好按当前仓库技术栈筛选。[baseline-ui](https://github.com/ibelick/skills/blob/main/skills/baseline-ui/SKILL.md) · [extract-taste](https://github.com/ibelick/skills/blob/main/skills/extract-taste/SKILL.md) |
| UI UX Pro Max | 搜索产品、风格、字体、配色和 UX 规则 | 用于拓宽候选，中文混排与实际观感通过同场景演示确认。[仓库](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill) |
| Anthropic frontend-design | 明确方向、实现后检查实际渲染 | 按桌面编辑工作台的目标筛选版式、字体和动效建议。[技能](https://github.com/anthropics/skills/blob/main/skills/frontend-design/SKILL.md) |
| Vercel agent-skills | React 性能与 Web 界面工程检查 | 用于实现质量，Next.js 与 RSC 条目按 React/Vite 的实际架构筛选。[仓库](https://github.com/vercel-labs/agent-skills) |

## 验收与回归

- 在 `1440 × 900` 和 `1280 × 800` 桌面视口检查中文长标题、长文档、空列表、长会话和多行输入，确认可读性与关键操作可达。
- 用真实浏览器检查菜单、弹窗与提示，覆盖 Tab 焦点、键盘选择、Esc 关闭、关闭后的焦点恢复、禁用状态及可访问名称。
- 检查面板拖动、最小尺寸、独立滚动、折叠恢复和全屏恢复。页面尺寸变化后应仍能找到当前文档和恢复入口。
- 编辑器验证中文输入法、选区、粘贴、标题、列表、表格、撤销与重做。正式工作台保存还需覆盖旧 Markdown、仅打开文档、保存冲突、失败保留草稿以及不支持内容的原文保护。[富文本保存决策](./decisions/0037-workbench-rich-document-editor.md)
- 风险较低的视觉调整检查受影响状态，涉及编辑、保存、异步会话或面板状态的改动补充对应回归。真实 AI、飞书、Git 与文件写入分别以实际接入结果验收，演示使用模拟数据时在页面和交付说明中标明。
- 交付前执行 `pnpm check`、`pnpm test`、`pnpm build`。工作台功能变动保留并运行相应 Playwright 回归，记录浏览器、覆盖状态及无法完成的验证。

## 启动与选择

在仓库根目录执行 `pnpm style-lab`，打开 `http://127.0.0.1:57406`。通过方案切换体验三个组件库，比较默认状态及实际交互。所有样例内容为虚构，保存、会话、连接和订单使用内存模拟，刷新重置。

用户选择后记录组件库、密度与视觉 Token，补齐正式迁移决策和验收范围，再据此迁移工作台的通用控件。
