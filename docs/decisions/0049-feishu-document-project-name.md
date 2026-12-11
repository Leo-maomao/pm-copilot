# 需求文档表冗余「项目名称」

- 状态：已接受
- 日期：2026-12-11

## 背景

飞书原生组件不能跨表关联展示：需求看板、需求明细表、卡片列表都只能显示本表字段。需求表里只有 `所属项目`（projectId uuid），直接显示会给同事看到一串 uuid；隐藏之后，需求列表又失去项目归属信息。

## 决策

- 需求文档表新增文本字段「项目名称」，创建文档时写入所属项目名；插件读取路径不变，旧记录由迁移脚本按 projectId 回填。
- 界面统一展示「项目名称」，`所属项目` 只作为筛选条件和内部关联键，不显示在卡片和表格里。
- 项目改名后历史文档的冗余名称不会自动更新，重新跑一次回填脚本即可修正。

## 后果

需求列表、看板、表格都能直接读到人类可读的项目名，不再暴露 uuid。代价是需求表多一列冗余文本，需要在新文档创建与回填脚本里保持同步。

## 相关改动

- `packages/feishu-workbench/src/types.ts`：`documentFields` 与 `fieldLabels` 新增 `projectName`。
- `packages/feishu-workbench/src/workspace.ts`：创建文档时写入项目名，老库没有该字段时跳过；修改文档时顺手刷新一次，项目改名后不会残留旧名字；`DocumentRecord` 新增 `projectName` 供 MCP 读取。
- `packages/feishu-workbench/scripts/migrate-view-fields.mjs`：幂等补字段并按 projectId 回填。
