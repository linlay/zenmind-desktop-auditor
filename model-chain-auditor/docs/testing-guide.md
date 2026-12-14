# 测试与自检说明

## 自动测试

```bash
npm test
```

`scripts/test.mjs` 在 JS 里枚举 `test/*.test.mjs` 再交给 `node --test`，避免 Windows cmd 不展开 shell 通配符。当前有两组：

| 文件 | 覆盖范围 |
| --- | --- |
| `test/model-auditor.test.mjs` | 模型发现、五档思考强度审计、单模型重测、鉴权签发、报告渲染（JSON / Markdown / CSV）、页面结构断言 |
| `test/server.test.mjs` | HTTP 路由、配置读写、任务取消、历史记录读取/删除与路径穿越防护、目录浏览与系统选择器 |

页面结构断言直接读 `frontend/index.html` 与 `frontend/styles.css`，所以改前端目录或按钮 id 会立刻让测试失败——这是有意的。

## 语法与模块检查

```bash
for f in backend/*.mjs frontend/*.mjs scripts/*.mjs test/*.mjs; do node --check "$f"; done
```

`node --check` 只验语法，不验导入是否解析。前端模块之间的循环导入（`catalog ⇄ jobs ⇄ report`）靠浏览器实际加载验证。

## 构建自检

```bash
npm run build
```

`scripts/build.mjs` 会：

1. 校验 `webapp.json` 的 `schemaVersion` / `id` / `key` / `version` 与前后端入口；
2. 确认 `package.json` 没有 `dependencies`（本项目零依赖，打包不带 `node_modules`）；
3. 只收集 `frontend/`、`backend/`、`assets/`、`docs/`、`webapp.json`、`package.json`，排除 `test/`、`output/`、`build/`、`.DS_Store`；
4. 用 `unzip -Z1` 复验归档：必需文件在位、没有非法路径、没有系统文件；
5. 写 `build/build-info.json`（含 sha256、文件数、字节数与复验结果）。

## 页面手工验证路径

前端没有单元测试，改动后按这条链路验一遍最省时间：

1. `npm start`（或 Desktop 侧 `webapp.start { "projectPath": "<本目录>" }`）；
2. 打开页面，确认连接配置回填、「本机 Desktop 身份可用」；
3. 历史记录能列出 → 说明 `/api/history` 与 `history.mjs` 正常；
4. 点「查看报告」→ 模型卡片重建、五档 chips 与汇总数字正确 → `report.mjs` + `catalog.mjs` 正常；
5. 点卡片「查看详情」→ 弹窗出现五档结果行、错误块可展开 → `dialog.mjs` 正常；
6. 点「发现全部模型」→ 卡片数与汇总变化 → `discovery.mjs` 正常；
7. 点「单独重测」→ 该卡片进入「重测中…」→ `jobs.mjs` 轮询正常。

第 3～5 步不需要连真实 Platform，用已有历史报告就能跑通，适合改完前端先自查。

## 常见症状

| 症状 | 大概率原因 |
| --- | --- |
| 页面白屏、控制台报 MIME / 模块加载失败 | 静态服务的 `.mjs` 类型不对，或 `frontend.root` 与实际目录不一致 |
| 页面能开但无数据、按钮全无反应 | 入口脚本 404（`index.html` 的 `src` 指向不存在的模块） |
| 安装后空白页 | 打包时前端根目录取错；检查 `build-info.json` 的 `files` 数与 ZIP 内的 `frontend/` |
| 同版本装不上 | `webapp.install` 需要 `overwrite: true` |