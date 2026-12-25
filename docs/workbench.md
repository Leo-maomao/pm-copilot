# AI 产品工作台试用

工作台以桌面浏览器运行，数据优先保存在本机。已确认的产品行为见[产品决策](./workbench-product.md)，AI 开发和验证规范见[工作台开发约束](./workbench-development-constraints.md)，UI 调研与视觉验收方法见[UI 实现与复核流程](./workbench-visual-workflow.md)，技术边界见[架构说明](./architecture.md#ai-产品工作台)。

## 启动

需要 Node 24 和 pnpm。在仓库根目录执行：

```sh
pnpm install
pnpm workbench
```

打开 [本机工作台](http://127.0.0.1:57402/) 编辑。工作台资料默认保存在 `~/.local/share/pm-copilot-workbench`。可用 `PM_WORKBENCH_HOME` 指定独立资料目录；在空目录首次启动时，`PM_WORKBENCH_DEMO=0` 可关闭虚构样例。启动日志会打印「发给同事（只读）」的局域网地址；同事用该地址访问同一页面，只读。旧需求管理器与写库插件已移除。

## 快速体验

- 正式界面采用 DSH 式三栏工作区与用户壁纸二次元主题，壁纸原图作为整页半透明背景，不拆成独立角色卡、头像或品牌图形。视觉依据见 [ADR 0040](./decisions/0040-workbench-anime-wallpaper-theme.md)。
- 使用「云栈商城」查看项目资料、退款文档、会话和订单原型。会话可引用资料并请求原型改动。
- 使用「拾光预约」体验新产品规划、待确认信息和预约原型中的可用、约满等业务状态。
- 文档打开后即可阅读和编辑，正文仍以 Markdown 保存。格式工具栏支持标题、列表、链接和表格；不能无损往返的旧内容会以只读方式保留。
- 项目、文档和会话有各自的操作菜单。文档草稿自动保存并显示保存状态，冲突或失败会保留草稿供用户处理。
- 左侧资料导航、中间文档和右侧原型预览可调整或折叠。文档下方只常驻任务状态和会话输入；发送后的消息以气泡离开输入框并按内容长短飘行、破碎，AI 最新回复从正文上方落入左右空白区，点击后破碎消失。文档和原型可以独立全屏。
- 会话输入用一个入口显示当前模型和推理强度。点开后拖动分档滑杆可调整强度，也可恢复默认；点击模型名称可查看当前账号可运行的模型。切换模型会使用该模型的默认强度，任务运行期间锁定选择。配置与取舍见 [ADR 0052](./decisions/0052-workbench-model-and-reasoning-selection.md)。
- 原型面板提供原型端、演示状态、全屏与折叠；写正式需求时 AI 从可复现场景自动配图。原型支持多个目标设备的视口预览。
- 项目有独立的前台、后台等离线 HTML 原型时，在原型栏顶部通过「原型端」下拉菜单切换。切换不改变当前文档；刷新后记住上次选中的端。离线 HTML 原型只用模拟数据，详见 [ADR 0051](./decisions/0051-workbench-static-html-prototypes.md)。
- 连接 Git 或运行真实模型需要显式配置。未配置模型时，样例显示为模拟 AI；模拟回复不能代替真实模型验收。原型页面使用受限渲染器与模拟数据，不接真实业务接口。
- 文档头部「分享链接」复制当前需求链接；左侧底部「下载需求 Skill」下载写好当前局域网地址的 skill 压缩包，同事解压到 Agent 的 skills 目录即可只读查询需求。只读页会在内容更新时提示刷新。

## 外部连接

通过可信的本机环境变量配置连接。不要把访问令牌写进会话、截图、文档或 Git。

| 集成 | 主要配置 | 验证边界 |
| --- | --- | --- |
| 模型（Codex） | `PM_WORKBENCH_CODEX_ENABLED=1`、`PM_WORKBENCH_AI_BASE_URL`、`PM_WORKBENCH_AI_API_KEY`、`PM_WORKBENCH_AI_MODEL`；PATH 提供 Codex CLI 0.146.0，或通过 `PM_WORKBENCH_CODEX_BIN` 指定绝对路径 | 隔离 Codex 进程与本地测试网关已验证；未使用真实服务凭据。可用 `PM_WORKBENCH_AI_MODELS` 限制模型白名单；模型目录从本机 `PM_WORKBENCH_MODEL_CATALOG` 或 `~/.config/pm-copilot/workbench-models.json` 读取。 |
| GitHub | `PM_WORKBENCH_GIT_REPO`、`PM_WORKBENCH_GITHUB_REPOSITORY`、`PM_WORKBENCH_GITHUB_TOKEN` | 冲突和专用提交使用隔离仓库验证；只允许经批准且验证为私有的仓库。pm-copilot 私有项目资料写入门禁仍关闭。 |

Git 同步由用户手动发起，且只覆盖允许入库的工作区资料。模拟、隔离测试和真实外部账号/仓库的验证结果须分别理解。

## 开发验证

```sh
pnpm test:workbench
pnpm check
pnpm test
pnpm build
```

工作台单元与服务端集成测试使用隔离临时资料目录、虚构项目、模拟 Responses 和临时 Git 仓库，不访问用户线上项目。`pnpm test:workbench` 不启动浏览器。用户可见页面的交互式浏览器检查使用 Ego Browser，避免占用用户日常 Chrome；不要使用 Playwright 做浏览器检查或回归测试。外部真实账号和服务是否完成联调，以对应任务的实际验证记录为准。
