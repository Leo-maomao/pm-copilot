# 从业务仓库把需求带进工作台

本文说明产品经理在业务仓库中写需求原稿后，怎样进入本机工作台并按当前白板标准呈现。规则和操作细节集中在仓库内的 [pm-copilot-author 读取与交接说明](../.agents/skills/pm-copilot-author/references/requirement-handoff.md)，这里给出使用方式和边界。

## 结论

工作台服务端不会读取或监听业务仓库，也不把工作台资料写回业务仓库。**导入由对应业务项目里的 Codex 会话或仓库内导入脚本完成**：本机安装的 `pm-copilot-author` Skill 附带确定性导入脚本，把业务仓库中的需求稿转成工作台项目 `docs/<id>.md`、`assets/` 与 `project.json` 元数据，并转换原型引用（状态绑定由正文中的每个 `prototype:` 行逐条核对）。导入后的白板直接读取这份 Markdown，不需要另写一套白板数据。

需要本机安装时，运行 `.agents/skills/pm-copilot-author/scripts/install-local-skill.sh`，把仓库内 Skill 复制到 `~/.codex/skills/pm-copilot-author` 和 `~/.agents/skills/pm-copilot-author`；仓库 Skill 更新后重新运行即可覆盖本机副本。

## 业务仓库需要准备什么

在业务仓库建一个需求目录（位置可按仓库惯例调整，推荐 `docs/requirements/<需求短标识>/`）：

```text
docs/requirements/<需求短标识>/
├── requirement.md   # 需求正文，按白板标准写
├── handoff.json     # 工作台文档属性：id、category、status、priority、默认原型入口
└── assets/          # 正文引用的图片
```

可直接拷贝[交接模板](../.agents/skills/pm-copilot-author/assets/requirement-handoff/)开始修改。

### 正文按当前白板标准命名

- 第一行 `# 标题`：用动词 + 对象写清需求目标，和工作台文档标题一致。
- `##` 一级主题：写功能域或动作（如 `发布快应用`、`使用快应用`、`管理快应用`）；`## 全局规范` 放最前面，只写共用规则。
- `###` 二级单元：写 `界面对象 / 具体状态`，如 `画布顶栏 / 分享入口`、`画布顶栏 / 发布下拉弹窗`。入口和它打开的弹窗拆成两个单元。
- 每个状态下面先放原型，再放 `#### 一、主题` 规则、有序事项和嵌套细则。状态没有原型时写清原因或标为待补，不编造画面。
- 纯逻辑改动或文字描述类需求（例如只有规则调整、没有界面变化）可以整篇不写原型和配图：白板直接把正文当规则卡片按内容分栏展示，不借用项目默认原型补画面。
- 原型占位写成 `[原型](prototype:surface=<端ID>&route=<内部路径>)`，导入时自动转换为工作台沙箱地址；固定图片写 `![说明](assets/<文件名>.png)`。

### 导入命令

把交接目录路径和产品稿交给业务仓库的 Codex 会话，说：

```text
把 docs/requirements/<需求短标识>/ 按 pm-copilot-author 规范导入工作台项目 <工作台项目ID>，按当前白板标准呈现，并给出 /canvas 链接。
```

也可以在业务仓库直接运行导入脚本（无需打开工作台界面）：

```sh
# 先预览，不改文件
node <pm-copilot仓库>/.agents/skills/pm-copilot-author/scripts/import-requirement.mjs docs/requirements/<需求短标识>/ --project <工作台项目ID或Codex项目名> --dry-run

# 确认后导入；自动校验、改写原型占位、复制附件、写文档和元数据
node <pm-copilot仓库>/.agents/skills/pm-copilot-author/scripts/import-requirement.mjs docs/requirements/<需求短标识>/ --project <工作台项目ID或Codex项目名>
```

只想检查结构时运行 `scripts/validate-requirement-handoff.mjs <交接目录>`。脚本会先校验，再转换原型占位与附件引用、写 `docs/<id>.md` 并在 `project.json` 登记同 ID 元数据，核对原型端与路由；它只在工作台项目目录落盘，不修改业务仓库。已有同 ID 文档且正文不同时默认拒绝覆盖并返回非零；确认用业务仓库版本替换后加 `--replace`，脚本会先备份旧文档和 `project.json`。导入后刷新 `/canvas` 验收并查看脚本输出的直达链接。

## 导入后的行为

- **白板呈现**：同一份 Markdown 实时驱动白板的分组、状态原型和逻辑卡片，没有第二份白板副本。
- **默认原型入口**：`handoff.json` 的 `prototypeRoute` 记录该需求的项目级默认原型入口；白板里每个状态靠正文中的原型行单独绑定，可以各不相同。
- **再次更新**：业务仓库原稿再改后，再执行一次导入。工作台里已有同 ID 文档时，脚本先比较内容；正文没有差异且元数据变化时只更新元数据；正文有差异时默认拒绝并说明，需确认后用 `--replace` 覆盖，覆盖前会自动备份旧稿和 `project.json`。
- **原型改动**：如果需求还需要新增或修改原型，导入时一起处理并递增 `project.json` 中对应端的 `revision`，否则浏览器会继续显示旧原型。
- **未完成项**：某状态原型尚未实现、缺少图片或需要登录态才能截图时，校验允许带警告通过，但导入报告和正文必须如实标出，不把只有标注的状态当成已完成原型。

## 相关文件

- [写入 Skill 主文档](../.agents/skills/pm-copilot-author/SKILL.md)
- [交接详细说明](../.agents/skills/pm-copilot-author/references/requirement-handoff.md)
- [交接模板](../.agents/skills/pm-copilot-author/assets/requirement-handoff/)
- [校验脚本](../.agents/skills/pm-copilot-author/scripts/validate-requirement-handoff.mjs)
- [导入脚本](../.agents/skills/pm-copilot-author/scripts/import-requirement.mjs)
- [安装本机 Codex Skill 的脚本](../.agents/skills/pm-copilot-author/scripts/install-local-skill.sh)
- [工作台需求白板 ADR](./decisions/0019-workbench-requirement-whiteboard.md)
