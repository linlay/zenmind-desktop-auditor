# Model Chain Auditor

独立的模型链路审计项目，与 `app-release-auditor` 完全分离。

它只做一件事：连接 Agent Platform，默认使用「小君」智能体（agent key：`cutej`）发起调用，自动发现所有智能体中的唯一模型；先以卡片展示全部模型，再对每个模型按「低 / 中 / 高 / 超高 / 最高」五档思考强度逐一发送“你好”验证，最后生成完整报告。不需要手动选择智能体、模型或思考强度。

## 目录结构

```text
model-chain-auditor/
  webapp.json           WebApp 清单（id / key / version / 前后端入口）
  package.json          脚本入口，零运行时依赖
  frontend/             前端根目录
    index.html          页面骨架与 SVG 图标 sprite
    styles.css
    app.mjs             入口：绑定事件、初始化
    store.mjs           共享状态与思考强度常量
    dom.mjs             DOM 句柄与通用渲染工具
    api.mjs             后端请求封装
    connection.mjs      连接配置读写
    status.mjs          状态条、进度条、忙碌态、汇总
    results.mjs         结果归组与展示取值（纯逻辑）
    catalog.mjs         模型卡片渲染与就地刷新、单模型重测
    dialog.mjs          模型详情弹窗
    jobs.mjs            审计任务启动、轮询与渲染
    report.mjs          报告渲染、复制、导出 CSV
    history.mjs         历史报告列表与删除
    discovery.mjs       发现模型与诊断信息
    directory-picker.mjs 页面内置目录树
  backend/              后端源码
    server.mjs          HTTP 服务与路由
    model-auditor.mjs   发现、审计、报告生成的核心逻辑
    cli.mjs             命令行一键审计
    pick-directory.mjs  系统原生目录选择器兜底
  scripts/              build.mjs / dev.mjs / test.mjs
  test/                 node:test 测试
  docs/                 API 参考、集成说明、测试说明
  assets/               工程图标，通过 /assets/ 暴露
  output/               独立运行时的报告（不入库）
  build/                构建产物与安装包（不入库）
```

前端模块之间的依赖方向：`app.mjs` → 各功能模块 → `status/report/catalog/jobs/dialog` → `results/dom/store/api`。`store.mjs` 只存数据，不引 UI 模块，避免循环依赖向下累积。

## 作为 CuteJ WebApp 运行

工程根目录带 `webapp.json`（`hosting: "desktop"`，前端 `frontend`，后端 `electron-node` 入口 `backend/server.mjs`，健康检查 `/api/health`）。

- 在 CuteJ Desktop 的项目聊天里启动，或在「设置 → 网页应用 → 引用项目」选择本目录后反复打开。
- 宿主注入 `HOST` / `PORT` 时，服务原样监听该端口，不做端口回退，也不会自动打开浏览器。
- 报告写入宿主提供的 `WEBAPP_DATA_DIR/model-audits`（本机为 `~/.cutej/.desktop/data/webs/webapp-data/webapp-b96ba230985d634c/model-audits`）。首次以 WebApp 方式启动时，会把 `output/model-audits` 里已有的历史报告复制过去；之后新旧报告都在数据目录里，`output/` 不再写入。
- 连接配置仍保存在 `~/.cutej-model-auditor/config.json`，与独立运行共用。

## 启动

```bash
npm start          # node backend/server.mjs
npm run dev        # 同样的服务，不自动打开浏览器
```

默认地址 `http://127.0.0.1:4327/`；`PORT=4400 npm run dev` 可换端口。

## 打包并装进「站点」

```bash
npm run build
```

产物固定在 `build/model-chain-auditor-<version>.zip`，同时写入 `build/build-info.json`（文件数、字节数、sha256、归档复验结果）。

脚本 `scripts/build.mjs` 会做四件事：读 `webapp.json` 校验 id / key / version 与前后端入口是否存在；只收集运行文件（`webapp.json`、`package.json`、`frontend/`、`backend/`、`assets/`、`docs/`，排除 `test/`、`output/`、`build/`、`.DS_Store`）；把文件放进 ZIP 顶层目录 `webapp-b96ba230985d634c/`；用 `unzip` 复验归档条目并输出校验结果。

然后让 Desktop 里的智能体执行安装（`install` 只接受 ZIP，不能直接装目录）：

```text
webapp.install { "archivePath": "<本目录>/build/model-chain-auditor-1.1.0.zip" }
webapp.open    { "webappId": "webapp-b96ba230985d634c" }
```

- 装完运行的是解压副本（`~/.cutej/.desktop/data/webs/webapp-b96ba230985d634c`），改源码不会自动生效；更新流程是「升 `webapp.json` 的 `version` → `npm run build` → `install`」。同版本重装需要 `overwrite: true`。
- 只想在侧栏看效果、不想打包时，直接 `webapp.start { "projectPath": "<本目录>" }`，它跑的是当前源码，但不会出现在「站点」列表里。
- 前端根目录由 `webapp.json` 的 `frontend.root` 决定；工程里不再有第二份前端拷贝，打包脚本也只按清单取文件。

**安装包不放进仓库**：`build/` 已被 `.gitignore` 忽略，需要时 `npm run build` 重新生成。这样源码和包永远同步，不会出现“源码改了、仓库里的包还是旧版本”的静默偏差。

## 使用（两步）

1. 填写 Platform URL，例如 `http://127.0.0.1:17078`。
2. 「默认智能体」保持 `cutej`（小君）；如需换成其他智能体，改成对应 agent key 并保存即可。
3. 默认留空；auditor 会自动读取本机 Desktop 本地签发身份，并生成短期 Platform API Token。
4. 点击「发现全部模型」，页面会立即以卡片形式展示所有唯一模型，每张卡片标注该模型支持/不支持的思考强度档位。
5. 点击「开始审计」，对每个模型按「低 / 中 / 高 / 超高 / 最高」五档思考强度并发验证；结果**直接显示在已发现的模型卡片上**——每跑完一个模型，对应卡片立即显示该模型的结果并随后续档位完成持续刷新。

审计器会：

1. 获取全部智能体。
2. 逐个读取智能体的模型目录，并跨智能体去重；小君目录中的模型统一归属到小君。
3. 为所有唯一模型 × 五档思考强度并发发送真实 `/api/query`（请求体带 `model.reasoningEffort`），内容固定为“你好”。
4. 使用独立临时会话，结束后按配置删除。
5. 汇总通过、失败、取消、耗时和错误信息。
6. 以卡片网格展示结果：点击卡片或「查看详情」查看每档详情，失败档位直接展开完整错误码、错误信息和上游诊断，通过档位也可展开查看完整模型响应。
7. **单独重测**：卡片上的「单独重测」只对该模型重跑五档（`POST /api/runs/single`，body 带 `modelKey`）。它不占用全量审计互斥位，可与全量审计并行；同一模型重测进行中再次点击会提示等待（409）。重测报告写入独立目录，文件名带 `-retest-<modelKey>` 后缀。
8. 读取当前安装的 CuteJ App 版本并写入页面、历史记录和 JSON、Markdown、CSV 报告。

报告目录：

```text
output/model-audits/          # 独立运行
<WEBAPP_DATA_DIR>/model-audits  # 作为 WebApp 运行
```

每次运行保留 JSON、Markdown 和 CSV（单模型重测使用 `-retest-<modelKey>` 后缀目录）。报告（schemaVersion 2）含 `models[]`（每模型带 `supportedEfforts`）与 `reasoningEfforts[]` 字段。页面底部的「历史审计记录」读取该目录，服务重启后可重新打开历史报告、查看失败详情、重新导出 CSV，并可单条删除（不可恢复）。

## 配置

配置保存在 `~/.cutej-model-auditor/config.json`。默认鉴权不要求账号密码，也不依赖外部 SSO Token；auditor 读取本机 Desktop 身份后签发只用于本机 Platform 的短期 JWT。备用 Token 文件与临时 Token 仅作兼容手段，临时 Token 不写入配置文件或报告。

Windows 上数据目录需手动指定（页面「连接配置 → CuteJ 数据目录」，填包含 `.desktop` 的那一层），详见 [docs/integration-guide.md](docs/integration-guide.md)。macOS 固定 `~/.cutej`，该输入框隐藏。

页面开关语义：

- 「审计对话保留到 CuteJ 历史」是一个总开关，同时控制 `auditChatsVisible`（`hidden` 标志）与 `keepProbeChats`（跑完是否删除临时对话）；两个字段在 API / 配置文件里仍可独立设置。
- 「最大并发」控制同时探测多少个「模型 × 思考强度」组合（默认 `6`，范围 1–50，配置字段 `maxConcurrency`）。并发过高容易把 Platform 打满导致大量超时。

命令行一键审计：

```bash
node backend/cli.mjs --agent-key coder-tpniz7
```

## 测试

```bash
npm test
```

详见 [docs/testing-guide.md](docs/testing-guide.md)。接口清单见 [docs/api-reference.md](docs/api-reference.md)。