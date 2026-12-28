# PM Copilot 产品工作台

本机运行的产品工作台，只有一套需求白板界面：按功能域与页面状态组织需求，把配图、受限原型和可编辑逻辑规则放在同一画布上，并支持给同事的局域网只读分享。需求以 Markdown 保存，不依赖数据库或云服务。

## 快速开始

需要 Node 24 和 pnpm 10。

```sh
pnpm install
pnpm workbench
```

打开 [本机白板](http://127.0.0.1:57402/canvas) 编辑。工作台资料默认保存在 `~/.local/share/pm-copilot-workbench`；可用 `PM_WORKBENCH_HOME` 指定独立资料目录。启动日志会同时打印「本机编辑」与「发给同事（只读）」两个地址：同事在同一局域网打开后者即可看到同一套项目/需求目录、正文与原型，但只读。

工作台只有需求白板一套界面。旧三栏工作台、壁纸主题和独立草稿应用已移除。需求修改与原型编辑可在 Codex 等 harness 中直接操作工作区文件，刷新白板即可读取。

## 文档导航

- 产品行为与试用范围：[需求白板试用](./docs/workbench.md)、[产品决策](./docs/workbench-product.md)
- 技术边界与工程约束：[架构概览](./docs/architecture.md#pm-copilot-需求白板)、[AGENTS.md](./AGENTS.md)、[工作台开发规范](./docs/workbench-development-constraints.md)
- 需求白板与需求导入：[需求白板 ADR](./docs/decisions/0019-workbench-requirement-whiteboard.md)、[从业务仓库把需求带进工作台](./docs/workbench-requirement-handoff.md)
- 本机配置与素材：[本机配置](./docs/local-config.md)。Git 同步配置和工作区资料都在仓库外
- 技术决策记录：[docs/decisions](./docs/decisions/README.md)

## 数据与安全

- 工作区、Git 同步凭据不进仓库；仓库只包含程序代码、虚构样例与通用文档。
- 本机回环访问可编辑，局域网访问只读；只读响应不下发会话、模型、机器路径或项目外链。
- Git 同步由用户手动触发，只允许已验证为私有的仓库，本工具自身仓库禁止同步项目资料。
- 安全报告方式与敏感数据规则见 [SECURITY.md](./SECURITY.md)。

## 开发与验证

```sh
pnpm check
pnpm test
pnpm build
```

测试使用隔离临时目录、虚构项目和临时 Git 仓库，不访问个人线上项目。完整说明见 [docs/testing.md](./docs/testing.md)。

## 许可

[MIT](./LICENSE)。第三方源码与素材声明见 [apps/workbench-web/THIRD_PARTY_NOTICES.md](./apps/workbench-web/THIRD_PARTY_NOTICES.md)。
