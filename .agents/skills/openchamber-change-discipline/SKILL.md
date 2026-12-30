---
name: openchamber-change-discipline
description: Use for all OpenChamber code, dependency, build, asset and package changes. Also for investigating CLI, sync, runtime APIs, relay, OpenCode integration and upstream version differences.
---

# OpenChamber Change Discipline

Read the references that match the change or investigation:

- [CLI](references/clack-cli-patterns.md): commands, prompts, terminal output, non-TTY, `--quiet` and `--json`.
- [Sync](references/sync-state-invariants.md): bootstrap, reconnect, reducers, polling, optimistic updates, queues, live activity, ordering, persistence and runtime or directory scope.
- [Runtime APIs](references/ui-api-decoupling.md): shared UI data, SDK calls, server routes, fetch, URLs, auth, browser assets, bridges, proxies, runtime switching and platform differences.
- [Transport](references/relay-transport.md): WebSocket, SSE, streaming, shared sockets and private relay.
- [OpenCode 2.x](references/opencode-v2.md): routes, events, messages, sessions, plugins, providers, managed server behavior, upstream comparisons and version pins.

## Choosing a check

For wording alone use the context check in root `AGENTS.md`. Trace affected callers and contracts far enough to choose a check that would catch a break.

## Structural Discipline

- Preserve behavior established by callers and tests unless the request replaces it. Keep the diff scoped to the complete requested behavior.
- A port preserves behavior unless a change was agreed. Compare fallback chains, heuristics, cost rules and refusals wherever the implementation changes, including paths delegated upstream. If parity is impossible, bring the specific difference and options to the maintainer before adopting different behavior. Continue the independent parts of the port.
- A new external runtime import is listed in the importing workspace's `package.json` `dependencies`. A stale link in `node_modules` lets tests pass without it, while the packaged desktop app fails at start with `ERR_MODULE_NOT_FOUND` (in `~/Library/Logs/OpenChamber/main.log`); the dead-code check does not report unlisted dependencies.
- Keep orchestration readable in domain terms and dependencies explicit. Useful boundaries own an invariant, hide mechanics, isolate an integration or remove stable repetition. Reject invalid input early; failure handling takes the space it needs.
- For recurring code patterns a linter can detect, put the rule in `tools/oxlint/openchamber` with the reason in the diagnostic.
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
| Persisted or external contract | Check compatibility and round trips. For writes cover rollback and [snapshot ordering](references/sync-state-invariants.md#persisted-snapshot-ordering) where applicable. |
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

Choose the smallest runtime that reproduces the behavior. For pure logic that is a deterministic test. For a refactor, an existing test that covers the full contract is enough on the edited code; compare both versions where coverage has gaps or the task asks for it. Before starting the app, a dev server, React Lab, a verify scenario, the simulator or Electron, and before a refactor that needs the same scenario on both versions, read [Running the app](references/running-the-app.md). It names the tool per kind of change, the shared stand slots and the cleanup. A plain `bun run dev` writes the user's own settings and sessions.

## Test Design

Name the failure a caller would see that existing coverage misses. Extend the owning case when possible. Include credible risks even if they need controlled timing to reproduce.

Test observable results, transitions, rollback and operation counts through real project modules. Substitute dependencies such as a provider, network, clock or child process outside the behavior under test. Check helper calls, order or internal shape only when contractual. Never read source as a behavioral test: use lint for construction rules and types for data shapes.

A failing assertion can expose a regression or an outdated expectation. Compare the result to the intended behavior. If an equivalent refactor breaks a structure-dependent test, rewrite the assertion around its result in the same change when small.

## Completion Standard

Keep the owning documentation current. [Module documentation](references/module-documentation.md) says when a folder gets its own `DOCUMENTATION.md` and what belongs in it. Remove obsolete branches, parameters, wrappers, keys and exports left by the change, especially after rework. Check external consumers before removing a public entry point.
