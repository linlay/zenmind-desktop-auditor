# Model Chain Auditor

独立的模型链路审计项目，与 `app-release-auditor` 完全分离。

它只做一件事：连接 Agent Platform，默认使用「小君」智能体（agent key：`cutej`）发起调用，自动发现所有智能体中的唯一模型；先以卡片展示全部模型，再对每个模型按「低 / 中 / 高 / 超高 / 最高」五档思考强度逐一发送“你好”验证，最后生成完整报告。不需要手动选择智能体、模型或思考强度。

## 启动

```bash
cd /Users/yyy/Downloads/zenmind-resources/cutej项目/model-chain-auditor
npm start
```

默认地址：

```text
http://127.0.0.1:4327/
```

不自动打开浏览器：

```bash
npm start -- --no-open
```

## 使用（两步）

1. 填写 Platform URL，例如 `http://127.0.0.1:17078`。
2. 「默认智能体」保持 `cutej`（小君）；如需换成其他智能体，改成对应 agent key 并保存即可。
3. 默认留空；auditor 会自动读取本机 Desktop 本地签发身份，并生成短期 Platform API Token。
4. 点击「发现全部模型」，页面会立即以卡片形式展示所有唯一模型，每张卡片标注该模型支持/不支持的思考强度档位。
5. 点击「开始审计」，对每个模型按「低 / 中 / 高 / 超高 / 最高」五档思考强度并发验证；结果**直接显示在已发现的模型卡片上**（不需要第二套结果卡片）——每跑完一个模型，对应卡片立即显示该模型的结果并随后续档位完成持续刷新，不必等全部跑完。

审计器会：

1. 获取全部智能体。
2. 逐个读取智能体的模型目录，并跨智能体去重；小君目录中的模型统一归属到小君。
3. 为所有唯一模型 × 五档思考强度并发发送真实 `/api/query`（请求体带 `model.reasoningEffort`），内容固定为“你好”。
4. 使用独立临时会话，结束后删除。
5. 汇总通过、失败、取消、耗时和错误信息。
6. 以卡片网格展示结果：每张模型卡片内按五档思考强度显示通过/失败状态；点击卡片或「查看详情」可查看每档详情，失败档位会直接展开完整错误码、错误信息和上游诊断，通过档位也可展开查看完整模型响应。
7. **单独重测**：每张模型卡片上的「单独重测」按钮可只对该模型再跑一遍五档思考强度（`POST /api/runs/single`，body 带 `modelKey`）。单模型重测不占用全量审计互斥位，可与全量审计并行；同一模型重测进行中再次点击会提示等待（409）。重测报告写入独立目录，文件名带 `-retest-<modelKey>` 后缀，不会覆盖全量审计报告。
8. 读取当前安装的 CuteJ App 版本并写入页面、历史记录和 JSON、Markdown、CSV 报告。

报告目录：

```text
output/model-audits/
```

每次运行都会保留 JSON、Markdown 和 CSV（单独重测的模型使用 `-retest-<modelKey>` 后缀目录）。报告（schemaVersion 2）新增 `models[]`（每模型含 `supportedEfforts`）与 `reasoningEfforts[]`（低/中/高/超高/最高）字段，Markdown 与 CSV 也包含思考强度列。页面底部的“历史审计记录”会读取该目录，服务重启后仍可重新打开历史报告、查看失败卡片详情和重新导出 CSV；每条历史记录支持点击查看或单独删除（删除后不可恢复，目录会一并移除）。

## 配置

配置保存在：

```text
~/.cutej-model-auditor/config.json
```

默认鉴权不要求账号密码，也不依赖外部 SSO Token。auditor 会读取：

```text
~/.cutej/.desktop/secrets/local-jwt/identity.json
~/.cutej/.desktop/config/services/agent-platform/configs/desktop-jwt-profile.json
```

然后签发只用于本机 Platform 的短期 JWT。备用 Token 文件与临时 Token 仅作为兼容手段；临时 Token 不写入配置文件或报告。

> **Windows 注意**：macOS 上 CuteJ 数据目录固定为 `~/.cutej`；Windows 上数据目录由用户安装/选择时自定，auditor 无法自动定位，因此该字段标为「**Windows 必填**」。请在页面「连接配置 → CuteJ 数据目录」填写该目录（即包含 `.desktop` 的那一层，例如 `C:\Users\you\AppData\Roaming\CuteJ`），或点击输入框右侧的文件夹图标调用系统原生目录选择器直接选取，保存后 auditor 会从 `<数据目录>/.desktop/...` 读取 Desktop 身份并自动签发 Token，无需手动填 Token。若该目录下没有登录身份，仍可改用「备用 Token 文件」或「临时 Token」。该字段会保存到 `~/.cutej-model-auditor/config.json` 的 `dataHome`。目录选择默认使用**页面内置的现代目录树弹窗**（`GET /api/fs/list` 由后端枚举真实目录，前端渲染；Windows 上会先展示磁盘列表再逐级进入），它就在浏览器页面里，永远在最前、无需系统权限，也避免了 Windows 古董目录树与后台进程弹窗被前台锁压制的问题。弹窗底部仍保留「改用系统对话框」兜底入口（调用 `POST /api/pick-directory`：macOS 用 `osascript choose folder`，Windows 用 PowerShell `FolderBrowserDialog`，Linux 依次尝试 zenity / kdialog）。macOS 的前端会直接隐藏该输入框，因为数据目录固定 `~/.cutej` 无需选择。

配置文件同时保存 `agentKey`，默认值为 `cutej`（小君）。命令行也支持覆盖：

页面「连接配置 → 审计对话保留到 CuteJ 历史」是一个总开关（默认勾选），同时控制两个底层字段：
- `auditChatsVisible`（默认 `true`）：创建对话时的 `hidden` 标志。为 `true` 时 `hidden=false`，对话可见（含用户消息与模型反馈）；为 `false` 时 `hidden=true`，对话隐藏、不出现在历史列表。
- `keepProbeChats`（默认 `true`）：审计跑完后是否删除临时对话。为 `true` 时不调用 `/api/chat/delete`，每次审计的对话全部保留（例如 21 个模型 × 5 档 = 105 条）；为 `false` 时每条探测完成后立即删除临时对话，CuteJ 历史只会残留删除失败的对话（通常是报错的那几条）。

两个字段在 API / 配置文件里仍可独立设置；界面上用一个开关同时控制它们，避免概念混淆。

页面「连接配置 → 最大并发」控制同时探测多少个「模型 × 思考强度」组合（默认 `6`，范围 1–50）。并发过高容易把 Platform 打满导致大量模型超时失败，调低该值可降低失败率；对应配置文件字段为 `maxConcurrency`（默认 `6`）。

```bash
node src/cli.mjs --agent-key coder-tpniz7
```

命令行（`cli.mjs`）保持一键：发现全部模型后，自动按五档思考强度完成审计并写报告。

## 测试

```bash
npm test
```
