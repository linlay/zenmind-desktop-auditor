# MCP Lab

专门把远程 MCP 当作接口调用的独立 Desktop WebApp。输入 URL、工具名和 JSON 参数，点击发送，查看原生工具结果；无需安装连接器、注册服务或调用模型。保留现有 Bridge Lab，本应用使用独立 ID 与安装包。

## 构建与导入

Node.js ≥ 22.12。macOS 终端或 Windows PowerShell 中使用相同命令，替换为实际 Desktop checkout：

```sh
npm ci
npm run build -- --desktop-repo /path/to/zenmind-desktop
npm test
npm run smoke -- --desktop-repo /path/to/zenmind-desktop
```

将 `build/mcp-lab.zip` 导入 Desktop 网页应用后启动。macOS / Windows 使用同一 `target:any` 包，运行时无需系统 Node 或 node_modules。Desktop 和 Platform 必须配套支持 `mcp.invoke`；仅更新 ZIP 不能升级宿主。构建记录 SDK SHA256、Desktop revision 与版本，并使用官方 Manifest 和归档校验器检查 ZIP。

## 使用

1. 选择页面 SDK 或托管后端 SDK，两者最终均由 Platform 执行 MCP。
2. 填入真实 HTTP MCP 地址及已知工具名，参数为 JSON 对象。不自动发现工具或安装连接器。
3. 默认宿主 SSO 仅允许 HTTPS，目标服务会收到宿主注入的 ID token，本页面不读取或保存它。无认证测试可选择“不发送身份”，允许 HTTP(S)。容器版 Platform 需要供应服务端身份文件。
4. 点击发送，或使用 Cmd/Ctrl+Enter。查看 `content`、`structuredContent` 和原始 JSON；`isError:true` 单独标为工具业务失败，不伪装成成功。
5. 点击取消结束本次等待。超时、断连与取消都不保证远端副作用未发生；不自动重试，也不提供连接器幂等收据。执行写操作前应自行核对参数，结果未知时先检查远端状态。

请求、结果仅保留在当前页面内存，不建立请求历史或本地数据库；切换通道保留编辑内容，刷新后清空。不接受自定义 token、headers、用户身份或任意 Platform 路由。结果文本使用 textContent 展示，不执行上游 HTML，也不自动下载远端图片或资源。

## 预览与验证

`npm run dev` 默认在 `http://127.0.0.1:4184/` 预览。普通浏览器没有 Desktop SDK，页面明确显示不可用，不模拟成功。端口可通过 PORT 调整：macOS 使用 `PORT=4185 npm run dev`，PowerShell 使用 `$env:PORT=4185` 再启动。

测试使用受控 loopback fixture，覆盖参数、结果分类、后端访问边界、真实生成 SDK、取消不重试和 ZIP SDK 指纹。Electron smoke 使用独立临时 profile 与真实 Desktop Gateway，覆盖页面/后端按钮、业务失败、未知结果、取消、JSON 文本安全、宽窄屏及明暗主题；不调用真实账号或外部服务。证据输出到系统临时目录。Windows 原生 Desktop 导入与交互仍需在 Windows 实机验收。

架构与手工验收见 [设计说明](docs/architecture.md)。不自动导入、提交或部署。
