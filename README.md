# 本地需求管理器

本地优先的产品助理仓库，包含 Codex 插件、需求管理页和私有统一需求库。需求是唯一业务对象。

`apps/manager-web` 提供阅读与本机管理页，`services/local-server` 提供统一需求库索引和受限写入，`packages/core` 提供共享模型，`plugins/pm-copilot` 在目标项目中调用。

```sh
pnpm install
pnpm start
```

管理器默认只读。点击“需求管理器”并输入本机配置 `~/.config/pm-copilot/config.json` 的 `editorPasscode` 后，当前浏览器可以持续编辑，服务重启后无需重复输入。首次启动会生成独立随机口令，本次升级及后续修改口令均需重新解锁；局域网访问者未解锁时只能阅读。解锁后可以修改需求状态、标题、图示和正文。单主题正文从卡片右上角的铅笔按钮进入编辑，多主题正文在各主题标题行分别编辑、保存或取消，多区块需求也会保留各区块的独立操作；正文会按统一规则整理主题与多级编号。需求的时间只与创建有关，任何编辑都不会改变它在目录中的位置或卡片日期（详见 [决策记录](./docs/decisions/0022-in-manager-body-editing.md)）。服务固定监听 `0.0.0.0:57391`；可用 `PM_COPILOT_HOST` 覆盖监听地址。管理器和插件的需求库目录均按 `PM_COPILOT_LIBRARY_ROOT`、本机配置 `libraryRoot`、仓库 `requirements/` 的顺序解析。详见 [统一需求库规范](./docs/requirements-storage.md) 和 [插件工作流](./docs/plugin-workflows.md)。

在卡片的「添加图示」窗口里选择「添加分割线」，即可新增一个独立编辑的子需求。纯文本子需求可以直接关掉窗口，再编辑该区块的正文。需要配图时，选中相应区块后粘贴图片。
