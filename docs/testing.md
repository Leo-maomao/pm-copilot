# 测试约定

## 检查层级

| 层级 | 命令 | 覆盖内容 |
| --- | --- | --- |
| 静态检查 | `pnpm check` | Biome 格式与静态规则、TypeScript strict 类型检查 |
| 单元测试 | `pnpm test:unit` | `packages/core` 纯函数与前端数据源 |
| 服务端集成测试 | `pnpm --filter @pm-copilot/local-server test`、`pnpm --filter @pm-copilot/workbench-server test` | 本机 API、权限、持久化和外部服务适配边界 |
| 完整自动化验证 | `pnpm test` | 静态构建、单元测试和服务端集成测试，不启动浏览器 |

## 新功能要求

- 新增共享状态、转换规则或纯函数时，在 `packages/core` 添加单元测试。
- 新增或调整前端数据源契约时，在 `packages/core` 添加单元测试。
- 改变用户可见页面、交互或前端数据流时，在 Ego Browser 中检查实际页面和关键状态，并验证键盘交互与控制台。不要使用 Playwright 进行浏览器检查或回归测试。
- 改变本机写入接口、访问权限或持久化格式时，使用隔离的临时项目验证写入结果、刷新后的读取结果，以及未建立编辑会话的请求被服务端拒绝。
- 浏览器相关变更使用 Ego Browser 检查页面、控制台和主要状态。遵循仓库 `AGENTS.md` 中的 Ego 使用约定。

提交前执行 `pnpm check && pnpm test && pnpm build`，并按界面变更范围使用 Ego Browser 完成页面验收。
