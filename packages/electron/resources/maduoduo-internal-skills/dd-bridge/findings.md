# Findings

- 当前 `/dd ls` 使用单一 Desktop active directory；Desktop 非空时不查询其他目录。
- Feishu 快照中的 `加载欧若拉` 与 `加载Shrek测试用例与cases目录` 位于 `C:\Users\zjywa`。
- `CAD技能对比、任务进度与修复规范` 位于 `C:\Users\zjywa\Shrek 第5轮优化`。
- 当前普通 `/dd ls` 已使用 `enrich_limit=0`，可继续保持零 export。
- OpenCode Server 已有按 directory 查询能力；CLI 列表应全局最多执行一次。
- 排序本身不是瓶颈，外部请求数量和是否执行 export 才是主要性能因素。
