# Chat actions in a worktree

`worktree_chat_tests.blood.txt` expects every chat action to work in a project's
worktree. On `579184a8e6` it fails: the server refuses eight of them. Compare the
expectation with `packages/web` first, then move the file to
`packages/server-blood/server/worktree_chat_tests.blood`.
