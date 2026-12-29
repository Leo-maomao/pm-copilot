# PM Copilot 需求白板试用

工作台是桌面浏览器中的需求白板，数据优先保存在本机。已确认的产品行为见[产品决策](./workbench-product.md)，AI 开发和验证规范见[工作台开发约束](./workbench-development-constraints.md)，技术边界见[架构说明](./architecture.md#pm-copilot-需求白板)。

## 启动

需要 Node 24 和 pnpm。在仓库根目录执行：

```sh
pnpm install
pnpm workbench
```

打开 [本机白板](http://127.0.0.1:57402/canvas) 编辑。工作台资料默认保存在 `~/.local/share/pm-copilot-workbench`。可用 `PM_WORKBENCH_HOME` 指定独立资料目录；在空目录首次启动时，`PM_WORKBENCH_DEMO=0` 可关闭虚构样例。启动日志会打印「发给同事（只读）」的局域网地址；同事用该地址访问同一页面，只读。

## 快速体验

- 工作台只有需求白板一套界面，旧三栏工作台和壁纸主题已移除。画布支持拖拽平移、缩放、适应全板、项目与需求悬浮抽屉、需求搜索，以及右上角局域网只读分享。
- 使用内置样例项目（云栈商城、拾光预约）查看需求白板、原型和逻辑规则；白板实时读取 Markdown 与项目附件。
- 在项目目录中可填写该工作台项目对应的 Codex 项目名（每行一个）；保存后项目目录会生成 `AGENTS.md` 和 `CODEX.md`，供 Codex 会话读取项目写入约定。关联仍在共用 API 与项目目录中维护。
- 本机自用写入 Skill 直接放在仓库的 `.agents/skills/pm-copilot-author/SKILL.md`；需要安装时运行其 `scripts/install-local-skill.sh`。
- 在业务仓库按当前白板标准写需求稿并导入的目录约定、模板、校验脚本和操作步骤，见[从业务仓库把需求带进工作台](./workbench-requirement-handoff.md)。
- 规则卡片直接编辑 Markdown，草稿自动保存并显示保存状态；包含无法无损保存的旧内容时以只读方式保留原文。
- 每个状态单元可展示静态配图或受限原型 iframe；逻辑规则可独立成节，纯逻辑状态无需配图。不涉及原型的纯逻辑改动或文字描述类需求直接以规则卡片展示，不借用项目默认原型。
- 规则卡片较长时按内容量在同一阅读宽度下并排分栏：纯规则分区与纯文本需求不设固定栏数；带原型的状态卡片，窄原型（手机画面）把规则放在原型右侧、按内容持续加栏，宽原型（Web 画面）把规则放在原型下方、只在原型宽度内加栏，都不撑宽整行。状态卡片每行张数按整板接近正方形自动计算。
- 只读页会在内容更新时提示刷新；右上角「分享」左侧「下载 Skill」下载写好当前局域网地址的 skill 压缩包。

## 外部连接

通过可信的本机环境变量配置连接。不要把访问令牌写进截图、文档或 Git。

| 集成 | 主要配置 | 验证边界 |
| --- | --- | --- |
| GitHub | `PM_WORKBENCH_GIT_REPO`、`PM_WORKBENCH_GITHUB_REPOSITORY`、`PM_WORKBENCH_GITHUB_TOKEN` | 冲突和专用提交使用隔离仓库验证；只允许经批准且验证为私有的仓库，本工具自身仓库禁止同步。 |

Git 同步由用户手动发起，且只覆盖允许入库的工作区资料。模拟、隔离测试和真实外部账号/仓库的验证结果须分别理解。

## 开发验证

```sh
pnpm test:workbench
pnpm check
pnpm test
pnpm build
```

工作台单元与服务端集成测试使用隔离临时资料目录、虚构项目和临时 Git 仓库，不访问用户线上项目。`pnpm test:workbench` 不启动浏览器。用户可见页面的交互式浏览器检查使用 Ego Browser，避免占用用户日常 Chrome；不要使用 Playwright 做浏览器检查或回归测试。外部真实账号和服务是否完成联调，以对应任务的实际验证记录为准。
