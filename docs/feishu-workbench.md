# Codex + 飞书原生工作台

这条路线的 AI 对话留在 Codex，飞书保存项目索引、需求正文、原型文件和分享结果。仓库不再新增常驻 AI 后台或自定义 H5 工作台。

这条路线不使用妙搭作为主链路：妙搭免费额度只适合体验，完整应用运行和搭建 AI 不是长期免费能力。Codex 负责对话和生成，插件只调用飞书原生 OpenAPI。

飞书侧使用独立的「PM Copilot」企业自建应用（`cli_ab90c46962381c0c`），不要复用 Qiki 等个人助手应用的凭证、权限或重定向地址。

## 组成

- `packages/feishu-workbench`：飞书 Docx、Drive、Bitable 适配层和同步规则。
- `plugins/feishu-workbench`：Codex 本地 stdio MCP 插件。
- 飞书多维表格：`Projects`、`Documents`、`DocChunks`、`PrototypeVersions`、`Illustrations`、`SyncRuns`。
- 飞书云盘：`PM Copilot/<项目>/prototype` 和截图目录。
- 飞书文档：需求正文唯一权威。

## 首次配置

1. 在飞书开放平台创建企业自建应用，授予云文档、云空间、多维表格、图片和用户信息权限。
2. 将用户令牌放在可信本机环境变量 `FEISHU_WORKBENCH_USER_TOKEN`；不要写入仓库或对话。
3. 构建：

```sh
pnpm build:workbench
```

4. 在 Codex 中安装 `plugins/feishu-workbench` 插件，或通过仓库市场入口加载。
5. 调用 `feishu_bootstrap_workspace`。工具会创建多维表格、六张数据表和云盘根目录，配置写入 `~/.config/pm-copilot/feishu-workbench.json`，权限为 `0600`。

如已有表格，可在配置文件中填写 `baseAppToken`、`rootFolderToken` 和六张表的 `tables`。也可以用 `FEISHU_WORKBENCH_*` 环境变量覆盖，但不要把令牌写进文档。

## 使用

在 Codex 中直接对话，结束时明确说“同步到飞书”。插件工具包括：

| 工具 | 作用 |
| --- | --- |
| `feishu_workspace_overview` | 读取项目、文档、原型和同步异常 |
| `feishu_sync_workbench` | 生成或刷新飞书文档里的总览工作台面板 |
| `feishu_project_context` | 读取项目上下文、文档和最近原型版本 |
| `feishu_create_project` | 创建云盘目录和项目记录 |
| `feishu_create_requirement` | 创建飞书原生需求文档并登记 |
| `feishu_read_document` | 读取文档修订和 block 树 |
| `feishu_update_document` | 按 block 修改正文 |
| `feishu_sync_prototype` | 上传单文件 HTML 原型并维护文档内 HTML 小组件块 |
| `feishu_insert_capture` | 上传截图并插入指定 block 后 |
| `feishu_share_document` | 设置组织内获得链接只读 |
| `feishu_search` | 跨项目检索文档段落 |
| `feishu_bootstrap_workspace` | 首次创建多维表格和云盘目录 |

首次调用 `feishu_sync_workbench` 会在根目录创建《PM Copilot 工作台》文档，并把带样式的总览面板写入文档 HTML 小组件块。之后每次调用会刷新同一块：总览显示项目、文档、分享、原型版本和同步异常；点击项目进入项目工作区，文档和原型都通过按钮直接跳转，不需要手动复制链接。

## 边界

- Codex 对话不同步到飞书；飞书只保存结果。
- 默认不自动监听 Codex，也不在后台运行；读取可以随时发生，写入需要用户明确触发。
- 原型使用单文件 HTML 存云盘，并通过飞书文档 `add_ons`（block type 40）小组件块嵌入正文；脚本、样式和交互直接在文档内运行，不再降级为文件链接。
- 文档修改使用读取到的修订值；外部编辑、block 删除或并发变化时停止，不整篇覆盖。
- 真实飞书权限、图片上传、分享和协作查看仍需使用真实账号验收；模拟测试不能代替线上联调。

## 验证

```sh
pnpm --filter @pm-copilot/feishu-workbench test
pnpm test:workbench
pnpm check
pnpm test
pnpm build
```
