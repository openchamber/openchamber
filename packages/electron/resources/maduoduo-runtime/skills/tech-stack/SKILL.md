---
name: tech-stack
description: 团队项目技术栈规范，涵盖前端、后端、数据库、包管理、API、部署及页面拆分约定。
---

# 技术栈规范

## 前端

| 类别 | 技术 |
|------|------|
| UI 框架 | React (>=19.2.8) + TypeScript (>=6.0, <7.0) |
| 构建工具 | Vite (>=8.1.5) |
| 组件库 | Ant Design (>=6.5.2) / shadcn/ui |
| 样式方案 | Tailwind CSS (>=4.3.3) |
| 服务端状态 | TanStack Query |
| 客户端状态 | Zustand |
| 包管理 | pnpm |

### 路由方案选型

| 场景 | 方案 | 说明 |
|------|------|------|
| 后台管理、内部系统（纯前端） | React Router + Vite (SPA) | 无需 SEO，构建快，部署简单 |
| 全栈项目（前后端一体） | Next.js | API Routes / Server Actions 同仓开发，无需额外后端服务 |
| 官网、营销页、需要 SEO | Next.js (SSR) | 服务端渲染，更好的 SEO 和首屏性能 |


### UI 组件库选型

| 场景 | 方案 | 说明 |
|------|------|------|
| 后台管理、内部系统 | Ant Design | 开箱即用，组件丰富，适合效率优先的管理后台 |
| 用户端、UI 定制要求高 | shadcn/ui | 基于 Radix，源码完全可控，样式定制灵活 |

> 原则：**后台用 Ant Design，C 端用 shadcn/ui**。

### 页面规范

- 一个菜单项对应一个路由、一个页面文件，放在 `src/pages/` 下
- 复杂页面操作根据情况抽取组件（`src/components/`）或拆分为子页面（`src/pages/<parent>/<child>.tsx`）
- 全局共享组件放在 `src/components/`，页面私有组件放在 `src/pages/<page>/components/`

## 后端

| 语言 | 框架 | ORM |
|------|------|-----|
| Python | FastAPI | SQLAlchemy 2.0 (async) |
| Node.js | Fastify | — |
| Go | Gin | — |

## 包管理

- Python: `uv`
- Node.js: `pnpm`
- Go: `go mod`

## 数据库

| 用途 | 数据库 |
|------|--------|
| 主数据库 | PostgreSQL |
| 嵌入式/分析 | DuckDB |
| 测试/轻量 | SQLite |

### 数据库凭据

- 密码走 `DB_PASSWORD` 环境变量，必填无默认
- 生成命令：`openssl rand -base64 32 | tr -dc 'A-Za-z0-9' | head -c 32`（大小写+数字、URL 安全，避免连接串特殊字符需编码）
- `DATABASE_URL` 必填，代码里不设默认值，缺失即报错

### 库命名规范

- 库名 通过 `DB_NAME` 环境变量参数化，禁止写死具体库名
- 中间件集成到别的应用时，库名由宿主应用的 `DB_NAME` 决定，不内置默认库名
- **database per service（每服务独立库）**：每个后端服务用自己独立的数据库，禁止多个服务共用一库。
  - 原因：`goose` 迁移用默认的 `goose_db_version` 表记录版本。若两个服务（如认证中心与业务后端）共用一库，
    各自的迁移版本号会写进同一张表，版本号重叠/顺序颠倒会导致 goose 报 "missing migrations" 拒绝迁移。
  - 示例：auth-center 用 `auth_center` 库，业务后端用 `ai_conan` 库，各自 `goose_db_version` 独立。
  - 若确实需要逻辑隔离而非物理隔离，也必须确保各服务迁移的 goose 表不同（如 `-table <service>_goose_db_version`）或用独立 schema + 独立 goose 表。
- 迁移用 goose 的默认表时，务必保证**每服务一个独立库**，不要在宿主 compose 里把两个服务的 DATABASE_URL 指向同一库。

### 表与字段命名规范

- 表名统一 单数英文小写 + snake_case
- 关联外键：单数 + `_id`（如 `user_id`）
- 禁止单复数混合命名、禁止大写、禁止驼峰
- JSON API 返回字段用 camelCase, 允许复数（数组一律加 s）
- 避坑：单复数同形词（`series`、`species`）保持原样

示例（业务含义「多条跟进问题 follow-up」）：

- PG 库字段：`follow_up text[]` ✅（单数）
- Go 结构体（GORM 映射，db tag 优先）：
  ```go
  type ChatRecord struct {
      FollowUp []string `gorm:"column:follow_up" json:"followUps"`
  }
  ```

- 前端收到的 JSON：
  ```json
  { "followUps": [] }
  ```

### 数据库迁移

- 迁移用 [goose](https://pressly.github.io/goose/)；团队需要自建只含二进制的 goose 镜像；migrations 通过 `./migrations:/migrations` 挂载
- SQL 写成幂等、可重复执行不报错：`CREATE TABLE IF NOT EXISTS` / `CREATE INDEX IF NOT EXISTS` / `ALTER TABLE ADD COLUMN IF NOT EXISTS`
- **主迁移与组件迁移必须分库**：宿主应用主迁移（如项目业务表）和它引入的中间件/组件自带迁移（如 auth-center 启动时跑的迁移）不能指向同一库。
  两者都用 goose 默认 `goose_db_version` 表，共用一库会因版本号重叠报 `missing migrations`。正确做法是各自独立库（见上方“database per service”）。
- 迁移文件用 `goose create <name> sql` 命令生成，会自动带上 `YYYYMMDDHHMMSS` 时间戳前缀（如 `20260819000010_create_data_source.sql`），不要手动创建/手写版本号。
- 不同服务的迁移版本号区间可能重叠，这也是为什么必须分库（见上方“database per service”）。

## 部署

### Docker Compose

- 容器编排：Docker Compose，每个服务独立 Dockerfile
- 环境变量通过 `.env` 管理；必填项用 `${VAR:?错误提示}` 强制校验，缺失直接报错
- 镜像统一推送团队 Registry，tag 用 `YYYYMMDD` 日期；部署只 pull、不在部署机本地 build（build once → push → 团队共享）
- 依赖加速源见 install 技能

### 容器网络与地址约定

- 服务间调用一律用容器名（`redis` / `postgres` / auth-center:4000`），不写 `localhost`
- `localhost` 仅用于本地开发时宿主机访问
- 内部服务/中间件不映射宿主端口（避免端口冲突），只暴露对外入口

## API 规范

- 风格：RESTful
- 使用标准 HTTP 方法（GET/POST/PUT/PATCH/DELETE）
- 资源路径使用复数名词（如 `/api/users`）
- 分页请求参数：`?page=&size=`（page 从 1 起；size 默认 20，无上限）
- 响应格式统一：`{ code, message, data }`

### 分页与 data 结构约定

- 分页列表：`data` 直接放 `items` / `total` / `page` / `size`：

  ```json
  {
    "code": 0,
    "message": "ok",
    "data": { "items": [], "total": 20, "page": 1, "size": 20 }
  }
  ```

- 单对象：`data` 直接放对象本身，不再包资源名 key：

  ```json
  { "code": 0, "message": "ok", "data": { "id": 1, "username": "admin" } }
  ```

  （❌ 反例：`data: { "user": { ... } }`，多包了一层）

- 非分页数组：`data` 直接返回数组 `[...]`（❌ 反例：`data: { "users": [...] }`）
- 禁止双重包裹：不得出现 `data: { data: ... }` 之类多层嵌套