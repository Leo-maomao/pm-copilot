# PM Copilot 产品工作台

本机运行的产品工作台：项目资料与需求文档、AI 会话、可操作原型，以及给同事的局域网只读分享。需求文档以 Markdown 保存，不依赖数据库或云服务。

```sh
pnpm install
pnpm workbench
```

打开 [本机工作台](http://127.0.0.1:57402/) 编辑。启动日志会同时打印「本机编辑」与「发给同事（只读）」两个地址；同事在同一局域网打开后者即可看到同一套项目/需求目录、正文与原型，但只读。

- 产品行为与范围见 [AI 产品工作台试用](./docs/workbench.md) 与 [产品决策](./docs/workbench-product.md)。
- 技术边界见 [架构概览](./docs/architecture.md#ai-产品工作台)，工程约束见 [AGENTS.md](./AGENTS.md)。
- 外部连接（模型、Git）通过可信的本机环境变量显式配置，不写进会话、截图或文档。

旧需求管理器、统一需求库与写库插件已移除，见 [决策 0057](./docs/decisions/0057-workbench-replaces-requirement-manager.md)。旧需求库目录与旧配置已清理。
