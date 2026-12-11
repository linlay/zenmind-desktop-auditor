# 本地 API 参考

前端只通过 `frontend/api.mjs` 的 `api()` 调这些路由；后端入口是 `backend/server.mjs`。所有请求/响应都是 JSON，错误统一为 `{ "error": "..." }`。

## 健康检查

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/health` | 宿主（Desktop WebApp）启动探测用，返回服务状态 |

## 连接配置

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/config` | 读取当前配置，附 Token 可用性与来源 |
| PUT | `/api/config` | 保存配置，body 见下 |

`PUT /api/config` 的 body：

```json
{
  "platformUrl": "http://127.0.0.1:17078",
  "agentKey": "cutej",
  "dataHome": "~/.cutej",
  "tokenFile": "",
  "token": "",
  "timeoutMs": 120000,
  "maxConcurrency": 6,
  "auditChatsVisible": true,
  "keepProbeChats": true
}
```

- `token` 只用于本次签发，不写入配置文件。
- `auditChatsVisible` 与 `keepProbeChats` 在页面上由一个总开关同时控制。

`GET /api/config` 返回的 `config` 额外带 `platform`、`tokenAvailable`、`tokenSource`、`tokenIssue`、`tokenFileAvailable`。

## 模型发现

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/api/discover` | 扫描全部智能体与模型目录，body 同 `PUT /api/config` |

成功时返回 `{ platformUrl, tokenSource, agentWarnings, diagnostics, discovery }`；`discovery` 含 `models[]`、`reasoningEfforts[]`、`agentsScanned`。平台可达但没有模型时返回 `discovery: null` 与 `error`，页面会保留诊断信息而不是清空卡片。

## 审计任务

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/api/runs` | 启动全量审计（全部模型 × 五档思考强度） |
| POST | `/api/runs/single` | 单模型重测，body 在连接配置基础上加 `modelKey` |
| GET | `/api/runs` | 列出本轮进程内的任务 |
| GET | `/api/runs/:id` | 查询任务进度、`partialResults` 与最终 `report` |
| POST | `/api/runs/:id/cancel` | 取消任务，返回 202 |

`job` 结构要点：`id`、`status`（`queued` / `running` / `completed` / `failed` / `blocked`）、`percent`、`message`、`events[]`、`options.singleModelKey`、`partialResults[]`、`report`。

单模型重测不占用全量审计的互斥位，因此两者可以并行；同一模型重测进行中再次提交返回 409。

## 历史报告

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/history` | 历史报告列表（`reports[]`） |
| GET | `/api/history/:id` | 读取单份报告全文 |
| DELETE | `/api/history/:id` | 删除单份报告目录，不可恢复 |

`id` 只允许 `[0-9A-Za-z._-]`，用于阻挡路径穿越。

## 目录浏览

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/fs/list?path=` | 页面内置目录树的数据源 |
| POST | `/api/pick-directory` | 调系统原生目录选择器（兜底入口） |

`/api/fs/list` 返回 `{ cwd, parent, entries[{ name, path }], roots[], error?, fellBack? }`。空 `path` 由服务端决定起点：Windows 返回磁盘列表，其它系统返回主目录。

`/api/pick-directory` 返回 `{ ok, path }`、`{ canceled: true }` 或 `{ error }`。

## 静态资源

除 `/api/*` 外，其余 GET 请求按文件扩展名返回：

- `/` → `frontend/index.html`
- `/app.mjs`、`/catalog.mjs` 等模块 → `frontend/*`，MIME 为 `text/javascript`（`.mjs` 必须如此，否则浏览器拒绝执行模块）
- `/assets/*` → 工程级 `assets/` 目录（图标等）

任何解析后落在根目录之外的路径返回 403。