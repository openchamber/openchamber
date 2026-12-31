# Skill reads

The adapter supplies one `Reader` per profile, runtime and access boundary. Serialize reader calls, release the lock while waiting for OpenCode and keep the original `Request` and checkout pin through completion. Concurrent reads can finish out of order. An older response cannot replace a newer cached answer for the same scope. Invalidate after a skill or config change, access change or upstream restart. A 409 means discard the stale result and retry. Detail and file reads use fresh upstream data and fresh disk reads. The adapter checks access again before publishing them.

Use the resolved authorized directory and worktree root, or empty strings for no project. Pass the effective OpenCode config directory, home, optional XDG cache home and the ordered, authorized local roots from `skills` or `skills.paths`. Expand relative and home paths in the adapter and exclude URLs. All roots must be stable absolute POSIX paths. A remote location alone grants no filesystem access. Supporting files resolve inside the selected skill folder through `ocfiles`. Discovery follows directory symlinks inside each root and skips ancestor cycles. Markdown reads are capped at 4 MiB and supporting files at 16 MiB. The walk allows 32,768 folders and 128 levels. No content is evaluated.

Disk discovery follows `skills.ts`, including the counterintuitive order from the current directory up to the worktree root, followed by home `.opencode`, configured paths and caches. Later names replace earlier rows in place. A fresh OpenCode list wins over disk. On failure disk wins over remembered rows, which never retain instructions. Wait for the first upstream result. For a warm request use `.Late` after 1 second and pass the eventual `.Answer` back for the next read. A late same-scope answer counts as current for less than 60 seconds. Failures always report `openCodeSkillsUnavailable`.

The picker lists `skills`, including disk-only and manual entries. Work status counts `modelSkillIds` from the last OpenCode answer for that directory and mode, before merging with disk. A failure without a previous answer omits the field. An empty successful answer clears it. Shared rows never supply model IDs.

The adapter owns plugin readiness, directory headers, upstream calls, global MCP filtering inputs and the managed launch environment. `claude_disabled` is absent for an unmanaged runtime. `disableModelInvocation` describes the Markdown policy. OpenCode owns actual invocation permission. Reads do not mutate skill switches, installations or catalogs.

`repository.blood` holds the rules for a downloaded repository: folders, warnings, refusals, the installed digest, the saved scans and the installed sources. It never touches the network or files.

`catalog.blood` and `switch.blood` hold the pure catalog, repository address and policy edit rules. The adapter owns files, access and refusals.
