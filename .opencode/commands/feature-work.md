---
description: Pick an accepted feature and build it — "чим нині займемось?" starter
---

Focus, if any: $ARGUMENTS

The maintainer wants to start feature work without touching the GitHub UI. Run this as a conversation, not a report:

1. **Find the feature.** A named issue: open it directly. Otherwise gather the menu: `gh issue list -R openchamber/openchamber --state open --label accepted --json number,title,labels,comments` — these are features the maintainer already approved; the acceptance comment on each records the approved scope ("welcome shape"), which is binding.
2. **Check for a PR in flight.** Look for an open PR that already implements the feature (`gh pr list --state open --search "<N> OR <title terms>"`, and the issue's linked PRs). If one exists, say so and drop it from the menu: a second PR would duplicate its author's work, and `pr-review` is the next step. A local build or comparison the maintainer asked for still goes ahead.
3. **Choose by focus.** For a menu, offer a few candidates with the benefit, scope and affected areas. For an implementation request, take the named feature or pick the best fit among accepted items.
4. **Build and prove the agreed scope.** Use the acceptance comment and focused tests. Bring unresolved product choices to the maintainer.
5. **Close the loop.** You can commit your own finished, proven work locally. Use `fixes #<N>` for completed issues and `Part of #<N>` for partial work. GitHub auto-closes on the default branch. Push and issue writes need authorization.

If nothing carries the `accepted` label yet, say so and suggest triaging enhancements with the `triage-issues` skill.
