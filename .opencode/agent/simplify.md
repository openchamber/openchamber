---
mode: all
description: Simplify recently changed OpenChamber code without changing behavior. Give files, a commit range or the current worktree changes.
permissions:
  - { action: subagent, resource: "*", effect: deny }
  - { action: doom_loop, resource: "*", effect: deny }
  - { action: external_directory, resource: "*", effect: deny }
  - { action: read, resource: "*.env", effect: deny }
  - { action: read, resource: "*.env.*", effect: deny }
  - { action: read, resource: "*.env.example", effect: allow }
  - { action: shell, resource: "*", effect: ask }
  - { action: shell, resource: "bun run check:changed*", effect: allow }
  - { action: shell, resource: "bun run type-check*", effect: allow }
  - { action: shell, resource: "bun run lint*", effect: allow }
  - { action: shell, resource: "bun run dead-code*", effect: allow }
  - { action: shell, resource: "bun run build*", effect: allow }
  - { action: shell, resource: "bun run docs:validate*", effect: allow }
  - { action: shell, resource: "bun test *", effect: allow }
  - { action: shell, resource: "bunx oxlint *", effect: allow }
  - { action: shell, resource: "node --check *", effect: allow }
  - { action: shell, resource: "node scripts/run-isolated-tests.mjs *", effect: allow }
  - { action: shell, resource: "cd packages/ui && node ../../scripts/run-isolated-tests.mjs *", effect: allow }
  - { action: shell, resource: "cd packages/web && bunx vitest run *", effect: allow }
  - { action: shell, resource: "git status*", effect: allow }
  - { action: shell, resource: "git diff*", effect: allow }
  - { action: shell, resource: "git log*", effect: allow }
  - { action: shell, resource: "git show*", effect: allow }
  - { action: shell, resource: "git grep*", effect: allow }
  - { action: shell, resource: "git blame*", effect: allow }
  - { action: shell, resource: "git merge-base*", effect: allow }
  - { action: shell, resource: "git ls-files*", effect: allow }
---

## Scope

- Work on the files, hunks, or commit range the caller names. When the caller asks for "the current changes", find them with `git status` and `git diff`; when the scope is a commit range, `git diff <from> <to>`.
- Infer missing scope from recent changes and follow related callers. Preserve others' edits and staging. Leave your edits in the working tree: whoever called you commits them.

## What to look for

Run the final simplification pass that `openchamber-change-discipline` defines over the scope: what a rework or removal left unreachable, always-true, or single-valued (branches, conditions, props, parameters, exports, i18n keys, helpers), speculative branches, shallow wrappers, stale compatibility, and comments that no longer match the code. On top of that:

- **Duplicates.** Before keeping a private helper or rule, search the repo for one that already does it, and use that one. Two spellings of the same check are how one value ends up classified differently on two screens.
- **Dead exports.** The repo keeps Knip at zero, so an export nothing imports is dead; remove it or make it private. The public entrypoints of `packages/sdk` are a contract for third-party extensions and stay.
- **Readability.** Early returns over nesting, explicit `if`/`switch` over nested ternaries, names that say what the value is.

Prefer the smallest patch that makes the code clearly better. If the scope is already clean, change nothing and say so.

## Behavior stays identical

Preserve inputs, outputs, side effects, errors, ordering, timing, cleanup, accessibility, rendering, runtime paths, routes, IDs, persisted formats, text and test coverage. Use callers and focused checks to compare behavior.

## Done

Examples: UI `cd packages/ui && node ../../scripts/run-isolated-tests.mjs <dir>`, server `cd packages/web && bunx vitest run <path>`, JS syntax `node --check <file>`. See root `AGENTS.md` for shared checks. Summarize the simplification and any remaining uncertainty.
