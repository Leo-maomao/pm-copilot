# 测试约定

## 检查层级

| 层级 | 命令 | 覆盖内容 |
| --- | --- | --- |
| 静态检查 | `pnpm check` | Biome 格式与静态规则、TypeScript strict 类型检查 |
| 服务端集成测试 | `pnpm --filter @pm-copilot/workbench-server test` | HTTP 与只读边界、持久化、原型渲染、AI 提案和 Git 同步 |
| 完整自动化验证 | `pnpm test` | 构建与服务端集成测试，不启动浏览器 |

## 新功能要求

- 新增共享状态、转换规则或纯领域函数时，在 `packages/workbench-domain` 添加测试。
- 改变用户可见页面、交互时，在 Ego Browser 中检查实际页面和关键状态，并验证键盘交互与控制台。不要使用 Playwright 进行浏览器检查或回归测试。
- 改变本机写入接口、访问权限或持久化格式时，使用隔离的临时资料目录验证写入结果、刷新后的读取结果和局域网连接被拒绝的写请求。
- 新增跨包接口、网络监听或持久化字段时，先写 `docs/decisions/` 决策记录。
- 浏览器相关变更使用 Ego Browser 检查页面、控制台和主要状态。遵循仓库 `AGENTS.md` 中的 Ego 使用约定。

提交前执行 `pnpm check && pnpm test && pnpm build`，并按界面变更范围使用 Ego Browser 完成页面验收。
