# base: Keep a unified change's deleted lines together

With `inline="wordLine"` a change's lines are paired by place (`0021-diff-word-line`). When a change deletes more lines than it adds, the unified layout showed the pairs' deleted and added lines first and the deleted lines left over after them:

```
-const a = 1
+const two = 2
-const b = 1
-const c = 1
```

Pierre and git show every deleted line, then the added ones. Pierre parts a change only when its pairs moved to a better place further down. The unified layout now does the same: a change whose pairs start at its first line stays whole.

## Tests

`cargo test -p nsh-base --lib diff::layout`.
