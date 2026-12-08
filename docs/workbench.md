# AI 产品工作台试用

长期维护时可参考[已确认的产品决策](./workbench-product.md)。

在 Node 24 的环境执行：

```sh
pnpm install
pnpm workbench
```

打开 [本地工作台](http://127.0.0.1:57402/)。旧需求管理器依然用 `pnpm start` 的旧入口，不会自动迁移或覆盖数据。工作台资料默认在 `~/.local/share/pm-copilot-workbench`。环境变量 `PM_WORKBENCH_HOME` 可指定独立资料目录，`PM_WORKBENCH_DEMO=0` 可在全新的目录里禁用样例。

## 先用虚构样例试

- **云栈商城**：在退款会话说「还原订单现状」，点一遍原型，再说「确认现状」「增加退款流程」「整理成需求」。用端选择、版本历史和页面切换对照。也可问「为什么没做批量退款」，从会话里点回资料。
- **拾光预约**：说「规划摄影预约 MVP」，收到待确认问题后回复「确认方案」，在右侧试服务选择、确认预约以及「已约满」分支，再说「整理成需求」。
- 桌面界面参照 [DSH Claude Style 的浅色会话截图](https://github.com/Nwflower/dsh-claude-style/blob/868143f606a58502b330139a851297f2065c6d0a/docs/screenshots/claude-conversation-light.png)：左侧是固定宽度的浅灰导航，标题栏右侧常驻「项目 / 文档 / 会话 / 原型」入口并用下划线标记已打开的面板；AI 回复直接排在阅读区，底部输入框限制最大宽度。未复制上游代码、字体或素材。旧版若只保存了项目导航，刷新会自动恢复内容面板；折叠不会丢掉未保存的正文，分隔线仍可拖动。
- 左侧「新建会话」会打开当前项目的新会话并聚焦输入框，不带入正在阅读的文档。文档标题栏可编辑、预览发布；引用文档、另开关联会话和查看飞书评论放在「更多文档操作」里。在当前页面内切换文档可保留未保存的草稿，编辑期间须先保存或取消再发布。
- 右侧可切换设备分辨率。手机、平板等非 Web 端按宽高缩放，整台设备留在视图中；Web 可滚动。切换设备改变实际模拟视口，不改变项目原型或文档配图。按住 Alt 点击原型元素可引用到会话；也可以引用整页或附截图。没有安装 Chrome 时需要安装 Playwright Chromium 才能自动截取需求配图。
- 每个原型画面上方是自己的页面、状态和设备控制。并排时两边可独立操作；回看历史不会改动最新版本所在页。
- 未配置模型时，两个样例使用明确标注的模拟 AI，不能处理任意新项目。飞书未连接时仍能看发布预览，不会把模拟结果说成已分享。

## 按需连接

通过可信的本机环境变量注入下列内容。不要把访问令牌填进会话、程序截图或 Git。

| 集成 | 设置 | 当前验证情况 |
| --- | --- | --- |
| SeaWork / Codex | `PM_WORKBENCH_CODEX_ENABLED=1`、`PM_WORKBENCH_SEAWORK_BASE_URL`（Responses API 基础地址）、`PM_WORKBENCH_SEAWORK_API_KEY`、`PM_WORKBENCH_SEAWORK_MODEL`；PATH 提供 Codex CLI 0.146.0，或用 `PM_WORKBENCH_CODEX_BIN` 设绝对路径 | 实际 Codex 进程和本地测试网关已验证，未用真实 SeaWork 凭据；每次启动配置一个模型 |
| 飞书 | `PM_WORKBENCH_FEISHU_USER_TOKEN`（授权用户令牌，根据到期时间重新设置）；可选 `PM_WORKBENCH_FEISHU_FOLDER_TOKEN` | REST 测试通过，个人号授权、跨个人号访问和实际发布仍待联调。本版未内置授权页面 |
| GitHub | `PM_WORKBENCH_GIT_REPO`（对应仓库 checkout 的绝对路径）、`PM_WORKBENCH_GITHUB_REPOSITORY`（明确允许的 owner/name）、`PM_WORKBENCH_GITHUB_TOKEN`（Metadata 和 Contents 读写权限） | 隔离测试已覆盖冲突及数据专用提交。只可指向经过批准且验证为私有的仓库；当前 pm-copilot 的资料写入门禁仍关闭 |

飞书发布明确区分预览和确认。发布需求时在预览里核对本次业务变化，确认后写入同一份文档的「变更记录」。更新自己的原文保留原链接，其他来源仅参考。飞书正文编辑优先，已发布文档分享权限由飞书继续管理。评审意见可打开新会话查证，不会覆盖原会话草稿或自动发送。同链接替换使用飞书块接口分步提交，如外部并发编辑或服务中断使状态无法确认，请在飞书核对。Git 同步入口在「连接设置」。

本地文件导入支持 Markdown、文本及常见图片。飞书支持新版文档或指向新版文档的知识库页面链接，可一次添加多个；知识库整树选择器暂未实现。模型可参考绑定的公开 GitHub 项目部分文档或界面代码，不自动访问私有仓库，不主动检索任意竞品站点。原型使用受限渲染器和模拟数据，不等于正式产品实现。

## 开发检查

```sh
pnpm test:workbench
pnpm check
pnpm test
pnpm build
```

工作台测试使用隔离临时资料目录、虚构项目、模拟 Feishu/Responses 与临时 Git 仓库，不访问用户线上项目。
