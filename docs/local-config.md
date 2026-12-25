# 本机配置与素材

仓库只包含程序代码与通用文档。跟具体机器、账号或个人素材有关的内容都放在仓库外，由本机配置或环境变量提供。

## 仓库里有什么

- `apps/workbench-web`：桌面 Web 前端，只调用同源 API。
- `services/workbench-server`：本机服务，负责工作区读写、局域网只读分享、模型调用与 Git 同步。
- `packages/workbench-domain`、`packages/ui`：共享领域类型与基础表单控件。
- `docs/`：产品决策、架构、界面规范和技术决策记录（ADR）。
- 内置样例项目（云栈商城、拾光预约）用于首次启动的演示，不含真实项目资料。

## 不进仓库的东西

| 内容 | 位置 | 说明 |
| --- | --- | --- |
| 工作区资料 | `~/.local/share/pm-copilot-workbench`（`PM_WORKBENCH_HOME`） | 项目、文档、原型、附件、会话。 |
| 模型目录 | `~/.config/pm-copilot/workbench-models.json`（`PM_WORKBENCH_MODEL_CATALOG`） | 当前账号可用的模型清单、默认推理强度和可选档位。 |
| 背景壁纸 | `~/.config/pm-copilot/workbench-wallpaper.jpg`（`PM_WORKBENCH_WALLPAPER`） | 通过 `GET /api/wallpaper` 读取；缺失时使用主题底色。 |
| 模型网关 | `PM_WORKBENCH_CODEX_ENABLED`、`PM_WORKBENCH_AI_BASE_URL`、`PM_WORKBENCH_AI_API_KEY`、`PM_WORKBENCH_AI_MODEL`、`PM_WORKBENCH_AI_MODELS` | 兼容 Codex 的 Responses 网关与密钥，只在本机环境变量里配置。 |
| Git 同步 | `PM_WORKBENCH_GIT_REPO`、`PM_WORKBENCH_GITHUB_REPOSITORY`、`PM_WORKBENCH_GITHUB_TOKEN` | 只允许已验证为私有的仓库；本工具自身仓库禁止同步。 |
| 服务端口 | `PM_WORKBENCH_PORT`（默认 57402） | 一般无需修改；启动日志会打印实际地址。 |
| Codex 运行目录 | `PM_WORKBENCH_CODEX_HOME`（默认 `~/.pm-copilot-workbench/codex`） | 独立于日常 Codex 的隔离状态目录，不能指向日常配置目录。 |
| 本机启动脚本与守护进程 | `~/.config/pm-copilot/*.zsh`、`~/Library/LaunchAgents/` | 各自按需配置，不随仓库分发。 |

## 模型目录格式

```json
{
  "models": [
    {
      "id": "model-id",
      "label": "显示名",
      "description": "说明",
      "defaultEffort": "high",
      "efforts": ["low", "medium", "high", "xhigh", "max"],
      "supportsImages": true
    }
  ]
}
```

`efforts` 只接受 `none`、`low`、`medium`、`high`、`xhigh`、`max`、`ultra`。`supportsImages` 为 `false` 时界面禁止为该模型附加参考图。没有配置目录或目录里找不到某个模型时，使用通用回退（`low` / `medium` / `high`，默认 `medium`）。

## 首次配置

1. 运行 `pnpm workbench`，按启动日志打开本机地址。
2. 需要 AI 时设置 `PM_WORKBENCH_CODEX_ENABLED=1` 与网关相关环境变量，并按上面的格式写模型目录。
3. 需要背景图时把图片放到 `~/.config/pm-copilot/workbench-wallpaper.jpg`，或在启动环境中设置 `PM_WORKBENCH_WALLPAPER`。
4. 需要跨机备份时配置私有 Git 仓库；本工具仓库本身不接受项目资料同步。
