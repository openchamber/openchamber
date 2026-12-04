---
name: git
description: Git 操作指南。当需要执行 /git init 项目初始化、git 分支切换、合并、提交、推送、解决冲突等操作时使用此 skill。
---

## 提交技巧

### 精细提交
一次提交应该只包含相关改动文件。例如，对于两个错误的修复应该进行两次不同的提交。

### 频繁提交
一次提交应只对应一个“瘦”的功能，从而达到频繁提交的目标。

### 中文优先
除非特定技术名词，否则提交信息的具体描述优先使用中文。

## 规范

### 提交规范
遵循 Conventional Commits specification。

```
<type>[optional scope]: <description>

[optional body]
```

type 可选值：feat,fix,test,docs,build,chore,ci,perf,refactor,revert,style

### 分支规范
类似提交规范，使用提交规范的 type 开头，/ 分割描述，使用 - 连接多个单词。

示例：
- feat/xx
- fix/xx-yy

注意：不要使用 `/` 及 `-` 以外的特殊字符

## 命令：/git init

执行参数 `init` 时进行完整项目初始化，不询问用户，直接执行：

1. 如当前目录不是 git 仓库，运行 `git init`
2. 对 `templates/` 目录下的每个模板文件，不存在则直接复制，已存在则智能合并

### 模板文件

| 模板 | 目标路径 | 说明 |
|------|---------|------|
| [templates/.gitattributes](templates/.gitattributes) | `./.gitattributes` | 统一文本文件换行符为 LF，标注二进制文件类型 |
| [templates/.gitignore](templates/.gitignore) | `./.gitignore` | 涵盖常见忽略规则 |
| [templates/pre-commit](templates/pre-commit) | `.git/hooks/pre-commit` | 提交前自动检查 |
| [templates/ruff.toml](templates/ruff.toml) | `./ruff.toml` | ruff 配置（pre-commit 依赖） |
| [templates/eslint.config.mjs](templates/eslint.config.mjs) | `./eslint.config.mjs` | ESLint 配置（pre-commit 的 JS/TS 检查依赖） |

### 目标文件不存在
直接复制模板到目标路径

```bash
cp ~/.agents/skills/git/templates/.gitattributes ./
cp ~/.agents/skills/git/templates/.gitignore ./
cp ~/.agents/skills/git/templates/ruff.toml ./
cp ~/.agents/skills/git/templates/eslint.config.mjs ./

mkdir -p .git/hooks
cp ~/.agents/skills/git/templates/pre-commit .git/hooks/pre-commit
chmod +x .git/hooks/pre-commit
```

### 目标文件已存在
合并原则：
1. 先读取现有文件内容，理解其逻辑和结构
2. 读取模板文件，理解标准规则
3. 智能合并：
 - 保留原有逻辑，不破坏已有功能
 - 如果现有文件已有类似规则，保留原版本或增强
 - 如果现有文件缺少模板中的某些规则，添加进去
 - 保持与现有文件风格一致
4. 将合并后的内容写回目标路径
