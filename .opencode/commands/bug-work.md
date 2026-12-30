---
description: Pick verified bugs and fix them — "шо в нас по ерорам?" starter
---

Focus, if any: $ARGUMENTS

The maintainer wants to fix real bugs without touching the GitHub UI. Run this as a conversation, not a report:

1. **Find the bug.** A named issue: open it directly. Otherwise gather the menu: `gh issue list --state open --label root-cause:found --json number,title,labels,comments` — bugs whose intake comment cites a traced mechanism with file:line.
2. **Check for a PR in flight.** The issue's linked PRs and `gh pr list --state open --search "<N> OR <error string>"` can reveal an existing fix. Credit its author and route it to `pr-review` to avoid duplicate assignments and competing submissions. Reproduce the bug and compare alternative fixes locally when useful. Sandbox untrusted code away from host access and credentials.
3. **Choose by focus and severity.** For a menu, give a few candidates with symptoms, mechanisms and scope. For a fix request, take the named bug or pick a strong match, favoring data loss and regressions.
4. **Check current behavior.** Intake notes can go stale. If main already fixes the reported path, cite the evidence and propose a fixed-close.
5. **Fix and prove it.** Use the regression case and focused checks. See [sync rules](../../.agents/skills/openchamber-change-discipline/references/sync-state-invariants.md) for sync bugs and `performance-engineering` for hot paths.
6. **Close the loop.** You can commit your own finished, proven work locally. Use `fixes #<N>` for resolved issues and `Part of #<N>` for partial work. GitHub auto-closes on the default branch. Push and issue writes need authorization.
