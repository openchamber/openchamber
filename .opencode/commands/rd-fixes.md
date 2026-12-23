---
description: Create a React Doctor diagnostics cleanup PR from the next generated batch
agent: build
---

Use a clean maintenance checkout based on current `origin/main`. `git status --porcelain` shows possible overlap. In a marked `.maintenance-clone`, recover known failed-run debris only when the clone is idle and exclusively disposable. Preserve other edits, staging and uncertain work, including in marked clones. A separate worktree keeps local experiments independent; keep batch claims visible to both pipelines.

`bun run doctor -- next-batch --min-issues 75 --max-issues 120`

`NO BATCH AVAILABLE` means there is no claim to work on. Otherwise use the printed Run ID, Batch name, Branch name and PR title. Branch from the selected base. The claim covers the selected files. Include supporting changes needed for correctness.

Aim to clear each selected file. `bun run doctor -- file <path>` shows what remains. Group skips by cause in `## What and why`, including architectural work or unresolved product choices. A smaller coherent change can stand on its own. A lower count from hiding diagnostics proves nothing.

Preserve behavior. Look for effect cleanup, mutable dependencies, semantics and accessibility, local rendering costs and redundant state. For component splits, keep state ownership, stable identity and explicit props. Check dynamic and external references before deleting exports. Keep release metadata out of maintenance.

## Aborting cleanly

On abandonment remove only your own abandoned edits and keep any useful work recoverable. Release an unused claim with `bun run doctor -- release --run <run-id>` once you know no PR or active work depends on it. A timeout creating a PR can mean it already exists.

## Validation and delivery

`bun run doctor -- check-batch --run <run-id>` compares the batch. Check the affected behavior and packages. Examples: `bun run --cwd packages/ui type-check`, `bun run --cwd packages/ui lint`, `bun run --cwd packages/ui test`. Focused runtime tests catch server and CLI failures TypeScript misses.

This command, scheduled runs included, is the request to publish the batch. Commit your proven changes, push the branch and create one PR with `gh pr create` using the printed title. Leave merging to the maintainer. Keep the run directory for follow-up until closure or merge; the claim prevents collisions with anti-slop. Return the dedicated clone to current main when free.

Use `CONTRIBUTING.md` and `.github/PULL_REQUEST_TEMPLATE.md` for the final HEAD. Include batch identifiers, files, fixed and remaining counts, behavior, exclusions and risks in `## What and why`. Cover runtime states and contracts in `## Affected surfaces`, actual checks and live evidence in `## Validation`, and before/after evidence or why rendering is unchanged in `## Visual evidence`. Resolve known problems before publishing.
