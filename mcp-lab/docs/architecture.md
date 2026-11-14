# MCP Lab 边界与验收

页面使用 Gateway 同源 `/__desktop/bridge.js` 中的 `mcp.invoke(input,{signal})`；托管后端使用打包时从相同 Desktop checkout 复制的 SDK，并且只消费宿主注入的地址与 backend token。后端固定 `/api/mcp/invoke`，不提供通用 action、URL fetch 或 HTTP proxy。

输入为 `{url,toolName,arguments,auth?}`，auth 默认为 sso，可选择 none。Platform 拥有 MCP 协议、SSO 业务文件读取、出站凭据注入、地址规则及三十秒执行期限。Desktop 拥有应用实例与本地身份校验。Lab 不读取 SSO 文件、续期身份、启动本机 MCP 进程或持久化凭据。

页面通道请求沿用宿主 64 KiB 上限；后端通道上限 256 KiB。后端请求要求 loopback、精确 Origin、自定义应用头和 JSON；转发的公开 Host 与跨站来源拒绝，不允许分享访客继承本机身份。后端启动只使用注入 HOST/PORT，macOS 与 Windows 都是 Node HTTP 网络逻辑，不执行平台专属 Shell。

同一页面只允许一个在途请求，发送后冻结输入和通道，取消或页面离开将 AbortSignal 传到 SDK。受管后端监听请求断开并取消上游；客户端连接断开不会触发自动重放。SSO 不可用与 bridge 不可用按实际错误展示，协议成功但 isError 为真单独显示业务失败，超时和 outcome_unknown 显示结果未知。上游错误正文可能含凭据，后端只向页面返回稳定错误码，不暴露原始错误 message/details、环境变量或 token。

## 手工回归

- macOS / Windows：导入 ZIP、启动，页面和托管后端分别调用未安装的测试 MCP；两通道使用相同参数且切换不自动发送。
- HTTPS 测试 MCP 使用 SSO；退出官网后请求提示身份不可用；none 模式测试 HTTP 服务，不携带 SSO 身份。
- 测试文本、空 content、structuredContent、isError；恶意 HTML 只显示为文本，嵌入资源不自动加载。
- JSON 格式错误、数组参数、URL 凭据/fragment 和非法认证模式不发出业务请求。
- 执行后取消、刷新、关闭页面；测试服务验证收到断开，计数无自动重复。超时或断连后查看结果未知提示，不推断未执行。
- 测试两种通道的服务拒绝和旧宿主方法缺失，显示稳定错误；更新宿主后重新启动应用。
- 明暗主题、键盘 tab/方向键切换响应视图、窄屏编辑和操作；不出现水平溢出。
- 本应用当前交付 Desktop ZIP；Platform 支持容器侧 MCP 执行不代表此应用已经适配 Linux Compose 托管，容器包需要另行配置与验收。
