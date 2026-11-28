# 本地需求管理器

本地优先的产品助理仓库，包含 Codex 插件、需求管理页和私有统一需求库。需求是唯一业务对象。

`apps/manager-web` 提供阅读与本机管理页，`services/local-server` 提供统一需求库索引和受限写入，`packages/core` 提供共享模型，`plugins/pm-copilot` 在目标项目中调用。

```sh
pnpm install
pnpm start
```

管理器默认只读。点击“需求管理器”并输入本机编辑口令后，当前浏览器可以持续编辑，服务重启后无需重复输入；局域网访问者未解锁时只能阅读。解锁后可以修改需求状态、标题、图示和正文。单主题正文从卡片右上角的铅笔按钮进入编辑，多主题正文在各主题标题行分别编辑、保存或取消，多区块需求也会保留各区块的独立操作；正文会按统一规则整理主题与多级编号。需求的时间只与创建有关，任何编辑都不会改变它在目录中的位置或卡片日期（详见 [决策记录](./docs/decisions/0022-in-manager-body-editing.md)）。服务固定监听 `0.0.0.0:57391`；可用 `PM_COPILOT_HOST` 和 `PM_COPILOT_LIBRARY_ROOT` 覆盖默认设置。详见 [统一需求库规范](./docs/requirements-storage.md) 和 [插件工作流](./docs/plugin-workflows.md)。
