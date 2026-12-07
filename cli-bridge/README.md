# CLI Bridge Auditor

独立的 ZenMind Desktop 托管 WebApp。使用 Desktop 注入的 URL 和 token，通过生成的 Node SDK 读取 `connector.list`，并为每项读取 `connector.describe`。连接器列表以 Bridge 实时响应为准，界面只列出声明 CLI adapter 的连接器，描述失败时保留目录项和错误码。

## 构建与运行

在已安装依赖的相邻 Desktop checkout 上构建。构建使用 Desktop 的 Manifest 和包校验，并核对后端 SDK 与生成契约一致。

```sh
node scripts/build.mjs --desktop-repo ../../zenmind-desktop
```

在 Desktop 的「站点」导入 `build/cli-bridge-auditor-0.1.0.zip` 并打开应用。加载页面只读取目录。点击单项「运行探测」先检查版本，通过后发起一次最小只读查询。每项显示当前应用运行期间的最近一条完成记录。

## 目录与执行

Desktop Bridge 从 Platform 的 `/api/connectors` 读取共享使用目录，无 `agentKey`。Platform 过滤预设、不可选择的内置项和无效包。Agent 私有连接器、管理目录独有条目、市场未安装条目，以及仅在 Shell PATH 中的程序均不在范围内。`connector.describe` 的 `cli` 代表包声明；Bridge 调用回传退出码才确认这次 CLI 进程已启动。等待超时或响应丢失时，界面保留未知状态。

| 连接器 | 版本检查 | 上游只读查询 |
| --- | --- | --- |
| `jira-cli` | `jira version --json` | `jira --no-input --timeout 12s user me --json`，返回当前用户的显示名、用户名和 Key |
| `ifind-finance-data` | `ifind --version` | 使用 `stock_highfreq_quotes` 查询 `600519.SH` 的最新价，记录有值、空结果或失败，并返回该行的证券代码、简称、时间和最新价 |
| `wecom` | `wecom-cli --version` | `wecom-cli identity whoami`，只校验响应包含非空 `extra_identity_context`；该字段含内部 ID 且禁止外露，因此不回传任何字段值 |
| `gtjaqh.gitlab` | `company-gitlab --version` | `company-gitlab auth check`，只记录 `ok` 与校验过的错误码，不回传凭据或上游文本 |

探测参数固定在后端。Platform 在子进程执行前解析该连接器的认证。每步记录用时、退出码和 Bridge 错误码，前端仅接收校验后的版本号、状态、结果摘要，以及每项最多 8 个校验过的字段值。后端的 HTTP 接口仅监听 loopback，敏感目录与探测路由不经 Desktop 的 LAN 或发布路由代理。审计不发起登录、安装准备或重试。

本机对照中，`ifind-finance-data` 1.0.7 的 `versionCheck.command` 以 `$CONNECTOR_BIN_DIR/ifind` 的显式路径开头。Platform 可用该路径完成生命周期版本检查，但直接执行需要受管命令名和登记的可执行入口。`jira-cli` 使用裸命令 `jira`，其安装记录登记了 `executable`。CLI 能在 Agent Shell 中运行，与 WebApp Bridge 直调能力是两个不同的结果。
