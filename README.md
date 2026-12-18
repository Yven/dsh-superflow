# dsh-superagent

> 仓库：[Yven/dsh-superflow](https://github.com/Yven/dsh-superflow) · npm：[dsh-superflow](https://www.npmjs.com/package/dsh-superflow) · [DeepSeek Harness](https://www.deepseek.com/en/harness/)（DSH）插件组合包。

dsh-superagent 把 **飞书项目（Meegle）** 工作项转化为可执行的编码任务：符合条件的工作项进入配置节点后，插件按策略评估请求、创建工单，在独立的 DSH 会话和工作区中完成开发，并以 **GitLab Merge Request** 的形式交付结果。Web 面板展示需要人工处理的事项。

## 功能

- **飞书项目来源**：轮询配置的工作项空间与节点，将命中的工作项转化为 Trigger 和工单。空间自动发现，无需手动填写空间 Key。
- **飞书聊天来源（可选）**：默认关闭；需要从飞书会话接收请求时可启用。
- **策略驱动接入**：控制谁可以提出请求、接受哪些请求，以及 Agent 仅观察还是实际执行。
- **隔离执行**：每张工单拥有独立的 DSH 会话和工作区；长耗时命令与后台子 Agent 全程受监督。
- **GitLab 交付**：提交时根据工作区仓库的 Git 远端自动判断 GitLab 项目，无需配置项目路径；使用配置的 GitLab 账号推送分支并创建 Merge Request。
- **Web 面板**：侧栏 **Superagent** 入口，包含概览、工单、审批和设置。
- **概览顶部「今日待完成子任务」卡片**：列出所有节点下、负责人为当前用户、排期覆盖今天且尚未点击完成的子任务，显示工单标题、子任务名称、排期和跳转链接；卡片跟随来源轮询一起刷新。

## 环境要求

- DeepSeek Harness，版本满足 `engines.dsh`（`^0.3.0-rc.1`，基于 DSH `0.3.0-rc.1` 开发和验证）
- 飞书项目（Meegle）访问权限
- GitLab 站点、账号及 Access Token
- 从源码构建时需要 Node.js `^22.19.0 || >=24.0.0` 和 pnpm 11

## 安装

插件已发布到 npm（[dsh-superflow](https://www.npmjs.com/package/dsh-superflow)，当前版本 `0.1.1`），安装到 DSH profile：

```sh
dsh plugin --profile <profile> add dsh-superflow
```

在 profile 中为插件指定状态目录（参见 [examples/profile.cordis.patch.yml](examples/profile.cordis.patch.yml)）：

```yaml
- id: dsh-superagent
  config:
    stateDir: /absolute/path/to/state
```

启动 DSH 后打开侧栏的 **Superagent** 入口，在面板设置中配置飞书项目来源、成员、交付账号与提示词。GitLab Token 等敏感信息保存在状态目录中，而不是 profile 文件里。

也可以从本地源码安装：

```sh
pnpm install
pnpm build
dsh plugin --profile <profile> add "link:$PWD"
```

## 开发

```sh
pnpm install
pnpm typecheck
pnpm test        # 完整测试套件需要配置好的 DSH 测试环境
pnpm build       # 将 src/ 打包到 lib/
pnpm pack        # 生成可安装的 tarball
```

组合包清单位于 `package.json` 的 `dsh.bundle` 与 `dsh.client`，profile 补丁为 [cordis.patch.yml](cordis.patch.yml)。主要代码在 `src/`，Web 客户端在 `src/client/`，测试在 `tests/`，设计与集成说明在 `docs/`。

## 文档

- [000 设计理念](docs/000-philosophy.md)
- [001 领域模型](docs/001-domain.md)
- [002 授权](docs/002-authorization.md)
- [003 执行](docs/003-execution.md)
- [004 提示词](docs/004-prompts.md)
- [005 面板](docs/005-panel.md)
- [006 部署](docs/006-deployment.md)
- [007 架构](docs/007-architecture.md)
- [008 Cookbook](docs/008-cookbook.md)

`docs/` 中部分内容仍在描述早期以 GitHub 为主的原型流程；飞书项目 + GitLab 的当前流程以本 README 和设置面板的实际行为为准。

## 许可证

[MIT](LICENSE)
