# <picture><source media="(prefers-color-scheme: dark)" srcset="docs/references/badges/openchamber-logo-dark.svg"><img src="docs/references/badges/openchamber-logo-light.svg" width="32" height="32" align="absmiddle" /></picture> OpenChamber

[English](README.md) | 简体中文

[![GitHub stars](https://img.shields.io/github/stars/openchamber/openchamber?style=flat&labelColor=100F0F&color=66800B)](https://github.com/openchamber/openchamber/stargazers)
[![GitHub release](https://img.shields.io/github/v/release/openchamber/openchamber?style=flat&labelColor=100F0F&color=205EA6)](https://github.com/openchamber/openchamber/releases/latest)
[![Discord](https://img.shields.io/badge/Discord-join.svg?style=flat&labelColor=100F0F&color=8B7EC8&logo=discord&logoColor=FFFCF0)](https://discord.gg/ZYRSdnwwKA)
[![Support the project](https://img.shields.io/badge/Support-Project-black?style=flat&labelColor=100F0F&color=EC8B49&logo=patreon&logoColor=FFFCF0)](https://www.patreon.com/openchamber)

> [!IMPORTANT]
> 🎄 我们的团队将于 12 月 25 日至 1 月 2 日放假，回来后会继续处理 issue 和 PR。感谢你的耐心等待，祝节日快乐！

<a href="https://www.blacksmith.sh/"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/references/badges/blacksmith-dark.svg"><img src="docs/references/badges/blacksmith-light.svg" height="28" alt="CI powered by Blacksmith" /></picture></a>

## 编程智能体之家

**与一个智能体协作，或同时协调数十个。自由选择模型，在自己的机器上运行智能体，随时换台设备继续工作。**

打开项目，让智能体排查一个 bug。你可以逐行审查修复方案，与另一个模型的方案做比较，也可以在手机上继续同一段对话。

OpenChamber 是开源软件。桌面版和网页版均内置 OpenCode。如果你已在使用 Claude Code，可以通过 [Claude Agent](https://docs.openchamber.dev/zh-cn/integrations/#claude-code) 连接本机的 CLI。你也可以使用 [VS Code 扩展](packages/vscode/README.md)。

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/references/desktop_dark.png"><img src="docs/references/desktop_light.png" alt="OpenChamber 桌面应用"></picture>

<details>
<summary>更多截图</summary>

![VS Code 扩展](packages/vscode/extension.jpg)

<p>
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/references/mobile/new_session_dark.png"><img src="docs/references/mobile/new_session_light.png" width="30%" alt="OpenChamber 移动端新建会话"></picture>
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/references/mobile/chat_dark.png"><img src="docs/references/mobile/chat_light.png" width="30%" alt="OpenChamber 移动端聊天"></picture>
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/references/mobile/context_usage_dark.png"><img src="docs/references/mobile/context_usage_light.png" width="30%" alt="OpenChamber 移动端上下文与用量"></picture>
</p>

</details>

## 你可以用 OpenChamber 做什么

### 把项目中的一个方向交给负责人

[负责人](https://docs.openchamber.dev/zh-cn/leads/) 会协调其他智能体，检查工作成果，并决定下一步做什么。例如：“让上传在重启后能断点续传。让一个智能体复现问题，另一个负责修复。把测试通过的结果给我看。改 API 前先问我。”

### 自动持续推进的目标

为会话设定终点，用 **Session Goals**。OpenChamber 会在每一轮结束后检查结果，并让智能体持续工作，直到目标完成、受阻，或达到你设定的上限。关闭应用后，它仍会继续运行。

### 比较并组合多次运行

使用 **Multi-run**，把同一任务同时交给最多五个模型，每个模型在独立会话中运行，也可以各自使用独立的 worktree。查看每个模型实际完成的内容，选出最佳结果，或用 **Fusion** 把各家最强部分组合成一个新会话。

### 逐项查看改动的导览

**Changes Walkthrough** 会把大型 diff 变成一次由 AI 引导的逐项导览。它把相关改动分成步骤，按改动本身的逻辑顺序排列，并说明各部分如何组合在一起。

### 查看正在运行的应用

用 **Preview** 在对话旁打开你的应用。指向某个元素，即可把它的截图、样式、位置和浏览器错误发给智能体。你不用再费劲描述“就是这里这个东西”。桌面应用的内置浏览器对任何网页都能做同样的事。

### 从 issue 到 pull request 的 GitHub 上下文

从 GitHub issue 或 pull request 启动会话，并附带相关上下文。把失败的检查或审查意见发回给智能体，然后在 OpenChamber 中更新或合并 pull request。

### 在另一台设备上继续

在桌面、Web/PWA、VS Code、iOS 或 Android 上打开同一批项目和会话。查看进度、回答问题、审查改动，并重新接入正在运行的终端。

### 私有远程访问

用一次性二维码配对设备，通过 **Private Relay** 建立连接，无需开放端口，也不必暴露公共服务器。连接全程端到端加密，可随时撤销。还支持直连、局域网/VPN 访问、Cloudflare/Ngrok 隧道和 SSH。

### 跨项目跟踪工作

查看哪些会话正在工作、等待处理、已完成或已失败，并查看审批、定时任务、服务商限额、token 用量和费用。把会话整理到文件夹中，笔记、待办和可复用的项目操作也可以放在手边。

### 安排周期性工作

按一次性、每日、每周或 cron 计划运行一条提示词。定时任务可以使用 Session Goals，因此会持续朝着目标推进，而不会在一次回复后停下。

## 在你工作的地方使用它

| 平台 | 用途 |
| --- | --- |
| **桌面** | macOS、Windows 和 Linux 上的完整工作区，支持多窗口、Mini Chat、远程机器、SSH 和原生通知 |
| **Web / PWA** | 在浏览器中打开工作区，把它安装为应用，并通过后台通知保持最新状态 |
| **VS Code** | 让会话留在代码旁边，把选中的内容发给智能体，在编辑器中打开结果，并比较并行运行 |
| **iOS / Android** | 离开书桌也能审查和调整工作，接收完成提醒，并用触控操作终端 |
| **CLI / Server** | 在工作站或服务器上运行 OpenChamber，安排任务、管理远程访问，并让它在登录后持续可用 |

## 快速开始

### macOS、Windows 和 Linux 桌面版

从 [GitHub Releases](https://github.com/openchamber/openchamber/releases/latest) 下载最新版本。桌面版内置了与之匹配的 OpenCode CLI，无需另行安装 OpenCode。

也可以从包管理器安装：

```bash
brew install --cask openchamber          # macOS
winget install OpenChamber.OpenChamber   # Windows
```

`main` 的夜间构建见 [Canary 版本](https://github.com/openchamber/openchamber/releases/tag/canary)。今晚就能用上明天的版本。

Linux 版本提供 x86_64 和 ARM64 两种架构，格式包括 `.deb`（Debian、Ubuntu）、`.rpm`（Fedora、openSUSE）和 AppImage。安装包会把 OpenChamber 放入应用菜单；应用内更新安装新包时需要输入密码：

```bash
sudo apt install ./OpenChamber-*-linux-amd64.deb    # Debian, Ubuntu
sudo dnf install ./OpenChamber-*-linux-x86_64.rpm   # Fedora
```

AppImage 无需安装。把它设为可执行，并放在可写的位置，这样应用内更新才能工作；第一次启动时，它会把自己加入应用菜单：

```bash
chmod +x OpenChamber-*.AppImage
./OpenChamber-*.AppImage
```

直接运行 OpenChamber 的 `.AppImage` 需要 FUSE（`libfuse.so.2`）。没有 FUSE 时，请安装 `.deb` 或 `.rpm`，或者[解包 AppImage 并运行 `AppRun`](packages/docs/content/docs/zh-cn/install.mdx#桌面)。

### VS Code

从 [Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=fedaykindev.openchamber) 安装 OpenChamber，或在扩展中搜索“OpenChamber”。

### iOS 和 Android

在 [TestFlight](https://testflight.apple.com/join/5ek6GU1E) 加入 iOS 测试版。Android 可从 [Canary 版本](https://github.com/openchamber/openchamber/releases/tag/canary) 下载 `.apk`。

### Web 和 PWA 用的 CLI

需要 Node.js 24.14 或更高版本。CLI/Web 内置了与之匹配的 OpenCode 服务，无需另行安装 OpenCode。VS Code 使用你已安装的 [OpenCode CLI](https://opencode.ai)。

```bash
curl -fsSL https://raw.githubusercontent.com/openchamber/openchamber/main/scripts/install.sh | bash
openchamber --ui-password be-creative-here
```

常用命令：

```bash
openchamber status
openchamber connect-url --qr
openchamber tunnel start --provider cloudflare --mode quick --qr
openchamber startup enable
openchamber logs
openchamber stop
openchamber update
```

OpenChamber 默认只绑定到 localhost。只在可信网络上使用 `--lan`，并用 `--ui-password` 保护浏览器访问。

### Docker

每个版本都会发布适用于 Linux x86_64 和 ARM64 的 `ghcr.io/openchamber/openchamber`，并内置 OpenCode。容器监听的范围超出了自身，因此需要设置 UI 密码：

```bash
docker run -d --name openchamber -p 127.0.0.1:3000:3000 \
  -e OPENCHAMBER_UI_PASSWORD=be-creative-here \
  -v openchamber-config:/home/openchamber/.config \
  -v openchamber-data:/home/openchamber/.local \
  -v openchamber-ssh:/home/openchamber/.ssh \
  -v openchamber-workspaces:/home/openchamber/workspaces \
  ghcr.io/openchamber/openchamber:latest
```

打开 `http://localhost:3000`。更换容器时，数据卷会保留设置、会话、SSH 密钥和项目。要固定某个版本，把版本号用作标签，例如 `:2.8.0`。

## 指南

深入了解 OpenChamber 指南：

- [快速开始](packages/docs/content/docs/quickstart.mdx)
- [安装](packages/docs/content/docs/install.mdx)
- [连接设备](packages/docs/content/docs/connect-devices.mdx)
- [Private Relay](packages/docs/content/docs/private-relay.mdx)
- [Multi-run](packages/docs/content/docs/multi-run.mdx)
- [Session Goals](packages/docs/content/docs/session-goals.mdx)
- [Changes Walkthrough](packages/docs/content/docs/walkthrough.mdx)
- [预览与开发服务器](packages/docs/content/docs/preview.mdx)
- [GitHub 工作流](packages/docs/content/docs/github.mdx)
- [移动端](packages/docs/content/docs/mobile.mdx)
- [安全](packages/docs/content/docs/security.mdx)
- [故障排查](packages/docs/content/docs/troubleshooting.mdx)

自托管细节见[反向代理指南](docs/REVERSE_PROXY.md)。自定义主题的编写方法见[自定义主题指南](docs/CUSTOM_THEMES.md)。

## 为什么选择 OpenCode？

OpenChamber 使用 [OpenCode](https://opencode.ai) 运行编程智能体。我们选择它，是因为它开源、API 稳定且易于扩展。

其余工作流由 OpenChamber 处理。你可以决定要尝试什么、让智能体保持方向、审查结果、从另一台设备连接，并发布改动。

OpenChamber 是由一个小团队开发的独立项目，与 OpenCode 团队没有隶属关系。

## 参与贡献

修复 bug 的 PR 欢迎提交，请附上对应的 bug 报告链接。功能和行为变更先从[功能请求](https://github.com/openchamber/openchamber/issues/new?template=feature_request.yml)开始，只有标记为 `accepted` 后才开始开发。打开 PR 前先读 [CONTRIBUTING.md](./CONTRIBUTING.md)，了解开发环境配置、审查约定，以及没有关联 issue 的 PR 会如何处理。文档编写指南见 [`packages/docs`](packages/docs/README.md)。

Bug 请提交到 [issues](https://github.com/openchamber/openchamber/issues/new/choose)。问题请发到 [Q&A 讨论区](https://github.com/openchamber/openchamber/discussions/categories/q-a)。

## 致谢

特别感谢：

- [OpenCode](https://opencode.ai) 提供了 OpenChamber 所依托的 API 和开源架构
- [Pierre](https://pierrejs-docs.vercel.app/) 提供了 diff 查看器和语法高亮
- [T3 Code](https://github.com/pingdotgg/t3code) 团队为 [libghostty-vt](https://github.com/ghostty-org/ghostty) 编写了浏览器适配器，我们的终端构建在其上
- [Yulia Ivashko](https://github.com/yulia-ivashko) 编写了每次成功推送时播放的烟花庆祝动画
- 所有贡献了代码、报告了 bug 或分享过想法的人

## 许可证

MIT
