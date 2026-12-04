---
name: ssh-connect
description: SSH 远程服务器连接助手。当用户需要通过 SSH、SCP、rsync 连接远程服务器，或说"连接136"、"ssh 136"、"scp 文件到136"、"在136上执行xxx"等操作时使用此 skill。支持用 IP 最后一段匹配 known_hosts 中的完整 IP，默认 root/22 端口免密登录。支持自定义端口/用户，自动记录到 ~/.ssh/config。
---

# ssh-connect

## 何时使用

当用户表达以下意图时触发本 skill：

- "ssh 136"、"连接 136"、"连到 148"
- "scp xxx 136:/tmp"、"传文件到 136"、"从 136 下载 xxx"
- "rsync xxx 136:/path"、"同步到 136"
- "在 136 上执行 xxx"、"136 上运行命令"

## 示例

| 用户输入 | 解析后匹配 | 最终命令 |
|---------|-----------|---------|
| `ssh 192.168.3.136` | 完整 IP，直接使用 | `ssh root@192.168.3.136` |
| `ssh 136` | 短名匹配 `192.168.3.136` | `ssh root@192.168.3.136` |
| `ssh 80` | 短名匹配 `218.95.125.80`，known_hosts 中有 `:2233` | `ssh root@218.95.125.80 -p 2233` |
| `scp a.txt 136:/tmp` | 短名匹配 `192.168.3.136`，config 中有 `User admin Port 2222` | `scp a.txt admin@192.168.3.136:/tmp -P 2222` |

## 工作流

### Step 1: 解析 known_hosts

```bash
awk '{print $1}' ~/.ssh/known_hosts ~/.ssh/known_hosts.old 2>/dev/null | sort -u
```

解析规则：
- `192.168.3.134` → IP=192.168.3.134，端口默认 22
- `[223.106.234.6]:18062` → IP=223.106.234.6，端口=18062

### Step 2: 解析用户输入

先判断用户输入的是完整 IP 还是短名：

- **完整 IP**（如 `192.168.3.136`，含3个点）→ 直接使用该 IP，无需匹配。但如果不在 known_hosts 中，提示用户可能首次连接。
- **短名**（如 `136`，纯数字不含点）→ 与 Step 1 结果的 IP 最后一段匹配：
  - **唯一匹配** → 使用该 IP
  - **多个匹配** → 列出所有匹配项供用户选择
  - **无匹配** → 询问用户输入完整 IP

### Step 3: 读取 ~/.ssh/config

检查 `~/.ssh/config` 中是否有匹配该 IP 的 Host 块：

```bash
grep -A 20 "^Host <IP>$" ~/.ssh/config 2>/dev/null
```

提取 `User`、`Port`、`ProxyJump`、`IdentityFile` 等信息。

### Step 4: 确定连接参数

优先级：`~/.ssh/config` > `known_hosts` 中端口 > 默认值 (`root` / `22`)

### Step 5: 检查免密登录

```bash
ssh -o BatchMode=yes -o ConnectTimeout=5 -o StrictHostKeyChecking=accept-new <USER>@<IP> -p <PORT> exit
```

| 结果 | 处理 |
|------|------|
| 成功（exit code 0） | 继续 Step 6 |
| `Permission denied` | 提示用户先执行 `ssh-copy-id <USER>@<IP> -p <PORT>` |
| `Connection refused` / `Connection timed out` | 端口可能不对，询问用户确认 |
| `Host key verification failed` | 提示用户手动确认 host key 后重试 |

### Step 6: 执行命令

展示以下完整命令给用户，确认后执行：

```bash
# 交互式 SSH
ssh <USER>@<IP> -p <PORT>

# SCP 传输
scp <local_path> <USER>@<IP>:<remote_path> -P <PORT>

# rsync 同步
rsync -avz <local_path> <USER>@<IP>:<remote_path> -e "ssh -p <PORT>"

# 远程执行命令
ssh <USER>@<IP> -p <PORT> '<command>'
```

### Step 7: 记录非标参数到 ~/.ssh/config

如果用户指定了非 `root` 用户或非 `22` 端口，且 `~/.ssh/config` 中尚未记录，向用户展示以下内容并确认后追加：

```
Host <IP>
    User <user>
    Port <port>
```

确认后执行：

```bash
cat >> ~/.ssh/config << 'EOF'

Host <IP>
    User <user>
    Port <port>
EOF
```

> 注意：写入时在前面留一个空行以与已有配置分开。

