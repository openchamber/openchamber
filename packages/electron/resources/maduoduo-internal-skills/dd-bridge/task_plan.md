# DD 多工作区 Session 发现计划

## 目标

让 `/dd ls` 从少量受控工作区和可用发现源收集顶层 session，按 stable session ID 去重，按 `updated_at_ms` 倒序返回最近 10 个，同时保持普通列表零 export 和低延迟。

## 阶段

- [complete] 1. 确认配置、发现接口、快照与卡片现状
- [complete] 2. 实现受控多目录和轻量多源聚合
- [complete] 3. 更新卡片、健康字段和快照
- [complete] 4. 新增测试并同步协议文档
- [complete] 5. 配置两个工作区并执行离线验证
- [in_progress] 6. 异步重启 Controller 并完成真实 Feishu 验收

## 截图自动交付修复

- [complete] 对齐飞书入站、执行报告和图片投递日志
- [complete] 扩展“截一张图/截个图/发图”显式图片交付意图
- [complete] 通过图片交付专项、78 项全量测试和重启健康检查
- [pending] 用户从飞书重新发送一次截图请求，确认单消息原生图片闭环

## 验收标准

- 同时发现 `CAD技能对比、任务进度与修复规范`、`加载欧若拉`、`加载Shrek测试用例与cases目录`。
- 普通 `/dd ls` 不调用 `opencode export`。
- CLI 列表最多调用一次；Desktop/Server 按受控目录并行查询。
- 顶层 session 按 stable ID 去重，按 `updated_at_ms` 倒序，只显示最近 10 个。
- Feishu 索引快照继续按 `open_id + chat_id` 隔离，`/dd 1` 不实时重排。
- Controller 重启后健康检查通过，且只有一个 supervisor 和一个 child。

## 错误记录

| 错误 | 次数 | 处理 |
|---|---:|---|
| 无 | 0 | - |
