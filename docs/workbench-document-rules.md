# 工作台文档规则核对

核对的是工作台的创作与发布契约，不是给每类资料套同一份需求模板。

## 参考和边界

- DSH 最新公开预发布 [dsh-v0.2.3-alpha.4](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.2.3-alpha.4)（`da0d984`）的 [Markdown 文档面板](https://github.com/deepseek-ai/deepseek-harness/blob/da0d9842537f4ce472691d53ad9467eaa5a0b0a8/packages/client/ui-sidebar-documentpreview/README.zh.md)是只读预览，参考其固定路径栏、窄栏优先保留文件名与阅读位置；[Lexical 编辑器](https://github.com/deepseek-ai/deepseek-harness/blob/da0d9842537f4ce472691d53ad9467eaa5a0b0a8/.agents/notes/archived/architecture/2026-08-20-web-composer-lexical-editor.zh.md)属于会话输入框，不替换工作台的 Tiptap。
- 以常用文档交互为参考：直接编辑、正文工具、选区和块菜单，以及图片与表格操作；不引入在线协同、权限或存储。
- 工作台独立保存项目 Markdown、JSON 元数据及项目附件，见[架构说明](./architecture.md)。旧需求库规范与写库插件已移除（[决策 0057](./decisions/0057-workbench-replaces-requirement-manager.md)）。

## 工作台口径与核对点

| 规则 | 实现或验收方式 |
| --- | --- |
| 只有明确要求才写正式需求；一个需求一份完整文档，只改有影响的内容，规则、交互、异常、验收、图片应就近对应。 | 这是产品与创作规则；生成提示约束是否写和写什么，服务端校验数据形状，不硬性验证一套标题/编号模板。隔离示例只验证模拟流程，不证明模型恒定遵守文体。 |
| 分类是项目资料目录；文档标题、进展与优先级是元数据，不写入正文。 | 路径显示当前分类和文档名，分类从资料移动，标题可直接编辑或从侧栏改名；进展与优先级保留原数据，不增加标题栏控件。若历史正文首行已重复标题，只有可安全识别的标题随改名更新。 |
| 打开不写入；修改后自动保存，支持快捷保存；保存不能隐式创建会话或同步原型。 | 检查未保存、保存中、已保存、失败及重试；切换资料或项目后各自继续保存，侧栏改名和移动与正文共用保存顺序。修订冲突保留草稿且不覆盖；不支持无损保存的内容以只读呈现。 |
| 配图留在对应说明处。 | 手动截图跟随正文当前光标或选区末尾，不替换选中的文字；无光标时加在末尾，切换文档后不会误插到新文档。正文引用同项目附件，不自动刷新手动截图。AI 只在明确整理正式需求且能确定正文位置时插入受管配图，按 [ADR 0042](./decisions/0042-workbench-validated-preview-capture-and-figure-placements.md) 校验位置和原型场景。 |
| 「变更记录」仅记录实际发给同事的业务变化。 | 文档保存不写变更记录条目；需要记录时由产品经理直接写入正文。 |

完整浏览器复验需使用隔离项目和 Ego，按[开发约束](./workbench-development-constraints.md#测试与交付)区分本地功能、模拟外部集成与真实外部授权。
