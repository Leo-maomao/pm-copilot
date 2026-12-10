# Repository Instructions

## Technical baseline

- Use Node 24 and pnpm workspaces. Keep TypeScript in strict mode.
- `apps/` contains user-facing applications, `packages/` contains reusable framework-independent code, and `plugins/` contains Codex plugin packages.
- `apps/manager-web` may only use the same-origin API exposed by `services/local-server`; it must not call arbitrary local or remote services. Shared framework-independent code belongs in `packages/core`.
- Markdown is the future persisted document format. Do not introduce a database, ORM, cloud SDK, telemetry SDK, or third-party model SDK without an ADR.

## Engineering rules

- Read relevant code and documentation before editing. Keep changes focused and avoid unrelated refactors.
- Commit and push straight to `main`. Do not open branches or pull requests: this is a single-author local tool, and its history is linear.
- Code, variables, API identifiers, and commit types use English. Repository documentation uses Chinese unless a file has an established language.
- Never commit secrets, private project data, generated artifacts, local configuration, or dependency directories.
- New dependencies, persisted formats, browser permissions, network listeners, and cross-package interfaces require a decision record in `docs/decisions/`.
- Add and run the smallest relevant tests in proportion to the changed behavior and risk. Use targeted lint, type checks, builds, and interactive checks for the affected package. Reserve full-workspace checks for changes whose impact spans the workspace, and report the actual verification scope.

## AI 产品工作台

- 修改 `apps/workbench-web`、`services/workbench-server` 或 `packages/workbench-domain` 前，必须阅读[工作台 AI 开发规范](./docs/workbench-development-constraints.md)及其相关产品决策和技术决策。
- 开工前按规范确认用户目标、范围、受影响的数据/API 边界和验收方式；交付时按变更类型完成检查并报告验证结果。
- 工作台是桌面 Web 应用。它承载的业务原型可以描述 Web、手机、平板等不同目标设备，不因此增加工作台自身的移动端或原生端适配。
- 工作台规则和当前代码边界以[工作台架构说明](./docs/architecture.md#ai-产品工作台)为准。Markdown 持久化、安全边界和跨包决策继续遵循相关 ADR。

## Codex skills

- Use `plugin-creator` to create or update Codex plugin packages.
- Use `frontend-design` for management-page design and `vercel-react-best-practices` for React implementation. Preserve the existing product layout and visual language unless a redesign is requested.
- Use `web-design-guidelines` when reviewing interface quality and accessibility.
- Use `ego-browser` for interactive browser inspection, screenshots and visual verification, following its current skill guide and reusing the current Ego space. Do not run Playwright. Existing Playwright tests and configuration remain in the repository but are not a required verification path.
- Consult `openai-docs` before changing Codex-specific integration behavior.
