---
name: openchamber-change-discipline
description: Use when implementing, fixing, refactoring, or otherwise modifying OpenChamber source code, dependencies, exports, build configuration, generated assets, package contracts, or module ownership.
---

# OpenChamber Change Discipline

## Choosing a check

For wording alone use the context check in root `AGENTS.md`. Trace affected callers and contracts far enough to choose a check that would catch a break. For differences between runtimes see [Name The Surfaces Before Editing](../ui-api-decoupling/SKILL.md#name-the-surfaces-before-editing).

## Structural Discipline

- Preserve behavior established by callers and tests unless the request replaces it. Keep the diff scoped to the complete requested behavior.
- A port preserves behavior unless a change was agreed. Compare fallback chains, heuristics, cost rules and refusals wherever the implementation changes, including paths delegated upstream. If parity is impossible, bring the specific difference and options to the maintainer before adopting different behavior. Continue the independent parts of the port.
- A new external runtime import is listed in the importing workspace's `package.json` `dependencies`. A stale link in `node_modules` lets tests pass without it, while the packaged desktop app fails at start with `ERR_MODULE_NOT_FOUND` (in `~/Library/Logs/OpenChamber/main.log`); the dead-code check does not report unlisted dependencies.
- Keep orchestration readable in domain terms and dependencies explicit. Useful boundaries own an invariant, hide mechanics, isolate an integration or remove stable repetition. Reject invalid input early; failure handling takes the space it needs.
- Use local types. Never hide an unknown payload behind `any`, a blind cast or a guessed shape.
- Tie retries, caches, compatibility paths and lifecycle handling to a failure mode or measured cost. Security, data-loss, destructive-operation, and concurrency invariants still require proactive design when the risk is inherent to the operation.

For partial or destructive operations, identify what stays valid after failure, what the user sees, what needs rollback or cleanup (including optimistic, cached and remote state), and what can safely resume.

For persisted data, require a migration only when existing stored data needs conversion. Include downgrade compatibility where older versions still consume the data. "Rollback" means preserving/restoring valid state after a failed write or migration unless a broader contract explicitly says otherwise.

Match the scope to the cause. A local heuristic can hide a broken architectural contract.

## Answering Review Findings

An independent review of the finished diff can catch a missed caller. Recheck fixes against the specific findings.

Trace or reproduce the reported path. Fix confirmed regressions and missed requirements, including broken interactions, with regression coverage. Prioritize wrong data or targets, leaks, permission or policy bypasses, crashes and hangs. Distinguish unverified concerns from findings you can rule out with evidence.

## Validation Matrix

Use the checks that exercise the changed contract. In root `AGENTS.md`, *Validation* lists default checks and *Shared checkout* covers local commits and publication.

| Change | What would catch a break |
|---|---|
| Executable source | Exercise the behavior. For uncovered JS syntax use `node --check`. For native compilation use the affected build. |
| Shared contracts, imports, exports or dependencies | Check consumers, including affected builds for packaging or resolution changes. Use workspace type-check and lint when effects cross packages. |
| Persisted or external contract | Check compatibility and round trips. For writes cover rollback and applicable `sync-state-invariants`, *Persisted Snapshot Ordering*, cases. |
| Added, renamed, or removed `packages/*` workspace | Mirror it in the Dockerfile `deps` stage, which copies those manifests by name, then run `docker build .`: a `COPY` of a missing workspace fails the build, and a workspace another one depends on fails the frozen install when absent. Pull request CI does not build the image; `release.yml` does, so a broken Dockerfile first fails at release time. |
| Generated asset | Check regeneration and the affected consumer. |
| Docs or isolated config | Check the affected links, syntax or schema. |
| Installer, feed or quit/install behavior | Exercise a real update using [updater testing](references/updater-testing.md). An update can finish without exercising the changed path. |

Focused checks work throughout development. A finished, proven change can be committed locally with just your own edits. Pushing, merging and releasing need the maintainer’s direction.

Run one file with `bun test <file>`, or `bunx vitest run <file>` from `packages/web` when the file imports `vitest`. `bun run --cwd packages/<package> test <file or folder> ...` runs those alone with the right runner and fails when a name matches nothing. The root `bun run test` runs the whole suite even with a file name after it.

Each agent can run isolated checks and submit `bun run check:changed -- --fast` directly to its queue. Share results for identical inputs. A combined check can catch interactions between concurrent edits.

For type-only shared contracts, validate compile-time consumers. Add runtime serialization tests when the contract crosses a process, persistence, network, or untyped JavaScript boundary.

## Proof

For a logic bug, a deterministic test can distinguish the fix from the failure. A runtime scenario proves behavior only in the implementation it exercises. A web check can settle a web prototype. For a claim across implementations, check each affected one and identify any gaps. Mocked internals and timer races cannot prove that path.

An end-to-end app check covers interactions between components, including failures such as expired credentials, an offline server, cancelled sign-in or slow and empty answers. A clean isolated run can narrow the cause while the reported path still fails.

## Where to run it

Choose the smallest runtime that reproduces the behavior. Reuse a compatible isolated instance you control or start one on free ports.

Dev, verify, React Lab app, web builds and Electron can rewrite the same built-in extensions or staged OpenCode server. Use a separate worktree with its own dependencies and outputs for concurrent preparation, or reuse matching artifacts. Give each run its own ports, profile and data.

Verify and React Lab app share two stand slots by default across worktrees using the same user's temporary directory. `--keep` holds a slot until shutdown. `--attach` reuses a stand and the component lab runs outside the queue. Both still consume resources.

Run automated React Lab checks headless, the default in both modes. Use `--headed` for visible interaction or checks that need a real compositor. App `--keep` alone stays headless. Follow [React Lab cleanup](../../../tools/react-lab/README.md#cleanup) even after errors or a forced stop.

| Change lives in | Run it with |
|---|---|
| Component layout or interaction reproducible with synthetic props and providers | [React Lab component scene](../../../tools/react-lab/README.md): Inspect the requested state and interaction. For a visual comparison `start` captures the baseline and `after` the change; look at both frames. A pixel diff alone proves only that pixels changed. Use `replay` for a fresh mount. Finish with `close` even if `after` fails. |
| Chat, composer or Git diff that needs the surrounding web app | [React Lab app](../../../tools/react-lab/app/README.md) opens a fixture session in `chat`, `diff` or `split`. Inspect the result yourself. It runs no verify assertions. For interaction, run `--keep` in a background shell job and send SIGTERM to its printed `pid` when done. |
| User flow a verify scenario already exercises and checks | Run [the matching scenario](../../../scripts/verify/DOCUMENTATION.md) with `bun run verify -- <id>`. |
| Shared UI or server behavior the scene, fixture or scenario cannot reproduce | `OPENCHAMBER_HMR_UI_PORT=<port> OPENCHAMBER_HMR_API_PORT=<port> bun run dev`, then the browser panel at `http://localhost:<ui-port>`. For real sessions, turns or extensions, use the isolated setup below. |
| Mobile web | The same server at `/mobile.html`, the panel at the mobile viewport |
| Electron main, preload, native windows | `electron:dev` with a debugging port, driven over CDP (`desktop-shell`, *Validation*) |
| The in-app browser panel and its agent actions | `electron:dev`, then the actions through that instance's control route (`packages/web/server/lib/browser-control/DOCUMENTATION.md`) |
| VS Code extension host or webview | `vscode:dev` with a debugging port, driven over CDP (`packages/vscode/README.md`) |
| Behavior only the packaged app has: client auth headers, the updater | The installed app over CDP (`desktop-shell`, *Validation*) |
| Capacitor shell | The iOS Simulator (`serve-sim`); timing, motion and keyboard latency on a device (`performance-engineering`, `references/ios-webkit.md`) |
| Pure logic | A deterministic test that fails without the change |

A scenario with real sessions, OpenCode turns or extensions runs in an isolated dev instance, set up and driven as `references/live-dev-instance.md` describes: a plain `bun run dev` writes the user's own settings and sessions.

Open Vite through `localhost` in the desktop browser panel: the desktop app lifts Chromium's connection cap for `127.0.0.1`, and the panel then overruns Vite and resets connections. Reuse a matching desktop build where packaging is unchanged. Stop each instance by its own process id or process group, never by a name pattern that would stop someone else's.

The panel's browser actions run in the app the agent itself works from, so they cannot reach a change to the panel's own code until that app is rebuilt; the `electron:dev` route above covers it before.

## Refactoring under the behavior net

For a split, move or rewrite, an existing test that covers the full contract is enough on the edited code. For gaps in coverage or a direct comparison of user flows, run the same scenario on both versions, e.g. `bun run verify -- composer.send chat.footer`. Reuse matching evidence. A detached worktree can supply a missing baseline after editing. Isolate any baseline failure that could hide a regression.

Use `bun run verify -- --list composer` to find a zone and `bun run verify -- --changed --list` to see what the diff selects. A green run with zero scenarios proves nothing. For new app scenarios see `scripts/verify/DOCUMENTATION.md`. Keep `sources` current through renames and splits. When markup moves, adjust selectors in `vocabulary.json` without weakening what the scenario checks.

`bun run verify -- --changed` runs scenarios mapped to the diff in an isolated instance. Resolve new failures and flag affected behavior left unverified. For a large merge or release with push and CI authorization, `gh workflow run "pr checks" --ref <branch>` can run it on the pushed branch. Confirm a positive scenario count in the log.

For long runs use a background command and continue independent work. `--attach <run>/stand.json` reuses a kept stand. Account for shared artifacts and stand slots under *Where to run it* and wait for required results before claiming success.

## Test Design

Name the failure a caller would see that existing coverage misses. Extend the owning case when possible. Include credible risks even if they need controlled timing to reproduce.

Test observable results, transitions, rollback and operation counts through real project modules. Substitute dependencies such as a provider, network, clock or child process outside the behavior under test. Check helper calls, order or internal shape only when contractual. Never read source as a behavioral test: use lint for construction rules and types for data shapes.

A failing assertion can expose a regression or an outdated expectation. Compare the result to the intended behavior. If an equivalent refactor breaks a structure-dependent test, rewrite the assertion around its result in the same change when small.

## Module Documentation

A module's `DOCUMENTATION.md` lives in its folder and holds what the code cannot show the next agent: what the module owns, what must stay true, and why it is built this way. A module gets its own document when it owns a contract other code relies on, an invariant, or a non-obvious design choice; a folder without any of these is covered by its parent's document.

Cover the parts that apply:

- **Ownership.** What the module owns and where its boundary is: what belongs here and which neighbouring module owns the rest.
- **Invariants.** What must stay true, each stated so a change can be checked against it.
- **Decisions.** For each non-obvious choice explain the chosen approach, the alternative it was weighed against or replaced, and the reason briefly. A choice is non-obvious when a later reader could reasonably "fix" it back: a simpler design that was rejected, a deliberate workaround, a measured trade-off.

The document describes the module as it is now. When a decision changes, rewrite its entry around the new choice and keep the old approach as the rejected alternative, so the file stays current and carries no history to unwind. Spend its lines on reasons and contracts; file listings and function-by-function walkthroughs restate the code and go stale first.

## Completion Standard

Keep the owning documentation current. Remove obsolete branches, parameters, wrappers, keys and exports left by the change, especially after rework. Check external consumers before removing a public entry point.
