# Agent CLI Lab

本机 Desktop WebApp，应用 ID 为 `webapp-673df94e2b8c1a05`。页头的智能体选择供对话、JSONL、结构化执行和 CLI 测试共用。前端请求同源 Node API，后端以绝对路径和参数数组启动独立 `agent-platform`。每次调用在 CLI 进程内装配运行时，输出结果后退出。

```sh
npm ci
npm test
npm run build -- --desktop-repo ../../zenmind-desktop
```

从 Desktop 本地应用页导入 `build/agent-cli-lab.zip`。当前 Desktop 导入器使用带应用 ID 外层目录的 ZIP。Lab 根据已安装的 Platform 清单查找 CLI。也可以在 WebApp 设置的「独立 Platform CLI 路径」指定支持 `--runtime-dir` 的本机二进制，保存后重启 Lab。

## 应用资源与模型

- `frontend/` 提供目录、对话、JSONL、结构化执行、CLI 测试和模型配置。
- `backend/` 提供同源 API、进程生命周期和调用诊断。
- `platform/` 提供默认 Agent、DeepSeek V4.1 Flash 与对应的 Provider 模板。首次启动或升级时把缺少的文件复制到 `WEBAPP_DATA_DIR/platform-cli`，旧的未配置示例会更新为 DeepSeek 预设。已配置的模型和 Provider 继续使用原值。
- 在「模型配置」保存 Provider 地址、协议、支持工具调用的模型 ID 和 API Key。支持 OpenAI Chat Completions、OpenAI Responses、Anthropic 和 Gemini。保存后可以点击「测试 Provider」。Provider 配置只保存在本机 Lab 数据目录。真实凭据和运行数据留在安装包之外。
- 默认「Lab 助手」支持普通对话、人工等待和 `result_submit`。刷新能读取新增的独立 Agent 配置。同一后端会话可继续它创建的 Chat，选择其他根 Agent 时开启新对话。

## 使用与 CLI 测试

普通对话和 JSONL 支持多文件。结构化执行按 Schema 校验结果，命名附件使用 `{"$file":"file1"}` 引用。高级 CLI 参数位于各运行页，结果保存本次退出码、耗时、Chat/Run 身份和脱敏诊断。

CLI 测试页的命令列表独立滚动。测试运行真实子进程，逐项展示 stdout、stderr 和退出码。批量运行覆盖目录、版本、帮助、remote/profile 的本地夹具、WebApp 打包、健康、JWT 校验、频道、连接器、恢复、迁移、资源同步和内置清单。管理类用例在临时目录使用夹具。部分用例有意测试未满足前置条件时的返回。文本 Query 和纯 JSON Execute 可单独运行并使用当前 Provider。Query 和 Execute 各有一个本机测试 Provider 用例，可以在没有模型账号时验证独立 CLI 的真实返回；模型回复由测试夹具提供。

设置 `CLI_LAB_DESKTOP` 和 `CLI_LAB_BINARY` 为 Desktop 源码目录和独立 CLI 的绝对路径。Desktop 需已有 `dist-electron`，Lab 需先生成 ZIP。运行 `npm test` 会从真实 ZIP 导入并使用本机模型夹具验证运行结果。
