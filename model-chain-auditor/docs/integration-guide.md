# 集成与运行说明

## 1. 两种运行方式

| 方式 | 命令 / 入口 | 说明 |
| --- | --- | --- |
| 独立本地服务 | `npm start` 或 `npm run dev` | 监听 `127.0.0.1:4327`（`PORT` 可改），不自动打开浏览器 |
| Desktop WebApp | 宿主读 `webapp.json` 的 `backend.command.entry` 启动 `backend/server.mjs` | 宿主注入 `HOST` / `PORT`，服务原样监听，不做端口回退 |

宿主注入 `WEBAPP_DATA_DIR` 时，报告写入 `WEBAPP_DATA_DIR/model-audits`；独立运行时写入 `output/model-audits`。首次以 WebApp 方式启动会把 `output/model-audits` 的旧报告复制到数据目录，避免历史记录丢失。

## 2. 目录约定

```text
frontend/   前端根目录（webapp.json 的 frontend.root），全部静态文件平铺在这里
backend/    后端源码（webapp.json 的 backend.command.entry 指向 backend/server.mjs）
scripts/    build / dev / test 三个入口
test/       node:test 测试
docs/       本目录
assets/     工程级静态资源，通过 /assets/ 暴露
output/     独立运行时的报告与本地数据（不入库）
build/      构建产物与安装包（不入库）
```

前端根目录必须与 `webapp.json` 的 `frontend.root` 一致。不要另建一份 `public/` 或复制前端文件，否则安装出来的包会缺页面。

## 3. 身份与 Token

默认不要求账号密码，auditor 读取本机 Desktop 已登录身份：

```text
<CuteJ 数据目录>/.desktop/secrets/local-jwt/identity.json
<CuteJ 数据目录>/.desktop/config/services/agent-platform/configs/desktop-jwt-profile.json
```

并据此签发只用于本机 Platform 的短期 JWT。备份手段依次为：备用 Token 文件、临时 Token（后者不写盘、不写报告）。

### Windows

Windows 上 CuteJ 数据目录由安装时选择，无法自动定位，必须填「CuteJ 数据目录」（即包含 `.desktop` 的那一层）。两种选择方式：

1. 页面内置目录树（`GET /api/fs/list`）——默认方式，先列磁盘再逐级进入；
2. 「改用系统对话框」——`POST /api/pick-directory`，Windows 走 PowerShell `FolderBrowserDialog`，macOS 走 `osascript choose folder`，Linux 依次尝试 zenity / kdialog。

macOS 数据目录固定 `~/.cutej`，页面会隐藏该输入框。

## 4. 打包与安装

```bash
npm run build
```

产物：`build/<key>-<version>.zip`，ZIP 顶层目录固定为 `webapp.json` 的 `id`。同时写入 `build/build-info.json`（文件数、字节数、sha256、归档复验结果）。

安装由 Desktop 侧执行：

```text
webapp.install { "archivePath": "<本目录>/build/model-chain-auditor-1.1.0.zip" }
webapp.open    { "webappId": "webapp-b96ba230985d634c" }
```

- 装完运行的是解压副本，改源码不会自动生效；更新流程是「升 `webapp.json` 的 `version` → `npm run build` → `install`」。
- 同版本重装需要 `overwrite: true`。
- 只想在侧栏看效果、不打包时，用 `webapp.start { "projectPath": "<本目录>" }`，跑的是当前源码。

### 为什么安装包放在 build/ 而不入库

`build/` 已被忽略，安装包每次构建重新生成。这样仓库里的源码和安装包不会出现「源码改了、包还是旧版本」的静默偏差；代价是换台机器要先 `npm run build` 一次。

## 5. 已发现模型的归属

模型跨智能体去重后归属到发现它的智能体；小君（`cutej`）目录中的模型统一归属小君。页面「默认智能体」只决定用哪个身份发起 `/api/query`，不影响发现范围。