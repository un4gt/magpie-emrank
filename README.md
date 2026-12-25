# EMRank for Magpie

本插件按 [Magpie 插件接口](https://usemagpie.ai/docs/zh/plugins)提供 EMRank OAuth 登录、路由决策、授权模型目录、文本向量和重排。决策模型走原生 `decide` 路由。向量和重排通过 MCP 工具调用，Magpie 内置的本地记忆向量模型保持原样。

## 安装与登录

从 [GitHub Releases](https://github.com/un4gt/magpie-emrank/releases) 下载适合宿主系统和架构的预编译包。若尚无对应附件，请等待该平台的正式发行。GitHub 自动生成的源码压缩包不含原生程序。普通用户无需 Python 环境或私有子模块权限。

- 设置运行 Magpie 的系统账户能访问的持久化目录。默认保存在 `~/.local/share/emrank/magpie`，可用 `EMRANK_PROVIDER_HOME` 指定其上级目录的绝对路径。每个登录账号有独立的子目录。容器要持久化该目录和 Magpie 的账号配置。
- Windows 使用当前用户的 DPAPI。Linux、macOS 等系统还需要把 `EMRANK_PROVIDER_KEY_FILE` 设置为独立的 32 字节随机二进制文件绝对路径。只允许运行账户读取，备份时和数据卷分开。可在受保护的新目录中用 `(umask 077 && set -C && openssl rand 32 > provider-storage.key)` 生成。
- Rust 程序通过 HTTPS 直连固定的 `https://emrank.tech`。登录和模型请求均不使用宿主或系统的代理设置。网关令牌、实例私钥与签名在原生程序中处理，Magpie 只保存本地账号引用、用户名和授权期限。

解压后，在包含 `magpie-emrank` 文件夹的目录中运行下列命令。Magpie 就地加载文件夹，安装后请保留该目录。在 Unix 系统上请确认 `bin` 下的原生程序有可执行权限。

```sh
magpie plugin add ./magpie-emrank
magpie plugin login emrank
magpie quota
```

登录时打开授权链接，核对账号与应用，选择 7 天、30 天、90 天或不过期，允许后复制完整的一次性码到登录提示框。不要把授权码粘贴到对话中。

在路由设置里选目录返回的 `emrank/<公开模型 ID>`，例如 `emrank/subq/snap-1.2`。插件只向该列表注册获准的决策模型，通过 `POST /v1/systemone` 调用。没有预设聊天模型。如果列表为空，请检查应用的模型白名单和渠道 OAuth 权限。

## 工具

将 Magpie 网关的 `/mcp/magpie/tools` 接入智能体。实际工具名带 Magpie 显示的插件短名前缀。先调用 `models` 获取当前工具账号的原始模型 ID，再按模型类型调用相应工具。

| 工具 | 请求示例 |
| --- | --- |
| `models` | `{}` |
| `embeddings` | `{"model":"BAAI/bge-m3","input":["你好","世界","你好"]}` |
| `rerank` | `{"model":"BAAI/bge-reranker-v2-m3","query":"物流","documents":["价格","到货时间"],"top_n":1}` |

向量输入整批发送，保留顺序和重复项。重排结果中的 `index` 指向原文档列表。工具请求使用原始模型 ID，无需加 `emrank/` 前缀。

工具调用不携带路由所用的账号，默认使用 `emrank` 账号。要切换到另一个账号，请将插件选项 `toolAccount` 设为 Magpie 保存的对应账号键，例如 `emrank#abcdef`。未登录该账号时工具会报错。请只向可信智能体开放工具，模型调用会使用这个账号的额度。

## 额度与退出

`magpie quota` 显示账号、授权期限及可用的每日优惠计数，计数在北京时间零点重置。短期访问令牌在调用时自动刷新。

使用账号用量卡片上的「撤销授权」会请求撤销该设备的授权并清除本机登录。Magpie 自带的退出会移除账号引用，无法代替远端撤销。如果已移除引用或未能确认撤销，请到 EMRank「我的授权」处理。站点撤销会影响该账号对同一应用的所有设备。

## 贡献者检查

[CI](.github/workflows/ci.yml) 在 PR、推送到 `main` 或推送 `v*` 标签时运行，也可手动触发。用 Bun 1.3.11 和临时测试进程验证授权回调、原生决策路由和 MCP 工具，并用 `npm pack --dry-run` 核对公开包的文件清单。标签须为 `vX.Y.Z`，数字段不能有多余的前导零。此流程只做检查，不请求发行权限或发布附件。

本地可在**没有初始化 Core 的干净克隆**中执行 `act push -P ubuntu-24.04=catthehacker/ubuntu:act-latest --container-daemon-socket -`。首次运行会下载依赖，无需提供 GitHub 或 EMRank 凭据。

## 维护者构建

有私有 Core 权限的维护者可在插件仓库根目录执行下列命令。为每个平台单独准备该应用的发行材料。

```powershell
git submodule update --init --checkout core
$env:EMRANK_BUILD_CLIENT_ID = "emrank-magpie"
$env:EMRANK_COMPILED_ISSUER = "https://emrank.tech"
$env:EMRANK_BUILD_ID = "<prepare 返回的 build_id>"
$env:EMRANK_BUILD_SECRET_FILE = "<受保护的 build_secret 文件绝对路径>"
node build.mjs
```

脚本用 Cargo 的 `magpie` 特性构建 `emrank-magpie`，复制到 `bin/<process.platform>-<process.arch>/`，如 `bin/win32-x64/emrank-magpie.exe` 或 `bin/linux-x64/emrank-magpie`。请匹配运行 Magpie 插件的 Bun 架构，在 Unix 保留可执行权限。Windows 构建路径过长时，可把 `CARGO_TARGET_DIR` 设为较短的绝对路径。正式分发前需完成各目标的 `verify` 和整批 `release`，构建输入和用户数据请勿打包。
