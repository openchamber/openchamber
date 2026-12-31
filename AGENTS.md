# OpenChamber agent guide

Use `communication-style` for human-facing text. Use the reader's preferred language, defaulting to the language of the request. Write repository instructions, code, comments and docs in English. Localized strings use their target language.

A short question, a status check or a routine handoff gets at most 3 sentences, counting anything extra you noticed. Answer first. Explain related fixes together in terms of what the reader sees in the app. Skip slogans and repeated headings. To fit the limit, drop side topics and preserve the connection between what happened and why it matters. Leave out file names, identifiers and commands the reader did not use themselves.

Never leave out a problem the reader will run into, something you could not verify or a behavior change they did not ask for. If one of these does not fit in the 3 sentences, add one short sentence for it. Other details and offers never extend the limit.

## Working a Change

`openchamber-change-discipline` covers proof and isolation. Skill descriptions in `.agents/skills/*/SKILL.md` point to guidance for specific changes. The nearest `DOCUMENTATION.md` under `packages/` and package `README.md` explain contracts the code leaves implicit. Match advice to the runtime, branch and operation.

For wording alone, inspect the text in context before and after, including placeholders and escaping. A string used as a key, path or protocol value affects behavior even if it looks like a label.

Check the affected runtime. A shared component can work in the browser while its desktop bridge fails. For a refactor, an existing test covering the full contract suffices on the edited code. Compare both versions for gaps in coverage or when the task calls for a direct comparison. Reuse matching evidence. If reproduction fails, use available evidence to isolate the cause, try a fix and check it against the reported symptoms.

Fix the cause with the smallest sufficient change. Fix small correctness problems you encounter along the way. Report larger incidental problems or address them in a separate authorized PR.

Run concrete cases that could still break the fix. Say what remains unverified and why.

Local work and commits need no second agent. Before publishing nontrivial code, the coordinator or solo author arranges one independent `review-changes` review of the finished diff to catch missed callers and edge cases. Count a qualifying review already done.

## Correctness Invariants

- Enforce security and correctness in the runtime even when the UI hides an action or a prompt forbids it. Never add or log secrets, bearer tokens, pairing credentials or sensitive user data.
- Shared contracts need explicit behavior across applicable runtimes: web, desktop, VS Code, hosted mobile and Capacitor. Use `ui-api-decoupling` for shared UI data access and OpenCode calls.
- Host and guest import panel contracts from `packages/sdk`. Keep copies out of `packages/ui`. For built-in extensions see `packages/extensions/DOCUMENTATION.md` for trust, packaging and migration.
- Use authoritative state. Persisted history can show a session running long after it stopped, so only live channels establish current activity. For session reconciliation follow `sync-state-invariants`.
- Scope every temporary fallback narrowly and clear it when authoritative state arrives.
- Distinguish fetch failure from empty success. Preserve independent results when one entity fails. Define partial results, rollback, cleanup and stale data handling.

## Shared checkout

- Prefer existing dependencies. `update-changelog` covers requested release notes. Routine changes ship without a changelog entry.
- Commit finished, proven changes locally on a development branch as needed. Include only your own edits. Publishing, merging, changing `main` and releasing need an explicit request.
- Preserve concurrent edits and staging. Never `git stash` in a shared checkout. It takes other sessions' edits and concurrent writes can break restoration. For isolation run `git worktree add --detach /tmp/<name> HEAD`, then `bun install --frozen-lockfile` there. Symlinking `node_modules` mixes both trees through workspace links and can fail source resolution.
- Automate Chrome on macOS with `--disable-features=MacAppCodeSignClone` to avoid leaving large app copies in `$TMPDIR` after forced stops.

## Validation

Use `package.json` scripts and `openchamber-change-discipline` to select checks. `bun run check:changed` is the default code quality check. Local branch and operation guidance determines its scope. Fix new findings without suppressing rules, lowering severity or disguising types.

For recurring code patterns a linter can detect, put the rule in `tools/oxlint/openchamber` with the reason in the diagnostic. For a behavior correction, test the behavior directly. Matching source text can pass while the feature is broken.

## Pull Request Handoff

`.agents/skills/triage-issues/references/product-stances.md` holds reusable maintainer decisions.

The maintainer decides whether a feature exists and how it behaves. A maintainer request or recorded decision settles the behavior it specifies, including a deliberate change to existing behavior. Build and compare isolated local prototypes while choices are open. Resolve choices about defaults, shortcuts, gestures, controls, commands, wording, ordering or grouping before adopting them in the product. This includes turning behavior on or off for everyone. If a bug report appears to describe an intentional safeguard, check its purpose and resolve any open choice before removing it from the product.

Fix crashes, wrong data, incorrect text or terminology and behavior that contradicts what the app promises. For example, a button that does nothing when clicked needs a fix. Giving the same button a second action on long press needs a decision. Performance fixes that preserve behavior need no product decision.

- With the maintainer or anyone with repository access, settle open product questions in the session. No GitHub discussion or link is required.
- Outside contributors should preferably wait for an `accepted` feature request and link it with `Fixes #N` or `Part of #N`. Without one, name the product decision in the PR. It stays open for the maintainer to decide in review.

Before creating or updating a PR, read *Pull Requests* in `CONTRIBUTING.md`. Fill `.github/PULL_REQUEST_TEMPLATE.md` with evidence for the final HEAD.
