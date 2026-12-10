---
name: feishu-workbench
description: 在 Codex 中读取、修改和同步飞书原生工作台的项目、文档、原型和总览。
---

# 飞书原生工作台

Codex 是唯一的 AI 对话入口；飞书保存结果。不要把 Codex 对话写入飞书，不要启动常驻服务。

## 首次配置

1. 在飞书开放平台准备企业自建应用，授予云文档、云空间、多维表格、图片和用户信息权限。
2. 把用户令牌放入本机环境变量 `FEISHU_WORKBENCH_USER_TOKEN`，不要写入仓库、文档、截图或对话。
3. 先调用 `feishu_bootstrap_workspace` 创建多维表格和云盘根目录；也可以用 `PM_COPILOT_REPOSITORY_ROOT` 指向本仓库后执行构建。
4. 配置默认保存到 `~/.config/pm-copilot/feishu-workbench.json`，文件权限为 `0600`。

## 工作流

1. 继续已有项目时先调用 `feishu_project_context`，不要凭记忆重建项目。
2. 项目或原型同步完成后，调用 `feishu_sync_workbench` 刷新飞书总览面板。
3. 读取当前文档必须使用 `feishu_read_document`，把返回的 `revision` 原样传给 `feishu_update_document`。
4. 只改用户明确要求的 block；不用整篇覆盖，不猜测已经删除的 block。
5. 原型用单文件 HTML。先调用 `feishu_sync_prototype` 上传版本，再在文档中创建或替换可交互 HTML 小组件块。
6. 截图只在用户明确要求插入时调用 `feishu_insert_capture`；目标 block 必须来自当前读取结果。
7. 分享只在用户明确要求时调用 `feishu_share_document`，默认是组织内获得链接只读。
8. 默认只在用户说“同步到飞书”或明确确认后写入；读取工具可以先调用，写入工具不能自动重试。

## 返回与失败

- 同步成功后报告项目、文档、原型版本和本次修改的 block。
- 修订冲突、block 删除、权限失败或上传失败时保留飞书原内容，明确说明失败点和下一步，不把失败说成已同步。
- 飞书文档正文是唯一权威；多维表格的 `DocChunks` 只用于检索。
- 原型 HTML 通过飞书文档 `add_ons` 小组件块嵌入；更新前保留云盘历史版本，失败时不要删除旧块。
