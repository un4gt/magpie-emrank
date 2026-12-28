# EMRank for Magpie

让 Magpie 用 EMRank 识别消息意图，按你的路由规则分配请求。比如把「帮我修这个报错」交给编程模型，把「润色这封邮件」交给写作模型。

需要检索资料时，智能体可以通过插件工具把文本转成向量，或把最相关的文档排到前面。插件会保留原来的聊天模型和本地记忆设置。

## 安装与登录

1. [下载插件](https://github.com/un4gt/magpie-emrank/releases/latest)。按系统选择以 `windows-x64.zip` 或 `linux-x64.zip` 结尾的文件并解压。Linux 用户先[完成初次设置](https://github.com/un4gt/magpie-emrank/blob/main/GUIDE.md#linux)。
2. 在 Magpie 桌面端的插件管理里选择本地安装，选中解压出的 `magpie-emrank` 文件夹，点击「安装」。安装后请保留这个文件夹。
3. 登录 EMRank 时选择 **Sign in with EMRank**。在浏览器里选择授权时长并确认，把一次性授权码粘贴回 Magpie 的登录框。
4. 打开意图路由设置，选择以 `emrank/` 开头的决策模型作为路由组的分类器，例如 `emrank/cloudflare/clef-flash`。

登录后，在账号用量卡片里可以查看授权期限和当天的优惠使用次数。

[命令行安装、接入智能体工具与撤销授权](https://github.com/un4gt/magpie-emrank/blob/main/GUIDE.md)
