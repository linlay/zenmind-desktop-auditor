# Agent CLI Lab

本机 Desktop WebApp，应用 ID 为 `webapp-673df94e2b8c1a05`。页头分别记住 Query 和 Execute 的智能体选择，事件 JSONL 使用当前 Query 智能体。前端请求同源 Node API，后端从宿主提供的 PATH 按命令名和参数数组启动独立 CLI。每次调用在 CLI 进程内装配运行时，输出结果后退出。

```sh
npm ci
npm test
npm run build -- --desktop-repo ../../zenmind-desktop
```

从 Desktop 本地应用页导入 `build/agent-cli-lab-<版本号>.zip`。运行需要 Desktop 将当前 Platform CLI 提供给 WebApp 后端 PATH。macOS 使用 `agent-platform`，Windows 使用 `agent-platform.exe`。侧栏底部的「关于」也会显示已导入的 Lab 版本。在「CLI 测试」运行 `--version` 可以查看该次调用的实际版本。

## 应用资源与模型

- `frontend/` 提供目录、对话、JSONL、结构化执行、CLI 测试和模型配置。
- `backend/` 提供同源 API、进程生命周期和调用诊断。
- `platform/` 提供两个智能体、DeepSeek V4.1 Flash 与对应的 Provider 模板。首次启动或升级时把缺少的文件复制到 `WEBAPP_DATA_DIR/platform-cli`，旧的未配置示例会更新为 DeepSeek 预设。已配置的模型和 Provider 继续使用原值。
- 在「模型配置」保存 Provider 地址、协议、支持工具调用的模型 ID 和 API Key。支持 OpenAI Chat Completions、OpenAI Responses、Anthropic 和 Gemini。保存后可以点击「测试 Provider」。Provider 配置只保存在本机 Lab 数据目录。真实凭据和运行数据留在安装包之外。
- 「Lab 对话智能体」沿用 `lab-assistant`，支持普通对话和人工等待。「Lab 执行智能体」使用 `lab-executor`，通过 `result_submit` 提交结构化结果。只有原样保留的旧内置智能体模板会更新，定制过的配置继续使用。同一后端会话可继续它创建的 Chat，更换 Query 智能体时开启新对话。

## 使用与 CLI 测试

普通对话和 JSONL 支持多文件。对话通过 CLI 的 `query --format jsonl` 流式显示正文，CLI 退出后在同一条回复上标明完成、等待或失败状态。事件 JSONL 页独立启动一次 Query，逐行查看正文片段、工具调用及运行结束等原始事件。结构化执行页头可选择客服工单分流、会议行动项提取、订单金额核算和通知摘要与标签，自动填入 `--message`、`--input-file` 的 JSON 与 `--output-schema` 的 JSON Schema。命名附件使用 `{"$file":"file1"}` 引用。附件、技能和 CLI 配置位于同一操作栏。对话和事件 JSONL 遇到人工等待时会呈现 CLI 返回的等待详情。独立 CLI 在非交互模式下以退出码 4 结束，人工答复需要 CLI 的交互终端。

侧栏「CLI 调用记录」收集当前页面会话最近 120 次调用，每次一条。对话每轮的「CLI 记录」定位到对应调用，「执行记录」列出历次结构化执行。详情显示程序名、真实参数数组、stdin 或 JSON 文件内容、身份、退出码、耗时及 stdout/stderr。已知凭据、Lab 数据目录和调用临时目录会脱敏，超长内容会标记截断。刷新页面会清空会话记录。

CLI 测试页的命令列表与输出各占满可用高度并独立滚动。对话记录、JSONL 事件和结构化执行结果在各自的区域滚动。页头可以切换米黄纸面与暖炭灰纸面。测试运行真实子进程，逐项展示 stdout、stderr 和退出码。批量运行覆盖目录、版本、帮助、remote/profile 的本地夹具、WebApp 打包、健康、JWT 校验、频道、连接器、恢复、迁移、资源同步和内置清单。管理类用例在临时目录使用夹具。部分用例有意测试未满足前置条件时的返回。文本 Query 和纯 JSON Execute 可单独运行并使用当前 Provider。Query 和 Execute 各有一个本机测试 Provider 用例，可以在没有模型账号时验证独立 CLI 的真实返回；模型回复由测试夹具提供。

「CLI 测试」中的 `query --stream` 和 `execute --stream` 会使用隔离的本机 Provider，运行时在 stdout 区逐帧显示 CLI 的原始 SSE。测试模型先发一段正文，收到 CLI 已输出正文增量的信号后才结束。用例检查 Run 完成与 `[DONE]`，Execute 还检查完成后的 `execute.result` 交卷。两项都纳入批量检查，无需配置模型账号。

设置 `CLI_LAB_DESKTOP` 和 `CLI_LAB_CLI_DIR` 为 Desktop 源码目录及测试 CLI 所在目录。Desktop 需已有 `dist-electron`，Lab 需先生成 ZIP。运行 `npm test` 会从真实 ZIP 导入，为隔离测试的后端提供 PATH，并使用本机模型夹具验证运行结果。
