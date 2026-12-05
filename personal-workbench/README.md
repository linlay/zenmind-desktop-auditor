# 个人工作台

ZenMind Desktop Auditor 下的独立子项目，聚合 AI 自选股、上海天气、待办、督办、邮件和一键工作入口。

## 工程结构

```text
webapp.json  应用清单
backend/     Node 后端
frontend/    构建生成的静态页面及资源
platform/    随包发布的 Platform 资源，当前为空
dist/        ZIP、Desktop 兼容包暂存、历史产物
```

前端源码、构建工具、依赖、测试和设计文档集中在隐藏的 `.dev/` 目录。

## 0.1.28 工程根运行与公开访问

顶部主题和语言图标改为直接切换按钮，不再弹出菜单。主题仅在白天与黑夜之间切换；宿主原为跟随系统时，首次点击切到当前明暗的另一种固定主题。语言在简体中文与 English 之间切换。沿用 36px 按钮和宿主设置保存流程。

## 0.1.26：紧凑布局与 Copilot 状态同步

移除顶部重复的“工作台总览”标题，收起导航时保留 16px 窗口边距；主题和语言改为 36px 图标选择器，保留原生菜单、键盘操作和悬停说明。Copilot 按钮每次切换前通过新版 Desktop 的 `desktop.copilot.get()` 回读真实显示状态，支持用户从 Dock 内关闭后直接重新打开；需要配套更新 Desktop。

清理未被当前入口引用的 48 个模板 UI 组件和 8 个直接依赖，保留网页版工具链。`node_modules` 从约 628 MiB 降至 526 MiB，移除 72 个依赖包。左右侧栏开关统一使用 32px 按钮和 18px 图标；英文主标题缩为 16px，问候语与 Refresh 按钮精简，问候区域减少上下留白，更新时间只显示时分，悬停查看完整日期。

安装包：`dist/legacy/release/personal-workbench-0.1.26.zip`。 ZIP 为 212,953 字节（约 208 KiB），共 22 个文件。构建、45 项回归、Desktop 官方目录/归档校验与 CRC 检查通过；界面已通过隔离 Electron 检查，尚未在实际 Desktop 中导入验证。需要配套运行提供 `desktop.copilot.get()` 的新版 Desktop。

## 0.1.25：Header Copilot 开关

顶部最右侧的分栏图标通过页面 SDK 的 `desktop.copilot.open()` / `close()` 控制当前工作台的 Copilot，成功响应后更新按钮状态，请求期间禁止重复点击。需要新版 Desktop 主工作区；宿主不可用、应用禁用 Copilot 或调用失败时显示提示。窄屏保留入口，文案跟随 Desktop 语言。验证沿用下方隔离 Electron 测试，包含官方 bridge 的开关请求、失败与重试；安装包：`dist/legacy/release/personal-workbench-0.1.25.zip`。 ZIP 为 230,357 字节（约 225 KiB），展开后约 804 KiB，共 22 个文件。TypeScript、45 项回归、隔离 Electron 界面检查、Desktop 官方目录/归档校验与 ZIP CRC 检查通过；尚未在实际 Desktop 中导入本包验证。

### 开发依赖

`.dev/node_modules/` 包含 Vite、TypeScript 和原有 Sites 工具链，仅用于本地开发。标准发布包收录根级清单、已构建的前端和可独立运行的 Node 后端。

## 0.1.23：顶部标题与侧栏对齐

顶部只保留“工作台总览 / Overview”，移除“我的空间 / My space”及分隔箭头。空间允许时标题与操作控件保持一行，空间不足才换行；取消按窗口宽度强制分行。侧栏标题卡、导航按钮、快捷入口和天气卡片使用统一的左右 14px 留白，卡片与按钮填满同一内容宽度。

安装包：`dist/legacy/release/personal-workbench-0.1.23.zip`。本版继续包含 Desktop 主题与语言切换、整页 i18n 和较透明的深色卡片；依赖包含四个主题/语言动作的新版 Desktop。

发布前通过 TypeScript、45 项回归测试、隔离 Electron 界面检查及 Desktop 官方包目录校验。界面检查覆盖中英文、侧栏卡片边线、侧栏收起和移动抽屉；用户任务及已编辑草稿保持原文。ZIP 在提交后由发布脚本生成并校验路径与 CRC；尚未在实际 Desktop 中导入本包验证。

## 0.1.22：工作台 i18n 与顶部布局

工作台跟随 Desktop 的 `zh-CN` / `en-US` 设置切换整页文案，覆盖导航、概览、天气、行情、待办、督办、演示邮件、弹窗、错误与状态提示。日期显示使用当前语言并保留上海时区。新建草稿和海报模板使用当前语言；用户输入、已有草稿及企微业务内容保持原文，切换不重载页面。

主题与语言选择器在宽窗口下统一为 196px，管理按钮统一为 132px；通知与头像作为一组排列。窄窗口按组换行，小屏幕保持单个选择器的固定宽度。语言由宿主成功读取或保存的结果更新，保存失败不会切换工作台语言。

共享语言状态位于 `components/workbench-i18n.tsx`，英文词条位于 `lib/locales/en-US.json`，中文原文作为词条键。动态状态使用 `message(key, values)` 保存原始键，在渲染时翻译，避免已显示的状态停留在旧语言；不要把用户或连接器内容直接当作词条翻译。

安装包：`dist/legacy/release/personal-workbench-0.1.22.zip`。需要运行包含主题与语言动作的新版 Desktop（提交 `05c54f42` 或后续版本）。验证使用 `npm run typecheck`、`npm test` 和下方 Electron 界面测试；新增检查整页与弹窗语言、固定顶部尺寸、原任务与编辑草稿保留。

发布验证：TypeScript、45 项回归测试、隔离 Electron 界面测试、Desktop 官方目录/ZIP 校验及 CRC 检查全部通过。包内版本和中英文文案、固定控件宽度已核对；尚未在实际 Desktop 中导入本包验证。

## 0.1.21：在工作台切换 Desktop 主题与语言

顶部管理按钮旁新增主题与语言选择器，直接调用 Desktop SDK 的四个 get/set 动作，修改并保存整个 Desktop 的白天/黑夜/跟随系统偏好和简体中文/English 语言。首次打开、回到页面及系统明暗变化时回读宿主设置；保存失败保留原选项并允许重试，不把局部切换伪装为宿主保存成功。窄窗口中入口继续显示。

需要运行包含 WebApp 主题与语言动作的新 Desktop（提交 `05c54f42` 或后续版本）。旧宿主或普通网页会显示提示并禁用选择器。工作台业务正文目前仍为中文，语言选择器修改 Desktop 语言及选择器自身文案。深色卡片继续使用 76% 背景不透明度。安装包：`dist/legacy/release/personal-workbench-0.1.21.zip`。

验证：TypeScript、构建与安装包校验、41 项后端回归通过。构建后可使用相邻 Desktop 的 Electron 运行 `.dev/tests/desktop-preferences.electron.cjs`；macOS 命令为 `env -u ELECTRON_RUN_AS_NODE ../../zenmind-desktop/node_modules/.bin/electron .dev/tests/desktop-preferences.electron.cjs`。测试使用官方 SDK 和隔离宿主，覆盖两种语言、三种主题、保存失败、过期读取、外部设置回读、旧宿主提示及宽窄窗口布局，截图与结果写入 `dist/qa/desktop-preferences`；尚未在实际 Desktop 中导入本包验证。

## 0.1.20：深色卡片再增加一点透明度

深色卡片背景不透明度从 82% 再降到 76%，继续沿用原文字颜色与玻璃模糊效果。安装包：`dist/legacy/release/personal-workbench-0.1.20.zip`。

## 0.1.19：深色卡片透明度微调

深色模式下的概览卡片、工作面板、天气卡片和快捷入口，背景不透明度从 88% 降到 82%，让宿主背景稍微多透出一点；浅色模式、文字颜色与玻璃模糊效果保持原样。安装包：`dist/legacy/release/personal-workbench-0.1.19.zip`。

## 0.1.18：后端统一企微业务

Desktop 页面 SDK 与托管后端 SDK 均支持连接器执行。本工作台选择后端方案：页面经 `/api/wecom` 请求账号检测、日程/督办同步、详情和提醒；Node 后端使用宿主注入的 SDK token 调用连接器，拥有 SQLite 缓存和发送回执。页面仍通过 Desktop SDK 发起登录、打开文档和 AI 草稿/产物交互。

升级保留原 SQLite schema、个人待办和每日提醒幂等键；unknown/succeeded 回执继续阻止重复发送。页面不再上传企微缓存或自行完成发送回执。个人数据与发送 API 当前只接受本机页面的显式 JSON 请求，远程访问尚未定义用户授权，不继承本机企微账号。关闭页面不会中断已进入后端的业务流程；周期刷新仍由前台每五分钟触发，未新增无人值守调度。

需要包含后端 connector scope 的新版 Desktop，旧宿主会拒绝调用。更新宿主并重启工作台后生效。安装包为 `dist/legacy/release/personal-workbench-0.1.18.zip`。开发构建先运行 `npm run build:backend`，从唯一 TypeScript 业务源生成 Node 模块；官方 SDK 副本位于 `backend/desktop-bridge.mjs`。

## 0.1.17：SQLite 与连接同步

个人待办和提醒回执迁入 SQLite，旧 localStorage 自动幂等导入并保留备份。企微日程、督办和会议详情按账号保存缓存；天气、股票使用持久缓存并明确标注过期回退。连接管理先测试实际身份，仅认证失效时显示登录。前台日程和督办每五分钟同步，失败退避，关闭页面停止。

安装版数据库为 `WEBAPP_DATA_DIR/workbench.sqlite`；独立开发在系统用户应用数据目录保存。设置仍由 Desktop JSON 管理，凭据仍归连接器。迁移与边界见 [SQLite 与连接同步规划](.dev/docs/SQLite与连接同步规划.md)。安装包：`dist/legacy/release/personal-workbench-0.1.17.zip`。

## 0.1.15：精简督办概览

取消“链接中的待办视图”选择入口，督办统一读取当前用户的全部未完成事项，群提醒覆盖全员未完成事项。未完成与待办数量改为紧凑行内统计，与最新五条排序说明共用一行，窄屏自动换行。

## 0.1.14：工作区顺序与独立刷新

问候区不再包裹卡片，右侧集中连接/刷新和最后更新时间，成功后不再显示用户姓名提示。四个概览卡片置于问候下方；内容依次为日程/会议、督办、个人待办、自选股、一键工作、邮件。天气移到左侧导航，改为紧凑三日列表。日程和督办标题分别提供独立刷新按钮；日期切换继续自动查询。督办文档在 Desktop 内通过 desktop.browser.openExternal 明确打开系统浏览器，普通网页保留标准链接。安装包为 `dist/legacy/release/personal-workbench-0.1.14.zip`。

## 0.1.13：统一界面与连接管理

Header 改为圆角玻璃容器，集中提供后台管理和连接管理；连接管理整合企微登录、看板及数据来源。督办统一命名为“我的督办”，群提醒归入“一键工作”的发送督办提醒入口。“我的工作”隐藏服务商细节，刷新按钮旁显示最后更新时间，日期切换自动查询当天会议与日程；所有弹窗取消渐影、缩放和背景模糊动画。移除首页冗余说明，统一深色模式下的数据文字、表单与卡片对比度。会议与日程、督办条目统一两行，保留开始/结束时间、类型、地点、发起人及会议入口，长内容截断并保留悬停全文。安装包：`dist/legacy/release/personal-workbench-0.1.13.zip`。

### 应用设置

在 Desktop 的应用设置中选择个人工作台，可配置提醒群名称或 chatId、督办文档链接、子表、视图、六个字段名称及未完成状态，以及天气城市/经纬度、自选股。默认值沿用当前工作台。填写 chatId 后优先精确匹配当前账号可访问的群，不会回退到同名群；不填写时按群名精确匹配，同名歧义会提示。

自选股每行格式为 `证券 ID|显示名称|分类`，例如 `105.NVDA|英伟达|chip`；分类支持 `chip`、`model`、`other`。最多 20 只。天气城市名称仅用于展示，实际查询使用经纬度；工作台日程及日期仍统一使用上海时间。

保存配置时 Desktop 自动重启正在运行的工作台后端；重新打开工作台以同步全部展示。督办刷新和发送前都会重新读取设置。每日提醒继续按账号与日期去重，修改群或文档不会解除当天的发送标记。配置不符合业务格式时明确提示，不发送到默认群。

## 0.1.12：安装即信任

移除 Manifest 的 desktopBridge 权限声明和读取、发送前的 requestAccess 调用。需配合采用安装即信任模型的 Desktop；企微账号登录仍由连接器提供。试用安装包为 `dist/legacy/release/personal-workbench-0.1.12.zip`。

## 0.1.11：通用 CLI 执行（历史记录）

工作台直接传 WeCom CLI argv，已移除 operationId、业务 operation 声明和 Platform 参数映射依赖。Manifest 使用 desktopBridge.version:2 与 connectorExecution；首次使用按 wecom/cli 申请执行许可，该权限可读写及发送消息。企微业务 JSON、身份文本、SQL 和提醒文案全部在工作台解析/生成。

配套 Desktop 与 Platform 必须同步升级，旧读取权限不自动扩大。个人待办、东方财富直连和 mock 邮件保持 0.1.10 行为。发送按钮保持每日标记与 Platform 幂等键，账号版本在一次业务流程中连续传递；未知结果不会自动重发。

安装包：`dist/legacy/release/personal-workbench-0.1.11.zip`。具体接口和删除清单见 [本次接口评审记录](INTERFACE-REVIEW-0.1.11.md)。源码和安装包已生成，Desktop 实际安装仍需导入本包并更新宿主服务。

## 0.1.10：个人待办、企微督办与东方财富行情

- 我的待办：空列表开始，用户自行新增、完成、撤销完成；保存在当前工作台 localStorage。升级仅迁移旧版用户自行新增的 t-UUID 条目，旧演示存储不删除。存储失败提示仅会话保留，不静默覆盖无法解析的数据。
- MasterZ 的督办：替换示例跟进卡片，沿用此前企微文档及当前用户筛选，显示未完成数量与最新 5 条。完成状态以企微文档为准，不提供本地假完成操作。群提醒仍覆盖当前范围的全员未完成事项，开发中没有发送真实消息。
- 邮件继续 mock。
- 股票：新增工作台自身 `GET /api/stocks`，Node 后端直连东方财富网站接口，固定四只自选，显示最近行情及 20 个交易日不复权收盘走势；每分钟刷新和缓存、并发合并、9 秒超时、响应大小限制、逐只错误。无模型、无股票连接器，也未新增 Desktop / Platform 接口。

安装包：`dist/legacy/release/personal-workbench-0.1.10.zip`。本次仅修改工作台；Desktop / Platform 的 operationId 方案保持原状，通用 CLI 方案尚待用户评审。企微功能仍依赖先前已合入的接口，本次没有切换执行契约。

校验：20 项测试、TypeScript 与 Desktop 前端构建通过；Node 后端真实取得四只自选行情和日线。浏览器验证新增待办、完成及刷新后状态保留。尚未在 Desktop 中导入本包或重新验证真实企微读取。

东方财富为网站接口，本项目未取得稳定性承诺；界面标明数据可能延迟，显示上游行情时间，失败不回退演示价格。来源：[东方财富行情](https://quote.eastmoney.com/us/NVDA.html)。

以下为历史版本说明，以本节当前行为为准。

## 0.1.9 企微工作区

新版支持今日会议/日程、当前企微用户的未完成数量和最新五条，以及一键向 agent gateway 群发送今日督办提醒。通过 Desktop → Platform → 现有 CLI 直连，不使用模型。详细契约、验证和限制见 [接口评审](INTERFACE-REVIEW-0.1.9.md)。

安装包：`dist/legacy/release/personal-workbench-0.1.9.zip`。需要配套新版 Desktop 与 Platform；首次在页面登录企微并允许读取，发送时独立允许写入。真实群消息没有在开发测试中发送。

## 本地运行

需要 Node.js 22.13 或更高版本；独立 Platform 宿主使用 Node 24。已有 `frontend/` 构建产物时，从工程根执行 `npm start`，浏览器打开 `http://127.0.0.1:5177/` 即可使用。`HOST` 和 `PORT` 可指定本地环回地址及端口。

有 `.dev/` 开发源码时，先执行 `npm --prefix .dev ci`，再用 `npm run dev` 从源码构建并启动，或用 `npm run build` 只构建静态产物。已有 Sites 工作流使用 `dev:sites`、`build:sites` 和 `start:sites`。

WebApp 采用公开访问，Manifest 声明 `authentication.mode = none`。公开访问的待办保存在当前浏览器，天气及行情使用同源 API。独立本机开发和 Desktop 托管入口沿用 SQLite；优先使用宿主或环境变量指定的 `WEBAPP_DATA_DIR`，否则沿用先前的系统用户应用数据目录。企微、Copilot 和主题等能力仍取决于 Desktop SDK、宿主会话与连接器账号授权。

## 第一版能力

- 关注英伟达 NVDA、寒武纪 688256、智谱 02513 和 MiniMax 00100，可按 AI 芯片 / 大模型筛选并打开官方资料。
- 股票价格、涨跌幅与曲线均为固定演示数据，界面明确标注，尚未接入实时行情。
- 上海天气通过服务端调用 Open-Meteo，显示今天起连续三天预报、当前温度、湿度与风速；每 15 分钟刷新，失败时显示错误与重试，已有当日数据时标记为上次预报。
- 待办支持新增、勾选与筛选；督办支持生成跟进草稿、标记完成和撤销。
- 示例收件箱支持阅读、标记已读和回复草稿；未连接真实邮箱，不会读取或发送真实邮件。
- 日报、海报、纪要、周报、邮件回复、今日计划六个快捷按钮提供可编辑模板；文本可复制或下载，海报可下载为 SVG。
- 待办、督办完成状态、邮件已读状态存储在当前浏览器的 localStorage，不跨设备同步。其他草稿仅保留在当前页面会话中。
- 支持响应式布局、键盘导航和减弱动画偏好。

## 数据与接口

`GET /api/weather`：代理 Open-Meteo，9 秒超时、日期与数值校验、5 分钟缓存；上游不可用返回 503。无需 API 密钥。

天气来源：[Open-Meteo](https://open-meteo.com/)。股票代码参考公司及交易所资料，链接存放在 `.dev/lib/workbench.ts`；演示价格没有行情来源。

`.dev/lib/workbench.ts` 包含演示数据及草稿生成逻辑；`.dev/app/workbench.tsx` 为界面，`.dev/app/globals.css` 为主题与响应式样式。

可选 WebMCP 在浏览器提供 `document.modelContext` 时注册 `get_workbench_summary` 和 `set_demo_tasks_completed`。当前环境未提供受支持的 WebMCP 验证上下文，尚未验证浏览器注册与端到端调用。

## 校验

```sh
npm run typecheck
npm test
npm run build
```

尚未对接行情提供方、任务系统、真实邮箱或生成模型；快捷工作不代表自动发送或真实 AI 生成。

## WebApp ZIP

| 用途 | 文件 |
| --- | --- |
| Desktop 导入 | [0.1.26 安装包](dist/desktop/personal-workbench-0.1.26.zip)，ZIP 只有一个 `webapp-fce2cc7b63e1b57b/` 顶层目录 |
| Agent Platform | [0.1.28 标准包](dist/platform/personal-workbench-0.1.28.zip)，ZIP 根级是 `webapp.json`、`frontend/`、`backend/` 和 `platform/` |

重新打包已有静态产物时，使用 Agent Platform 0.5.79 或更新版本的官方 CLI，并将 `agent-platform` 加入 PATH。

```sh
npm run package:platform
agent-platform webapp check --source dist/platform/personal-workbench-0.1.28.zip
```

有开发源码时，`npm run package:webapp` 会先重建静态产物，再调用同一个 Platform 打包入口。解包 Platform ZIP 后，从清单所在目录执行 `node backend/server.mjs --serve-frontend` 即可启动。

Desktop 兼容目录由 `npm run prepare:desktop` 生成。已有的 [0.1.28 兼容目录](dist/desktop/desktop-app-xAHENZ/) 通过 Desktop 目录校验，保留现有安装的 ID、托管模式、后端入口和配置字段。Desktop 的 `webapp.package.build` 从该目录生成安装归档，再由 `webapp.package.validate` 校验。

## Desktop 透明外观

安装包 0.1.4 在 Desktop 的本地 Electron 页面中启用透明外观：页面画布透明，工作区保留轻薄底色，左侧栏底层透明，导航与说明文字使用局部半透明阅读底色，顶部栏与内容卡片采用半透明背景；弹窗与移动导航保留独立阅读底色。背景图片始终由 Desktop 绘制，工作台不读取、复制或自行铺设壁纸。

透明样式及初始化仅由 `.dev/entry.tsx` 加载；普通浏览器、手机访问与 Sites 页面沿用原有外观。明暗跟随当前 Electron 页面提供的 `prefers-color-scheme` 并实时更新，不表示已接入 Desktop 的完整皮肤配色协议。Electron 与 loopback 检测只用于外观选择，不是能力授权。

Desktop 的 WebApp 外层容器也必须允许背景透出；配合本次 Desktop 宿主更新，主工作区、WorkPanel 与 WorkPanel 全屏共用同一背景。尚未更新的 Desktop 仍可能显示不透明宿主底色。独立窗口没有主窗口的壁纸，仍显示其窗口底色。

升级时导入 `dist/legacy/release/personal-workbench-0.1.4.zip`。稳定 WebApp ID 与演示数据存储键保持不变；安装包不包含用户数据。旧版安装包保留，不覆盖已有发行归档。

0.1.2 移除左侧导航整栏及提示卡片的深绿色底色；导航文字、图标和轻量选中态随明暗切换。窄窗口弹出的导航面板保留独立阅读底色。

0.1.3 去掉侧栏文字光晕，提高次要文字对比度和字号，为导航项、说明和用户信息增加局部半透明底色；侧栏间隙继续显示原背景。

顶部栏底色不透明度从 90% 降至 68%，保留背景模糊；卡片和弹窗的阅读底色不受影响。

0.1.4 移除界面与海报模板里的 ZENMIND 品牌字样，保留存储键以兼容已有数据。顶部底色不透明度降至 38%；卡片统一使用低透明底色、渐变高光、细亮边和柔和阴影，并添加 backdrop-filter。隔离 Electron 合成截图的滤镜开关对比已确认当前运行环境中壁纸局部模糊生效，无需新增 Desktop 改动；其他平台的真实合成效果仍需对应系统实测。减少透明度偏好下使用实色阅读表面。

## 0.1.5：中性银白皮肤

移除应用固定绿色，使用银白／深灰玻璃表面，保留桌面版透明画布，不再额外提升背景饱和度。文本、按钮、导航与弹窗统一使用中性色。普通浏览器预览使用不透明底色。

明暗通过 `prefers-color-scheme` 跟随运行环境；不是读取 Desktop 自定义皮肤。经本地 Desktop 源码确认，现有 Appearance 1.1 通道仅由 `agent-webclient` 服务启用，普通 WebApp Bridge 暂不提供皮肤 token。壁纸能否透出仍取决于 Desktop 原生 guest 是否透明；本包不修改宿主。

安装包：`dist/legacy/release/personal-workbench-0.1.5.zip`，沿用原应用 ID 以支持升级。

## 0.1.6：提高卡片透明度

浅色卡片底色不透明度从 58% 降至 30%，深色从 62% 降至 36%；减弱卡片高光与内部区域底色，背景模糊从 24px 调整为 18px。保持文字不透明，并继续尊重系统减少透明度偏好。

安装包：`dist/legacy/release/personal-workbench-0.1.6.zip`。

## 本地 Node 后端架构

使用 `npm run dev:local` 启动前后台联调，访问 `http://127.0.0.1:5177`。安装版继续由 Desktop 的 Electron Node 托管；本次拆分启动、路由和天气服务，网页路由复用相同逻辑，加入五分钟服务端缓存、并发合并与跨日校验。所有测试使用 `npm test`。

详见 [前后台架构](.dev/docs/前后台架构.md)。当前未接入企微、行情智能体或后台定时采集；其他演示数据保持原状。

## 0.1.8：对齐当前连接器契约

“数据连接”保留企微宿主登录与只读看板。连接器登录复用 Platform 现有账号和凭据，与 Agent/管理界面共用；工作台不要求 personalConfig、不创建用户凭据目录。应用调用权限仍由 Desktop 与 Platform 单独控制。

已撤销 0.1.7 的企微日历/会议操作声明、查询和分页逻辑。现有 WeCom 包没有这些直接业务 operation，工作台不补造声明，也不把登录成功显示为日程读取成功。登录用独立的 `desktopBridge.connectorAuthentication` 声明，因此需要同步更新支持该声明的 Desktop。

文本草稿保留智能体整理、停止运行、本次 Chat/Run 产物查询、预览和另存为。数据只在当前窗口内存保留；股票、邮箱和本地待办继续保持演示标记。自动化仍预留，产物读取/保存限 1 MiB，重启后旧 Chat 不自动恢复权限。

安装包：`dist/legacy/release/personal-workbench-0.1.8.zip`。旧 0.1.7 包仅作为历史归档，不适用于当前企微契约。真实连接器登录仍需在更新后的 Desktop 中验证。

## 本机使用边界

此工具保留单用户模式。业务后端拒绝带公网/局域网转发来源的请求，避免通过 Desktop 的发布入口暴露个人数据或宿主能力；Desktop 的“托管认证”偏好不能代替业务鉴权。
