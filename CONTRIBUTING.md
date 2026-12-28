# 贡献约定

## 分支与提交

- 直接在 `main` 上提交和推送，不新建分支，也不开 PR。
- 提交使用 Conventional Commit，例如 `feat: add local server health check`。
- 一个提交只解决一个可说明的变更，不混入格式化噪声或无关重构。

## 完成标准

提交前执行：

```sh
pnpm check
pnpm test
pnpm build
```

若变更引入依赖、网络监听、持久化格式、权限或跨工作区接口，请同时新增一份 ADR。

## 数据与安全

- 不提交真实凭据、本机路径、用户工作区资料、壁纸、截图或个人数据。
- 示例和测试只使用虚构项目、临时目录和模拟仓库。
- 安全问题按 [SECURITY.md](./SECURITY.md) 报告，不公开张贴利用细节。
