---
name: install
description: 工具与依赖下载、安装指南。当需要安装任何软件、开发工具、项目依赖、或配置代理/镜像时使用此技能
---

## 一、现代工具链使用

### Node.js 
使用 pnpm 安装依赖

设置国内镜像源: `pnpm config set registry https://registry.npmmirror.com`

### Python 
使用 venv 或 conda 进行虚拟环境管理。

优先使用 uv 安装依赖：
- 新项目直接用 uv 
- 旧项目存在 requirements.txt，为兼容旧的安装方式，使用 uv pip install
- 使用加速源：https://pypi.tuna.tsinghua.edu.cn/simple

### Go 
使用国内镜像加速

```
go env -w GOPROXY=https://goproxy.cn,direct
go env -w GOSUMDB=gosum.io+ce6e7565+AY5qEHUk/qmHc5btzW45JVoENfazw8LielDsaI+EbY=
```

### Docker
使用加速镜像前缀：
- docker.io       → docker.m.daocloud.io
- quay.io         → quay.m.daocloud.io
- registry.k8s.io → k8s.m.daocloud.io

示例：
- nginx:1.31.1 → docker.m.daocloud.io/nginx:1.31.1
- registry.k8s.io/etcd:v3.5.30 → k8s.m.daocloud.io/etcd:v3.5.30

### Homebrew
安装软件时必须跳过自动更新：`HOMEBREW_NO_AUTO_UPDATE=1 brew install <package>`

国内镜像
```
export HOMEBREW_BREW_GIT_REMOTE="https://mirrors.tuna.tsinghua.edu.cn/git/homebrew/brew.git"
export HOMEBREW_CORE_GIT_REMOTE="https://mirrors.tuna.tsinghua.edu.cn/git/homebrew/homebrew-core.git"
```

### Github 
使用 https://ghfast.top 前缀代理加速， 格式：`https://ghfast.top/<原始 GitHub URL>`

```bash
# 原地址
wget https://github.com/project-zot/zot/releases/download/v2.1.20/zot-linux-arm64

# 加速地址
wget https://ghfast.top/https://github.com/project-zot/zot/releases/download/v2.1.20/zot-linux-arm64

# 其他示例
git clone https://ghfast.top/https://github.com/stilleshan/dockerfiles

curl -O https://ghfast.top/https://raw.githubusercontent.com/stilleshan/dockerfiles/main/README.md
```

如果上述加速地址不可用，查看：https://ghproxy.link

### Hugging Face
下载模型或数据集时使用 hf-mirror.com 加速：

```bash
export HF_ENDPOINT=https://hf-mirror.com
```

以下库均会生效：
- `transformers` 
- `datasets` 
- `huggingface-cli`
- `sentence-transformers` 

