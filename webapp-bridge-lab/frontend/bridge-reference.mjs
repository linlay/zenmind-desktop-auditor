// Bridge Lab reference: SDK result contracts, not sample business responses.
const contracts = {
  "tool.list": {
    "signature": "Promise<{ items: Array<{ toolName: string; label: string; description: string; options?: Record<string, string[]> }> }>",
    "output": "返回当前部署支持且在 webapp.json 的 platformTools 中声明的工具；空列表是正常返回。options 可含 sizes、modes、voices 或 formats。",
    "scope": "本机页面与受管 Node 后端。",
    "description": "读取可用的直接工具及其选项。"
  },
  "tool.invoke": {
    "signature": "Promise<{ callId: string; image: Blob } | { callId: string; text: string; truncated?: boolean } | { callId: string; audio: Blob }>",
    "output": "图片生成返回 image Blob，图片识别返回 text 和可选的 truncated，语音合成返回 audio Blob。失败时已受理调用的 callId 位于 error.details。",
    "scope": "本机页面与受管 Node 后端，无需启用 Copilot。",
    "prerequisite": "先运行 tool.list 检查当前部署可用的工具和选项。输入图片最多 16 MiB。",
    "description": "直接调用 Agent Platform 模型工具，返回文字或媒体。"
  },
  "mcp.invoke": {
    "signature": "Promise<{ mcp: { content: MCPContent[]; structuredContent?: object; isError?: boolean; [key: string]: unknown } }>",
    "output": "返回原生 MCP 工具结果，保留 content、structuredContent 和 isError。isError:true 是业务失败，不是传输异常；没有 connectorId、CLI exitCode 或 Chat 身份。SSO 缺失返回 sso_identity_unavailable；超时或断连结果可能未知，不能自动重放。",
    "scope": "页面与受管 Node 后端；由 Platform 执行，不依赖本机连接器安装或 Agent。",
    "prerequisite": "升级至支持 mcp.invoke 的 Desktop 和 Platform；填写真实远程 HTTP MCP URL、工具名与参数。默认 SSO 要求 HTTPS 和可用服务端身份；none 不附加 SSO。",
    "description": "按 URL 调用远程 MCP；Platform 自动注入所选宿主身份，页面不接触 ID token，目标 MCP 会收到该凭据。"
  },
  "desktop.capabilities.list": {
    "output": "返回 {bridgeVersion:2, capabilities:[{id,status,declared,permission}]}。available 只表示接口可用，不保证连接器账号、Agent 或业务前置条件已满足。",
    "scope": "页面；backend客户端不提供此可用能力。",
    "prerequisite": "在 Desktop 中打开已安装并运行的本机 WebApp。",
    "signature": "Promise<{ bridgeVersion: number; capabilities: Array<{ id: string; status: string; declared: boolean; permission: string }> }>",
    "description": "读取当前 WebApp 可见能力及其可用、预留和系统权限状态。"
  },
  "desktop.capabilities.has": {
    "output": "返回 boolean。旧宿主没有 agent.execute 时通常返回 false；不应据此自动回退到 chat。",
    "scope": "页面；backend客户端不提供此可用能力。",
    "prerequisite": "在 Desktop 中打开已安装并运行的本机 WebApp。",
    "signature": "Promise<boolean>",
    "description": "检测指定能力是否 available 且 declared=true；内部重新读取能力列表。"
  },
  "desktop.app.getConfig": {
    "output": "直接返回 appConfig 对象，不是完整 manifest，也不包含外层 id、label、version。",
    "scope": "页面；backend客户端不提供此可用能力。",
    "prerequisite": "在 Desktop 中打开已安装并运行的本机 WebApp。",
    "signature": "Promise<Record<string, JSON>>",
    "description": "读取 webapp.json 中非敏感 appConfig 对象。"
  },
  "desktop.app.getUserConfig": {
    "output": "直接返回 Record<string,string|number|boolean>，不是字段定义，也不是 {values:...} 包装。",
    "scope": "页面；backend客户端不提供此可用能力。",
    "prerequisite": "在 Desktop 中打开已安装并运行的本机 WebApp。",
    "signature": "Promise<Record<string, string | number | boolean>>",
    "description": "读取 Desktop 在包外保存的当前应用用户配置值。"
  },
  "desktop.theme.get": {
    "output": "返回 {themeMode:'light'|'dark'|'system', resolvedTheme:'light'|'dark'}。system 不会改写为当前明暗。",
    "scope": "页面；backend客户端不提供此可用能力。",
    "prerequisite": "在 Desktop 中打开已安装并运行的本机 WebApp。",
    "signature": "Promise<{ themeMode: \"light\" | \"dark\" | \"system\"; resolvedTheme: \"light\" | \"dark\" }>",
    "description": "读取持久主题偏好与当前实际明暗状态。"
  },
  "desktop.theme.set": {
    "output": "返回提交后的 {themeMode,resolvedTheme}；保存失败应显示错误，不能自行标记已保存。",
    "scope": "页面；backend客户端不提供此可用能力。",
    "prerequisite": "在 Desktop 中打开已安装并运行的本机 WebApp。",
    "signature": "Promise<{ themeMode: \"light\" | \"dark\" | \"system\"; resolvedTheme: \"light\" | \"dark\" }>",
    "description": "修改整个 Desktop 的主题偏好并持久化。"
  },
  "desktop.locale.get": {
    "output": "返回 {locale:'zh-CN'|'en-US', source:'stored'|'system'|'default'}。",
    "scope": "页面；backend客户端不提供此可用能力。",
    "prerequisite": "在 Desktop 中打开已安装并运行的本机 WebApp。",
    "signature": "Promise<{ locale: \"zh-CN\" | \"en-US\"; source: \"stored\" | \"system\" | \"default\" }>",
    "description": "读取 Desktop 当前语言与偏好来源。"
  },
  "desktop.locale.set": {
    "output": "返回提交后的语言状态。Desktop 界面更新不表示 WebApp 自带词典已同步。",
    "scope": "页面；backend客户端不提供此可用能力。",
    "prerequisite": "在 Desktop 中打开已安装并运行的本机 WebApp。",
    "signature": "Promise<{ locale: \"zh-CN\" | \"en-US\"; source: \"stored\" | \"system\" | \"default\" }>",
    "description": "修改整个 Desktop 的语言设置；WebApp 自行翻译正文。"
  },
  "desktop.requestAccess": {
    "output": "返回 {status:'granted'}，不弹权限确认；不表示连接器账号已登录。无效参数返回 invalid_arguments。",
    "scope": "页面；backend客户端不提供此可用能力。",
    "prerequisite": "应用正在运行，Agent Platform 与 Desktop 本地服务身份可用；官网登录状态不等于本地调用身份。 仅本机页面可调用；新应用无需先调用它再使用其他能力。",
    "signature": "Promise<{ status: \"granted\" }>",
    "description": "兼容已安装旧 SDK；安装已授予公开能力，此方法不会新增授权状态。"
  },
  "desktop.authenticateConnector": {
    "output": "返回 {status:'authorized'|'cancelled'|'failed'}；缺少点击手势抛 user_gesture_required。登录成功不会自动重试原业务操作。",
    "scope": "页面；backend客户端不提供此可用能力。",
    "prerequisite": "应用正在运行，Agent Platform 与 Desktop 本地服务身份可用；官网登录状态不等于本地调用身份。 必须在新的真实点击处理器内直接调用，不能先等待其他异步工作而丢失 userActivation。宿主还会原生确认。",
    "signature": "Promise<{ status: \"authorized\" | \"cancelled\" | \"failed\" }>",
    "description": "在用户点击后请求宿主启动指定连接器的认证流程。"
  },
  "desktop.browser.openExternal": {
    "output": "返回 {opened:true,url}。每应用每分钟最多5次，超限返回 rate_limited。",
    "scope": "页面；backend客户端不提供此可用能力。",
    "prerequisite": "在 Desktop 中打开已安装并运行的本机 WebApp。",
    "signature": "Promise<{ opened: true; url: string }>",
    "description": "用系统浏览器打开用户指定的 HTTP(S) 地址。"
  },
  "desktop.dialog.selectFiles": {
    "output": "返回 {canceled:boolean,files:[{path,name}]}；用户取消时 files为空。此方法不读取文件字节。",
    "scope": "页面；backend客户端不提供此可用能力。",
    "prerequisite": "在 Desktop 中打开已安装并运行的本机 WebApp。",
    "signature": "Promise<{ canceled: boolean; files: Array<{ path: string; name: string }> }>",
    "description": "打开原生文件选择器，只返回用户选中的路径与文件名。"
  },
  "desktop.dialog.selectDirectory": {
    "output": "返回 {canceled:false,path,name} 或 {canceled:true}；不扫描目录、不授权任意磁盘访问。",
    "scope": "页面；backend客户端不提供此可用能力。",
    "prerequisite": "在 Desktop 中打开已安装并运行的本机 WebApp。",
    "signature": "Promise<{ canceled: true } | { canceled: false; path: string; name: string }>",
    "description": "打开原生目录选择器。"
  },
  "desktop.dialog.selectSavePath": {
    "output": "返回 {canceled:false,path,name} 或 {canceled:true}。测试不能把路径选择成功当作文件保存成功。",
    "scope": "页面；backend客户端不提供此可用能力。",
    "prerequisite": "在 Desktop 中打开已安装并运行的本机 WebApp。",
    "signature": "Promise<{ canceled: true } | { canceled: false; path: string; name: string }>",
    "description": "选择一个保存目标；不会替应用写入内容。"
  },
  "desktop.microphone.getPermission": {
    "output": "返回 {permission:'granted'|'denied'|'prompt'|'restricted'|'unavailable'}。unavailable应显示环境不支持，非业务通过。",
    "scope": "页面；backend客户端不提供此可用能力。",
    "prerequisite": "在 Desktop 中打开已安装并运行的本机 WebApp。",
    "signature": "Promise<{ permission: \"granted\" | \"denied\" | \"prompt\" | \"restricted\" | \"unavailable\" }>",
    "description": "读取 macOS / Windows 当前麦克风权限，不开始录音。"
  },
  "desktop.microphone.requestAccess": {
    "output": "返回 {permission}；拒绝抛 permission_denied。macOS可能弹系统授权；Windows使用系统权限状态。",
    "scope": "页面；backend客户端不提供此可用能力。",
    "prerequisite": "在 Desktop 中打开已安装并运行的本机 WebApp。",
    "signature": "Promise<{ permission: \"granted\" | \"denied\" | \"prompt\" | \"restricted\" | \"unavailable\" }>",
    "description": "请求或检查操作系统的麦克风授权。"
  },
  "desktop.microphone.open": {
    "output": "返回 MediaStream。失败可能为 permission_denied、media_unavailable、unavailable；成功取得流不代表已经录制或保存。",
    "scope": "页面；backend客户端不提供此可用能力。",
    "prerequisite": "本机页面可用 navigator.mediaDevices.getUserMedia，且系统授权和音频设备可用。",
    "signature": "Promise<MediaStream>",
    "description": "获得音频 MediaStream；结束后必须释放音轨。"
  },
  "desktop.clipboard.writeText": {
    "output": "返回 {written:true}；通过手动粘贴验收文本。读取剪贴板目前预留，不能用readText做自动回读。",
    "scope": "页面；backend客户端不提供此可用能力。",
    "prerequisite": "在 Desktop 中打开已安装并运行的本机 WebApp。",
    "signature": "Promise<{ written: true }>",
    "description": "把示例文本写入系统剪贴板。"
  },
  "desktop.notification.show": {
    "output": "返回 {shown:true}；需人工确认操作系统实际展示。可能返回 unavailable 或 rate_limited。",
    "scope": "页面；backend客户端不提供此可用能力。",
    "prerequisite": "在 Desktop 中打开已安装并运行的本机 WebApp。",
    "signature": "Promise<{ shown: true }>",
    "description": "展示一条示例通知；点击通知会聚焦应用。"
  },
  "desktop.clipboard.readText": {
    "output": "预期抛出 DesktopBridgeError，code 为 not_supported（旧版为 not_implemented）；此结果表示预留，不表示业务功能通过。",
    "scope": "当前仅为SDK预留，不表示后端或页面业务可用。",
    "prerequisite": "仅用于验证预留接口；当前版本没有正式输入或成功返回契约。",
    "description": "SDK 已预留此方法，当前宿主尚未实现。"
  },
  "desktop.screen.capture": {
    "output": "预期抛出 DesktopBridgeError，code 为 not_supported（旧版为 not_implemented）；此结果表示预留，不表示业务功能通过。",
    "scope": "当前仅为SDK预留，不表示后端或页面业务可用。",
    "prerequisite": "仅用于验证预留接口；当前版本没有正式输入或成功返回契约。",
    "description": "SDK 已预留此方法，当前宿主尚未实现。"
  },
  "desktop.file.reveal": {
    "output": "预期抛出 DesktopBridgeError，code 为 not_supported（旧版为 not_implemented）；此结果表示预留，不表示业务功能通过。",
    "scope": "当前仅为SDK预留，不表示后端或页面业务可用。",
    "prerequisite": "仅用于验证预留接口；当前版本没有正式输入或成功返回契约。",
    "description": "SDK 已预留此方法，当前宿主尚未实现。"
  },
  "desktop.window.getState": {
    "output": "预期抛出 DesktopBridgeError，code 为 not_supported（旧版为 not_implemented）；此结果表示预留，不表示业务功能通过。",
    "scope": "当前仅为SDK预留，不表示后端或页面业务可用。",
    "prerequisite": "仅用于验证预留接口；当前版本没有正式输入或成功返回契约。",
    "description": "SDK 已预留此方法，当前宿主尚未实现。"
  },
  "desktop.window.minimize": {
    "output": "预期抛出 DesktopBridgeError，code 为 not_supported（旧版为 not_implemented）；此结果表示预留，不表示业务功能通过。",
    "scope": "当前仅为SDK预留，不表示后端或页面业务可用。",
    "prerequisite": "仅用于验证预留接口；当前版本没有正式输入或成功返回契约。",
    "description": "SDK 已预留此方法，当前宿主尚未实现。"
  },
  "desktop.window.maximize": {
    "output": "预期抛出 DesktopBridgeError，code 为 not_supported（旧版为 not_implemented）；此结果表示预留，不表示业务功能通过。",
    "scope": "当前仅为SDK预留，不表示后端或页面业务可用。",
    "prerequisite": "仅用于验证预留接口；当前版本没有正式输入或成功返回契约。",
    "description": "SDK 已预留此方法，当前宿主尚未实现。"
  },
  "desktop.window.restore": {
    "output": "预期抛出 DesktopBridgeError，code 为 not_supported（旧版为 not_implemented）；此结果表示预留，不表示业务功能通过。",
    "scope": "当前仅为SDK预留，不表示后端或页面业务可用。",
    "prerequisite": "仅用于验证预留接口；当前版本没有正式输入或成功返回契约。",
    "description": "SDK 已预留此方法，当前宿主尚未实现。"
  },
  "desktop.window.close": {
    "output": "预期抛出 DesktopBridgeError，code 为 not_supported（旧版为 not_implemented）；此结果表示预留，不表示业务功能通过。",
    "scope": "当前仅为SDK预留，不表示后端或页面业务可用。",
    "prerequisite": "仅用于验证预留接口；当前版本没有正式输入或成功返回契约。",
    "description": "SDK 已预留此方法，当前宿主尚未实现。"
  },
  "desktop.camera.getPermission": {
    "output": "预期抛出 DesktopBridgeError，code 为 not_supported（旧版为 not_implemented）；此结果表示预留，不表示业务功能通过。",
    "scope": "当前仅为SDK预留，不表示后端或页面业务可用。",
    "prerequisite": "仅用于验证预留接口；当前版本没有正式输入或成功返回契约。",
    "description": "SDK 已预留此方法，当前宿主尚未实现。"
  },
  "desktop.camera.requestAccess": {
    "output": "预期抛出 DesktopBridgeError，code 为 not_supported（旧版为 not_implemented）；此结果表示预留，不表示业务功能通过。",
    "scope": "当前仅为SDK预留，不表示后端或页面业务可用。",
    "prerequisite": "仅用于验证预留接口；当前版本没有正式输入或成功返回契约。",
    "description": "SDK 已预留此方法，当前宿主尚未实现。"
  },
  "desktop.camera.open": {
    "output": "预期抛出 DesktopBridgeError，code 为 not_supported（旧版为 not_implemented）；此结果表示预留，不表示业务功能通过。",
    "scope": "当前仅为SDK预留，不表示后端或页面业务可用。",
    "prerequisite": "仅用于验证预留接口；当前版本没有正式输入或成功返回契约。",
    "description": "SDK 已预留此方法，当前宿主尚未实现。"
  },
  "desktop.share.open": {
    "output": "预期抛出 DesktopBridgeError，code 为 not_supported（旧版为 not_implemented）；此结果表示预留，不表示业务功能通过。",
    "scope": "当前仅为SDK预留，不表示后端或页面业务可用。",
    "prerequisite": "仅用于验证预留接口；当前版本没有正式输入或成功返回契约。",
    "description": "SDK 已预留此方法，当前宿主尚未实现。"
  },
  "auth.isAvailable": {
    "output": "同步返回boolean；false表示传输缺失，true不表示已登录、已确认或交换接口可用。",
    "scope": "页面；backend客户端不提供此可用能力。",
    "prerequisite": "可在普通浏览器检测；只有符合条件的 Desktop 顶层页面通常会返回true。",
    "signature": "boolean",
    "description": "检查当前页面是否获得宿主会话交换传输。"
  },
  "auth.createSession": {
    "output": "返回 {ok:true}。用户取消是cancelled异常；未登录sign_in_required；接口/Cookie问题可能为exchange_rejected、invalid_cookie、cookie_conflict、exchange_failed。不会返回token或Cookie值。",
    "scope": "页面；backend客户端不提供此可用能力。",
    "prerequisite": "auth.isAvailable()为true，Desktop已登录官网，应用后端真实验签并提供交换接口；用户允许原生确认。普通浏览器和backend客户端没有此入口。",
    "signature": "Promise<{ ok: true }>",
    "description": "通过宿主原生确认向当前应用的同源接口交换受限会话Cookie。"
  },
  "agent.query": {
    "output": "同步返回{text,agentKey,chatId,runId}；background:true返回{accepted:true,chatId,runId}。后台accepted仅表示接受，还需订阅终态。",
    "scope": "本机页面与受管Node后端。",
    "prerequisite": "应用正在运行，Agent Platform 与 Desktop 本地服务身份可用；官网登录状态不等于本地调用身份。 宿主选定的 Agent 可用；调用方不能传入 agentKey。",
    "signature": "Promise<{ text: string; agentKey: string; chatId: string; runId: string } | { accepted: true; chatId: string; runId: string }>",
    "description": "调用宿主选定Agent；支持同步结果或后台运行两种输入形态。"
  },
  "agent.execute": {
    "output": "返回{chatId,status:'success',output}或{chatId,status:'failure',reason}；failure正常resolve。异常包括assistant_agent_unsupported、output_missing/output_invalid、approval_required、assistant_timeout、cancelled。",
    "scope": "本机页面与受管Node后端。",
    "prerequisite": "应用和 Agent Platform 已运行，Desktop 本地服务身份可用。目标必须是有效工具含 result_submit 的 Native Agent；Platform 使用其默认权限档位。",
    "signature": "Promise<{ chatId: string; status: 'success'; output: Record<string, JSON> } | { chatId: string; status: 'failure'; reason: string }>",
    "description": "按JSON Schema获得结构化交卷；业务failure与调用异常分别处理。"
  },
  "agent.observe": {
    "output": "异步迭代{cursor,type,text?,reason?}；可能有text.delta、run.finished等。游标过期event_cursor_expired；解除订阅不会停止Agent。",
    "scope": "本机页面与受管Node后端。",
    "prerequisite": "本应用当前实例已启动后台chat，且Run仍在有界缓存内（最多256事件，保留30分钟）。",
    "signature": "AsyncIterable<{ cursor: number; type: string; text?: string; reason?: string; awaitingId?: string; mode?: string }>",
    "description": "从指定游标读取当前应用后台chat的精简事件，直到终态或主动解除订阅。"
  },
  "agent.interrupt": {
    "signature": "Promise<{ stopped: true }>",
    "output": "宿主确认中断请求已提交；已发生的外部副作用不会回滚。"
  },
  "connector.list": {
    "output": "返回{items:[{connectorId,name}]}；不含adapter、版本或凭据。空目录正常；详情需describe。",
    "scope": "本机页面与受管Node后端。",
    "prerequisite": "应用正在运行，Agent Platform 与 Desktop 本地服务身份可用；官网登录状态不等于本地调用身份。",
    "signature": "Promise<{ items: Array<{ connectorId: string; name: string }> }>",
    "description": "读取当前Platform的连接器使用目录。"
  },
  "connector.describe": {
    "output": "返回Platform描述DTO，包含revision、adapters、components等；宿主不合成业务操作清单。显示实际结构，不假设所有连接器形状相同。",
    "scope": "本机页面与受管Node后端。",
    "prerequisite": "应用正在运行，Agent Platform 与 Desktop 本地服务身份可用；官网登录状态不等于本地调用身份。 用户已选择真实已安装连接器。",
    "signature": "Promise<{ connectorId: string; revision: string; adapters: string[]; components: Array<JSON>; [key: string]: JSON }>",
    "description": "按连接器ID读取原生CLI/MCP执行描述。"
  },
  "connector.invoke": {
    "output": "CLI 通过 exitCode/stdout/stderr 返回执行结果，MCP 返回原生 mcp 结果；resolve 不等于业务成功。",
    "scope": "本机页面与受管Node后端。",
    "prerequisite": "应用正在运行，Agent Platform 与 Desktop 本地服务身份可用；官网登录状态不等于本地调用身份。 用户依据describe选择真实适配器和操作，必要时先认证；应确认操作作用，不能按名字猜测只读。",
    "signature": "Promise<{ connectorId: string; adapter: \"cli\"; exitCode: number; stdout?: string; stderr?: string; [key: string]: JSON } | { connectorId: string; adapter: \"mcp\"; mcp: { isError?: boolean; [key: string]: JSON }; [key: string]: JSON }>",
    "description": "调用连接器CLI argv或MCP工具；返回原生业务结果。"
  },
  "skill.list": {
    "output": "返回{items:[{skillId,name,description?,agentHasSkill}]}；agentHasSkill反映当前宿主选定Agent。空数组是正常结果，不返回技能正文或安装路径。",
    "scope": "本机页面与受管Node后端。",
    "prerequisite": "应用正在运行，Agent Platform 与 Desktop 本地服务身份可用；官网登录状态不等于本地调用身份。 宿主选定的 Agent 可用；调用方不能传入 agentKey。",
    "signature": "Promise<{ items: Array<{ skillId: string; name: string; description?: string; agentHasSkill: boolean }> }>",
    "description": "读取Platform实际技能目录的安全元数据，不要求固定Copilot声明。"
  },
  "skill.describe": {
    "output": "直接返回{skillId,name,description?,agentHasSkill}，不是{item:...}；不存在时skill_not_found。",
    "scope": "本机页面与受管Node后端。",
    "prerequisite": "应用正在运行，Agent Platform 与 Desktop 本地服务身份可用；官网登录状态不等于本地调用身份。 宿主选定的 Agent 可用；调用方不能传入 agentKey。 用户选择一个真实目录技能；该读取不受manifest copilot.references过滤。",
    "signature": "Promise<{ skillId: string; name: string; description?: string; agentHasSkill: boolean }>",
    "description": "读取一个目录技能的安全元数据。"
  },
  "artifact.list": {
    "output": "返回当前应用 Chat 已发布产物清单及可选分页游标；ArtifactMetadata 包含 chatId、runId、artifactId、name 等身份字段。空清单是正常成功。",
    "scope": "本机页面与受管Node后端。",
    "prerequisite": "先由本应用当前实例通过 agent.query 或 agent.execute 创建 Chat，再取得真实已发布的 artifactId。应用重启后旧 Chat 归属不会自动恢复；图片请求返回的 Chat 不保证取得此归属。",
    "signature": "Promise<{ items: Array<ArtifactMetadata>; nextCursor?: string }>",
    "description": "按当前应用拥有的Chat查询真实已发布产物。"
  },
  "artifact.get": {
    "output": "返回匹配 Chat/Run/产物身份的元数据对象，不另包装为 item。元数据由 Platform 返回，附加字段以实际响应为准。",
    "scope": "本机页面与受管Node后端。",
    "prerequisite": "先由本应用当前实例通过 agent.query 或 agent.execute 创建 Chat，再取得真实已发布的 artifactId。应用重启后旧 Chat 归属不会自动恢复；图片请求返回的 Chat 不保证取得此归属。",
    "signature": "Promise<ArtifactMetadata>\nArtifactMetadata = { chatId: string; runId: string; artifactId: string; name: string; mimeType?: string; sizeBytes?: number; sha256?: string; [key: string]: JSON }",
    "description": "读取指定Chat内单个产物的元数据。"
  },
  "artifact.read": {
    "output": "返回ReadableStream<Uint8Array>，最多1MiB，超限artifact_too_large；不是dataBase64对象，也不是贯穿Platform的网络流。",
    "scope": "本机页面与受管Node后端。",
    "prerequisite": "先由本应用当前实例通过 agent.query 或 agent.execute 创建 Chat，再取得真实已发布的 artifactId。应用重启后旧 Chat 归属不会自动恢复；图片请求返回的 Chat 不保证取得此归属。",
    "signature": "Promise<ReadableStream<Uint8Array>>",
    "description": "把有界产物字节返回为ReadableStream。"
  },
  "artifact.open": {
    "output": "返回{opened:true}；需要人工确认真实预览。可能artifact_not_found、artifact_ambiguous、artifact_preview_unavailable。",
    "scope": "页面；backend客户端不提供此可用能力。",
    "prerequisite": "先由本应用当前实例通过 agent.query 或 agent.execute 创建 Chat，再取得真实已发布的 artifactId。应用重启后旧 Chat 归属不会自动恢复；图片请求返回的 Chat 不保证取得此归属。",
    "signature": "Promise<{ opened: true }>",
    "description": "让宿主在WorkPanel打开本应用的已发布产物。"
  },
  "artifact.saveAs": {
    "output": "返回{saved:true}或{cancelled:true}（两个l）；最多1MiB。不会返回绝对保存路径。",
    "scope": "页面；backend客户端不提供此可用能力。",
    "prerequisite": "先由本应用当前实例通过 agent.query 或 agent.execute 创建 Chat，再取得真实已发布的 artifactId。应用重启后旧 Chat 归属不会自动恢复；图片请求返回的 Chat 不保证取得此归属。",
    "signature": "Promise<{ saved: true } | { cancelled: true }>",
    "description": "经系统选择器将本应用产物保存到用户确认的位置。"
  },
  "kanban.boards.list": {
    "output": "返回{items:[{id}],projects:[{id,name,parentId,syncMode}],cloudAvailable}。云离线/零项目应按结果展示，不伪造看板。",
    "scope": "本机页面与受管Node后端。",
    "prerequisite": "应用正在运行，Agent Platform 与 Desktop 本地服务身份可用；官网登录状态不等于本地调用身份。 Desktop Kanban runtime可用。",
    "signature": "Promise<{ items: Array<{ id: string; [key: string]: JSON }>; projects: Array<{ id: string; name: string; parentId?: string; syncMode: string }>; cloudAvailable: boolean }>",
    "description": "读取可用看板和项目投影，云离线时不返回云端缓存。"
  },
  "kanban.issues.list": {
    "output": "返回{items:[{id,projectId,title,status,statusName,priority,syncMode}],nextCursor?,cloudAvailable}。无结果是正常成功。",
    "scope": "本机页面与受管Node后端。",
    "prerequisite": "应用正在运行，Agent Platform 与 Desktop 本地服务身份可用；官网登录状态不等于本地调用身份。 Desktop Kanban runtime可用；默认分页无需用户提供ID。",
    "signature": "Promise<{ items: Array<{ id: string; projectId: string; title: string; status: string; statusName: string; priority: number; syncMode: string }>; nextCursor?: string; cloudAvailable: boolean }>",
    "description": "分页读取问题摘要，可按项目筛选。"
  },
  "kanban.issues.get": {
    "output": "返回{issue:{id,projectId,title,status,statusName,priority,syncMode,description}}。不存在或不可见为issue_not_found；不返回运行路径、Chat授权或附件缓存。",
    "scope": "本机页面与受管Node后端。",
    "prerequisite": "应用正在运行，Agent Platform 与 Desktop 本地服务身份可用；官网登录状态不等于本地调用身份。 已选择真实问题；云问题还需要云连接可用。",
    "signature": "Promise<{ issue: { id: string; projectId: string; title: string; status: string; statusName: string; priority: number; syncMode: string; description?: string } }>",
    "description": "读取一个当前可见问题的受限详情。"
  },
  "automation.list": {
    "output": "预期抛出 DesktopBridgeError，code 为 not_supported（旧版为 not_implemented）；此结果表示预留，不表示业务功能通过。",
    "scope": "当前仅为SDK预留，不表示后端或页面业务可用。",
    "prerequisite": "仅用于验证预留接口；当前版本没有正式输入或成功返回契约。",
    "description": "SDK 已预留此方法，当前宿主尚未实现。"
  },
  "automation.get": {
    "output": "预期抛出 DesktopBridgeError，code 为 not_supported（旧版为 not_implemented）；此结果表示预留，不表示业务功能通过。",
    "scope": "当前仅为SDK预留，不表示后端或页面业务可用。",
    "prerequisite": "仅用于验证预留接口；当前版本没有正式输入或成功返回契约。",
    "description": "SDK 已预留此方法，当前宿主尚未实现。"
  },
  "automation.create": {
    "output": "预期抛出 DesktopBridgeError，code 为 not_supported（旧版为 not_implemented）；此结果表示预留，不表示业务功能通过。",
    "scope": "当前仅为SDK预留，不表示后端或页面业务可用。",
    "prerequisite": "仅用于验证预留接口；当前版本没有正式输入或成功返回契约。",
    "description": "SDK 已预留此方法，当前宿主尚未实现。"
  },
  "automation.update": {
    "output": "预期抛出 DesktopBridgeError，code 为 not_supported（旧版为 not_implemented）；此结果表示预留，不表示业务功能通过。",
    "scope": "当前仅为SDK预留，不表示后端或页面业务可用。",
    "prerequisite": "仅用于验证预留接口；当前版本没有正式输入或成功返回契约。",
    "description": "SDK 已预留此方法，当前宿主尚未实现。"
  },
  "automation.pause": {
    "output": "预期抛出 DesktopBridgeError，code 为 not_supported（旧版为 not_implemented）；此结果表示预留，不表示业务功能通过。",
    "scope": "当前仅为SDK预留，不表示后端或页面业务可用。",
    "prerequisite": "仅用于验证预留接口；当前版本没有正式输入或成功返回契约。",
    "description": "SDK 已预留此方法，当前宿主尚未实现。"
  },
  "automation.resume": {
    "output": "预期抛出 DesktopBridgeError，code 为 not_supported（旧版为 not_implemented）；此结果表示预留，不表示业务功能通过。",
    "scope": "当前仅为SDK预留，不表示后端或页面业务可用。",
    "prerequisite": "仅用于验证预留接口；当前版本没有正式输入或成功返回契约。",
    "description": "SDK 已预留此方法，当前宿主尚未实现。"
  },
  "automation.remove": {
    "output": "预期抛出 DesktopBridgeError，code 为 not_supported（旧版为 not_implemented）；此结果表示预留，不表示业务功能通过。",
    "scope": "当前仅为SDK预留，不表示后端或页面业务可用。",
    "prerequisite": "仅用于验证预留接口；当前版本没有正式输入或成功返回契约。",
    "description": "SDK 已预留此方法，当前宿主尚未实现。"
  },
  "automation.runs.list": {
    "output": "预期抛出 DesktopBridgeError，code 为 not_supported（旧版为 not_implemented）；此结果表示预留，不表示业务功能通过。",
    "scope": "当前仅为SDK预留，不表示后端或页面业务可用。",
    "prerequisite": "仅用于验证预留接口；当前版本没有正式输入或成功返回契约。",
    "description": "SDK 已预留此方法，当前宿主尚未实现。"
  },
  "automation.runs.get": {
    "output": "预期抛出 DesktopBridgeError，code 为 not_supported（旧版为 not_implemented）；此结果表示预留，不表示业务功能通过。",
    "scope": "当前仅为SDK预留，不表示后端或页面业务可用。",
    "prerequisite": "仅用于验证预留接口；当前版本没有正式输入或成功返回契约。",
    "description": "SDK 已预留此方法，当前宿主尚未实现。"
  },
  "agent.list": {
    "signature": "Promise<{ items: Array<{ agentKey: string; name: string; role?: string }>; defaultAgentKey: string }>",
    "output": "返回可用智能体的安全元数据和宿主默认 agentKey，不返回提示词、凭据或本机路径。"
  },
  "agent.upload": {
    "signature": "Promise<{ chatId: string; upload: { type: \"file\"; id: string; name: string; url: string; mimeType: string; sizeBytes: number } }>",
    "output": "省略 chatId 时由 Platform 创建并返回 canonical Chat；上传仅登记附件，不代表已发布产物。"
  },
  "agent.resource.read": {
    "signature": "Promise<ReadableStream<Uint8Array>>",
    "output": "SDK 返回有界字节流，宿主上限 16 MiB；Lab 测试页最多读取 1 MiB。"
  },
  "agent.steer": {
    "signature": "Promise<{ accepted: boolean; status: string; runId: string; steerId: string; detail?: string }>",
    "output": "accepted 仅表示追加指令已被接受；继续观察原 Run 的终态。"
  },
  "agent.send": {
    "signature": "Promise<{ mailId: string; chatId: string; delivery: string; status: string; runId?: string; ignoredOptions?: string[]; error?: Record<string, JSON> }>",
    "output": "返回 mailbox 投递回执，不代表执行完成；runId 可能指向排队或新 Run，不自动订阅。"
  },
  "agent.submit": {
    "signature": "Promise<{ accepted: boolean; status: string; chatId: string; runId: string; awaitingId: string; submitId?: string; continued: boolean; errorCode?: string; detail?: string }>",
    "output": "param 和 params 必须二选一，响应说明回答是否被接受及是否继续运行。"
  },
  "desktop.chat.open": {
    "signature": "Promise<{ chatId: string; status: \"opened\" }>",
    "output": "回执只表明请求已交给宿主，仍需确认历史界面实际打开。"
  },
  "desktop.chat.embed": {
    "signature": "Promise<{ chatId: string; status: \"embedded\" | \"hidden\" }>",
    "output": "返回实际 Chat 与挂载回执。时间线内容需人工核对。",
    "prerequisite": "仅当前本机主工作区 WebApp 可用。Chat 必须由本应用实例取得。",
    "example": { "chatId": "<本实例 Chat ID>", "viewId": "<该视图的 UUID>", "revision": 1, "bounds": { "x": 64, "y": 100, "width": 680, "height": 360, "viewportWidth": 940, "viewportHeight": 720 } }
  },
  "desktop.copilot.get": {
    "signature": "Promise<{ open: boolean }>",
    "output": "返回当前应用实际显示的 Copilot 面板状态。",
    "prerequisite": "仅当前本机主工作区 WebApp 可用。"
  },
  "desktop.copilot.open": {
    "signature": "Promise<{ open: true }>",
    "output": "幂等打开当前应用的 Copilot，不新建或重置会话。"
  },
  "desktop.copilot.close": {
    "signature": "Promise<{ open: false }>",
    "output": "关闭当前应用的 Copilot，不中断正在执行的 Run。"
  }
};
const required = {
 'agent.query':['message'], 'agent.execute':['message','outputSchema'], 'agent.upload':['file'],
 'agent.resource.read':['chatId','file'], 'agent.observe':['runId'], 'agent.steer':['runId','message'], 'agent.send':['runId','message'], 'agent.submit':['runId','awaitingId'], 'agent.interrupt':['runId'], 'agent.interrupt':['runId'],
 'mcp.invoke':['url','toolName','arguments'], 'tool.invoke':['toolName','arguments'],
 'connector.describe':['connectorId'], 'connector.invoke':['connectorId','adapter'], 'skill.describe':['skillId'],
 'artifact.list':['chatId'], 'artifact.get':['chatId','artifactId'], 'artifact.read':['chatId','artifactId'], 'artifact.open':['chatId','artifactId'], 'artifact.saveAs':['chatId','artifactId'],
 'kanban.issues.get':['issueId'], 'desktop.capabilities.has':['capability'], 'desktop.requestAccess':['capability'], 'desktop.authenticateConnector':['connectorId'],
 'desktop.theme.set':['themeMode'], 'desktop.locale.set':['locale'], 'desktop.chat.open':['chatId'], 'desktop.chat.embed':['chatId','viewId','revision','bounds'], 'desktop.browser.openExternal':['url'], 'desktop.clipboard.writeText':['text'], 'desktop.notification.show':['title'], 'auth.createSession':['exchangePath']
};
const types = { viewId:'string', revision:'number', bounds:'{ x, y, width, height, viewportWidth, viewportHeight } | null', auth:'\"sso\" | \"none\"',agentKey:'string',message:'string',chatId:'string',runId:'string',requestId:'string',steerId:'string',submitId:'string',awaitingId:'string',uploadIds:'string[]',skillIds:'string[]',background:'boolean',input:'JSON',outputSchema:'JSON Schema',file:'string',name:'string',cursor:'number | string',limit:'number',artifactId:'string',connectorId:'string',adapter:'"cli" | "mcp"',args:'string[]',component:'string',toolName:'string',arguments:'object',idempotencyKey:'string',credentialRevision:'string',skillId:'string',issueId:'string',param:'object',params:'object[]',capability:'string',themeMode:'"light" | "dark" | "system"',locale:'"zh-CN" | "en-US"',url:'string',multiple:'boolean',filters:'Array<{name:string,extensions:string[]}>',suggestedName:'string',title:'string',body:'string',text:'string',exchangePath:'string',operation:'string',prompt:'string',negativePrompt:'string',width:'number',height:'number',count:'number',strength:'number',seed:'number',preserveComposition:'boolean',edgeMode:'string',source:'Blob',mask:'Blob',signal:'AbortSignal',constraints:'MediaTrackConstraints' };
const defaults = { auth:'sso',agentKey:'宿主当前默认智能体',background:'false',cursor:'0（事件观察）',multiple:'false',input:'省略',signal:'省略',uploadIds:'[]',name:'File.name 或 attachment.bin',constraints:'echoCancellation:true, noiseSuppression:true' };
export const agentAliases = Object.freeze({});
export function referenceFor(method) {
 const path=agentAliases[method.path] || method.path, contract=contracts[path];
 if(method.mode==='reserved') return { ...method,parameters:[],signature:'Promise<never>',output:'当前未实现，无成功返回值。调用抛 DesktopBridgeError，code 为 not_supported（旧版为 not_implemented）。',scope:'预留接口',description:method.note };
 if(!contract?.signature) throw Error('Missing bridge output contract: '+method.path);
 const parameters=method.parameters.filter(p=>!(path==='agent.upload'&&p.name==='text')).map(p=>({ ...p, type: path==='agent.upload'&&p.name==='file'?'Blob':types[p.name] || 'JSON', requirement:(required[path]||[]).includes(p.name)?'必填':['prompt','param','params','component','toolName','arguments','args','source','mask'].includes(p.name)?'条件必填':'可选', defaultValue:path.startsWith('artifact.')&&p.name==='cursor'?'省略（使用 nextCursor）':defaults[p.name]||'—',description:p.name==='text'&&path==='desktop.clipboard.writeText'?'要写入系统剪贴板的文本。':p.description }));
 if(path==='mcp.invoke') for(const parameter of parameters) {
  if(parameter.name==='url') parameter.description='远程 MCP HTTP 入口，无需注册或安装。SSO 仅 HTTPS；none 可 HTTP(S)。禁止凭据和 URL fragment。';
  if(parameter.name==='toolName') parameter.description='服务实际提供的 MCP 工具名；可直接填写，无需 connector.describe。';
  if(parameter.name==='auth') parameter.description='省略为 sso，由 Platform 注入当前 ID token；none 不注入。调用方不能自带 token 或 headers。';
 }
 if(path==='tool.invoke') for(const parameter of parameters) {
  if(parameter.name==='toolName') {
   parameter.type='"image_generate" | "vision_recognize" | "speech_generate"';
   parameter.description='使用 tool.list 返回的真实工具名。';
  }
  if(parameter.name==='arguments') parameter.description='图片生成 { prompt, size? }；图片识别 { image: Blob, mode?, prompt? }；语音合成 { text, voice?, format? }。选项来自 tool.list。';
 }
 if(path==='agent.upload') parameters.find(p=>p.name==='file').description='用户提供的 Blob / File，最大 64 MiB。Lab 卡片的 text 只是构造文本 Blob 的测试辅助字段。';
 const extra=path.startsWith('artifact.')?['runId',...(path==='artifact.list'?['cursor','limit']:[])]:[];
 for(const name of extra) if(!parameters.some(p=>p.name===name))parameters.push({name,type:types[name],requirement:'可选',defaultValue:'省略',description:name==='runId'?'进一步限定产物所属 Run，不能用它改变 Chat 归属。':name==='cursor'?'使用上次返回的 nextCursor。':'每页数量，宿主校验范围。'});
 const description=method.note || contract.description || (path==='auth.isAvailable'?'同步检测访问者自己的 Desktop 认证 bridge 是否可用，true 不表示已登录。': '通过当前应用实例的受限 SDK 读取或执行该能力。');
 return {...method,...contract,parameters,description,scope:path.startsWith('desktop.') || path.startsWith('auth.') ? (path.startsWith('auth.')?'仅访问者 Desktop 的页面认证 bridge；不提供给托管后端。':'仅本机页面 SDK；不提供给托管后端。') : contract.scope||'本机页面与 Desktop 托管后端（以宿主能力为准）',output:contract.output||'返回上方声明的实际结果，异常抛出 DesktopBridgeError。'};
}
