# npm package: behaviour against the old server

Old tree: `packages/web` at `ee5b826bb2`. Baseline tests: the 2.12.1 package at
`cc3aa12a9c3dffddcc1dc313845407c6b20800d9`. New tree: `packages/server-blood`
npm distribution, built as `@openchamber/web` from this branch.

The published npm package is assembled by `distribution/npm`; its contract is
checked against the 2.12.1 package by `lab/npm`. This report records what was
fixed for the 23 modules that previously differed and what happened when the
remaining paths were exercised against old and new packages.

## 23 modules that differed

Each row is one module from `lab/status/npm.md`. "Who was affected" names the
library caller or server path that saw the difference.

| Module | Difference in words | Who was affected | Fix |
|---|---|---|---|
| `git/service` | Worktree removal's `.git` claim/restore and concurrent-entry protection had been simplified: concurrent `.git` files/symlinks/directories could be overwritten or left behind, failed removal did not restore the exact symlink target, stale `index.lock` retries missed the second 750 ms wait, and range files missed untracked files deleted during the copy. | Embedding programs and scripts that remove worktrees while another process changes `.git`, or recover from a stale index lock; Windows/Linux worktree cleanup tests. | Ported the old claim/restore logic, restored global-timer waits and default `fs` object use, and made range diff use the old fs object for its temporary index copy. |
| `guests/updates` | Checkout/install code imported named `fs` exports, so Node `fs.rename`/`fs.rm` replacements used by tests and callers did not intercept the swap/cleanup; refused publication rollback and backup cleanup behaved differently. | Extension updater callers/tests that wrap `fs`, and users updating or removing a guest while another host reads the catalog. | Switched guest persist, checkout-swap and install to the default `fs.promises` object used by the old package. |
| `package-manager` | The port cached the package root at import time, so mocked package paths and custom npm prefixes/global-bin ownership produced wrong `reason`, `packagePath` and update command (`--prefix` was missing). | CLI `openchamber update`, self-update, and embedders detecting package-manager ownership/install prefix. | Restored the pure JS `package-manager` module from ee5 (also matching the old update-check plan/answer behaviour instead of native bindings). |
| `dictation/local/model-downloader` | Windows extraction resolved `7zip-bin` only through the platform component, so a Windows platform with a system/test decoder could not find it. | Windows dictation model installation and tests faking Windows on Linux. | Try normal `7zip-bin` resolution first, then the platform component fallback, only when 7-Zip is actually needed; plain `tar` extraction uses `tar` directly. |
| `quota/providers/copilot` | Native parser rejected unchecked payloads instead of returning empty windows, and dropped inherited fields/array containers that the old JS parser accepted. | Copilot and Copilot Add-on quota consumers receiving malformed or prototype-based responses. | Restored the old JS Copilot quota parser. |
| `quota/providers/cursor` | JWT/usage parsing rejected non-finite JSON number overflow values (e.g. `1e999`), turning a usable quota response into an error. | Cursor quota consumers with overflowing exported numbers. | Accepted any JS number in JWT `exp` and stopped re-validating parsed JSON with strict `z.json()`. |
| `quota/providers/minimax-coding-plan` | Non-text `model_name` was coerced to empty by the native parser instead of reproducing the old method-call failure message. | MiniMax quota consumers showing provider error text. | Replicated the old selection order in the wrapper: scan for an M3 candidate with safe `String` conversion first, then scan text models in order, and report `m.model_name.toLowerCase is not a function` through `buildResult` only when the old selection would throw on the selected endpoint's model. |
| `git/routes` | The new router did not write the old `console.error` lines for unexpected errors, and identity routes called mocked `index.js` helpers instead of importing the old identity helpers. | Logs of unexpected Git failures across check, status, identity, diff, stash, change-id, worktree and archive routes; tests/embedders replacing `git/index.js` mocks for identity DTOs. | Restored route error logging at the shared failure boundary (skipping expected `revision_not_found` and 400 delete-branch cases, and using the old `Failed to get log:` label) and old identity-profile log lines; imported identity profile helpers directly from `identity-storage`. |
| `opencode/proxy` | The npm build bundled `http-proxy-middleware` into the server chunk, so old callers/tests replacing that module saw the real proxy package instead of their mock and no proxy agent was wired through their replacement. | Embedders and old tests that mock or replace `http-proxy-middleware` when registering the OpenCode API proxy. | Added `http-proxy-middleware` to the runtime dependencies copied beside `build/server` and externalized from the bundle, so module replacement works as in the old package. |
| `node-self/project-files` | Disk helpers imported named `fs/promises` functions, so callers/tests replacing `fs.promises` did not see open/rename/statfs and could not verify parent-swap rollback. | Project-file copy callers and security tests exercising parent replacement during publication. | Switched project-files disk helpers and project-files module to the default `fs/promises` object. |
| `session-todos/routes` | For a non-Error thrown value that has a `message` property, the new route logged `[session-todos] failed to read:` with the thrown value itself, while the old route logged its `message` (or fell back to the value when it had none). | Callers/tests inspecting `console.warn` output for failed session-todo reads. | Restored the old `hasErrorMessage` check and log expression, and the old `safeParse` success checks. |
| `git/network-operations` | Managed transport rejected a credential without an explicit `mode` field; old callers (including tests) supply `{ transport, username, password }` and were refused as unavailable. | Embedders using an older/custom credential resolver for managed Git sync/fetch/push. | Removed the strict `mode !== 'managed'` rejection; missing mode is accepted as old. |
| `guests/service` | Service/persist/registry used named fs imports, bypassing `fs` monkeypatches for replacement/shutdown and crash-recovery tests. | Extension service host lifecycle callers/tests that patch `fs`. | Converted guest service, persist and registry to default `fs.promises` use. |
| `network-defaults` | Importing the server entrypoint did not call `applyConnectAttemptTimeout`, so Node's default family connection attempt timeout stayed at runtime default (250 ms) instead of 5 s. | Programs importing `@openchamber/web` and opening IPv6-family connections. | Call `applyConnectAttemptTimeout()` when the package entrypoint loads. |
| `package-manager-worker` | The main-thread detection path loaded the native addon at module import, which fails under Node's `--permission` model (addons disabled); old pure-JS path still detects synchronously. | CLI/update callers running Node with permission restrictions, and the worker-fallback path. | Restored pure JS `package-manager` and made `nonNpmInstall` binding lazy with a JS path-marker fallback. |
| `github/gh-cli-credential` | `execFile` options omitted `stdio: ['pipe','pipe','pipe']`, so callers/mocks expecting the old options object saw a different invocation. | Tests and callers intercepting `gh auth token` process options. | Restored the explicit `pipe` stdio options. |
| `guests/storage` | Named `fs/promises` imports bypassed the `fs.rename` replacement used to test atomic write failure/rollback. | Extension storage tests/wrappers that patch `fs`. | Use default `fs/promises` object; temporary write/rename/remove now interceptable and rollback preserved. |
| `git/blame` | Named `fs/promises` imports bypassed the `fs.open` swap test that checks for a folder replaced by an outside link after the check. | Blame callers relying on the race-safe outside-link refusal. | Use default `fs/promises` object for open/lstat/realpath calls. |
| `settings/settings-helpers` | The base 2.12.1 test expected the retired `nodeAgentSlots` limit to be accepted; newer main (ee5) intentionally ignores it. Current tree now matches ee5/main; this is a main-generation difference, not a defect in the new port. | Callers reading/writing old profiles with `nodeAgentSlots`; the value stays on disk but is not accepted as an update in the new generation. | Kept ee5 behaviour (ignore retired slot limit; preserve stored value on read). |
| `spaces/labels` | The shared Blood tools-source binding distinguished packed archives from registry versions by testing whether the first argument was an array. A registry caller passing an array version (`['1.2.3']`, accepted by the old coercing version pattern) was treated as a packed source, and `canonical.packages['@openchamber/web']` disappeared. | Docker space tools-source callers using non-string/array version values that the old coercing validator accepted. | The native binding now recognizes packed archives by their two `{name, sha256}` entries instead of any array, restoring the old return value. |
| `source-control/file-lock` | A stale reclaim guard that was a directory could not be unlinked; the loop swallowed the failure and retried forever instead of returning busy at the deadline (sync loop had the same pattern). | Any lock user when a stale `.guard` directory exists (e.g. crash/leftover), causing a hung save. | Restored old guard-clear logic: only continue when unlink succeeded, otherwise fall through to deadline busy. |
| `source-control/pat-account-auth` | Invalid SSH URL handling built a string error and replaced the thrown message object; old response kept the original `body.error` value and its `toString()` text, and `message` remained that value. | Forge PAT/SSH callers reading `sourceControlResponse.body.error` and its message. | Reconstruct the old response error in `setSshUrl` catch, preserving the original message object/value. |
| `account-sync/adapters/extensions` | Extension sync/update rollback tests replaced `fs.rename` to simulate failed publication; guest update/install used named fs imports so the replacement did not fire. | Extension sync adapter tests/callers patching fs during update/install rollback. | Fixed by the guest install/checkout/persist default `fs.promises` changes; extension sync test now passes. |

### Left for the lead (old behaviour looks wrong or unsafe)

None of the fixed 23 modules required keeping an old bug/unsafe path: where old
code depended on Node's monkeypatchable `fs` object or old parsers, the old
behaviour was restored because it is part of the package contract. One
intentional generation difference is recorded above (`settings/settings-helpers`
retired `nodeAgentSlots` limit matches ee5/main, not 2.12.1 base). The package
keeps the documented two-generation caller support (see
`distribution/npm/DOCUMENTATION.md`), so a caller passing 2.12.1-only options
gets 2.12.1 behaviour while an ee5 caller gets ee5 behaviour; no old buggy or
unsafe behaviour was kept.

## Two more differences found by the full comparison

The earlier status list had 23 modules. Running the complete 935-file baseline
suite against the rebuilt package found two additional differences, both fixed:

| Module | Difference in words | Who was affected | Fix |
|---|---|---|---|
| `client-auth/redeem-rate-limit` | The rate limiter was bound to a native NAPI Map loop and timed out on the baseline's 4,096-key eviction tests (two 30 s timeouts) while the old JavaScript implementation finished quickly. | Pairing/redeem callers flooding distinct keys; old behaviour also counted windows from the first attempt and evicted insertion-oldest live keys. | Restored the old pure-JS limiter implementation from 2.12.1. |
| `openchamber-sessions/routes` | The npm build bundled `@opencode/client` into the server chunk, so old tests and callers replacing/mocking the client package saw a private copy and real fetch failures (127 baseline tests failed). | Session route callers/tests replacing `@opencode/client`, plus any embedder expecting the documented module resolution. | Added `@opencode/client` to the runtime dependencies copied into `build/node_modules` and externalized from the bundle; the session routes then use the same client package as old. The one remaining base test difference (returnResult: false on an owned child reports back) is newer ee5/main behaviour, and main's own version of that test expects it. |

After the full comparison, an independent review found three narrower parity
gaps in the changed code. All three were fixed and checked against the old
build before pushing: MiniMax's non-string model-name handling now follows the
old endpoint and model selection order (four payload scenarios gave identical
results on old and new), `model-downloader` resolves `7zip-bin` only when
extraction actually uses 7-Zip, and Git routes log unexpected failures on the
silent routes as well (the combined Git-routes and MiniMax baseline test run
passed 118/118, and `model-downloader.test.js` passed 16/16).

One intentional generation difference remains: `settings/settings-helpers`
ignores the retired `nodeAgentSlots` update (matching ee5/main), while the
package deliberately ships the 2.12.1 registry resource unchanged so a
downgrade keeps its value on disk. That base test therefore remains red on
purpose.

## Remaining 618 import-only paths

The 618 JS paths below had no reference test importing them; only import, export names and types were previously checked. The check scripts in
`distribution/npm/check-*.mjs` are the behavioural checks used for them. Each
script was run against the new package and the old package it targets:
scripts that compare two callers use the old `packages/web/build/server`
reference (`cc3aa12a9` baseline and `ee5b826bb2` main where the script uses
the newer generation); single-package scripts were run on both old and new
builds and their outputs/exit codes compared. Three scripts were skipped
because they need Docker or a full packaged platform component:
`check-isolated-engine.mjs`, `check-isolated-place.mjs`,
`check-frame-routes.mjs`.

| Group | Paths | How proved |
|---|---:|---|
| Same | 1558 | 1017 paths pass the 2.12.1 baseline tests (all reference test modules), 23 paths match newer ee5/main tests, and 518 of the 618 previously untested paths were exercised by a passing check script that compared old and new. |
| Difference | 1 | 0 paths differed in a check script; 1 module remains an intentional ee5/main generation difference (retired `nodeAgentSlots` update). |
| Not checked | 100 | No passing check script loaded these paths; full list below. |
| **Total JS paths** | **1659** | 1017 baseline same + 23 as main + 1 intentional generation difference + 618 untested = 1659. |

The raw full run recorded 1016 baseline-same paths and 2 own differences (including the intentional one below): the extra one was `lib/guests/package-watch.js`, whose watch-failure test hit Vite's 30 s timeout while the machine was heavily loaded. Rerunning `package-watch.test.js` alone passed all 11 tests in 15.6 s, so the table counts that path as same and reports the raw number here.

For the 618 untested paths specifically:

| Result | Paths |
|---|---:|
| Same by old/new check script | 518 |
| Difference | 0 |
| Not checked | 100 |

### Not-checked paths (100)

Of these, 66 contain function/class code and 34 look like constants/data by a simple source scan. They were not exercised by any passing check script; they remain the gap in this report.

```
bundle.js
index.js
lib/account-sync/adapters/services.js
lib/browser-control/http-contracts.js
lib/client-auth/contracts.js
lib/desktop-host/options.js
lib/desktop-update-idle.js
lib/dev-tunnel/contracts.js
lib/diagnostics/contracts.js
lib/dictation/local/espeak-phonemizer.js
lib/dictation/local/holos.js
lib/dictation/local/japanese-readings.js
lib/dictation/local/multilingual-tts.js
lib/dictation/local/sherpa-tts.js
lib/dictation/local/worker-process.js
lib/dictation/local/worker-runtime.js
lib/directory-reachability/thread-pool.js
lib/environment/composition.js
lib/event-stream/contracts.js
lib/git/credential-helper-runtime.js
lib/git/credential-helper.js
lib/git/network-storage-contracts.js
lib/git/ssh-wrapper-runtime.js
lib/git/ssh-wrapper.js
lib/guests/contracts.js
lib/guests/session-events-contracts.js
lib/guests/surface-contracts.js
lib/machine-work/provision-jobs.js
lib/magic-prompts/service.js
lib/message-search/contracts.js
lib/notifications/contracts.js
lib/openchamber-control/contracts.js
lib/opencode-trust/contracts.js
lib/opencode-trust/mcp-writes.js
lib/opencode/config-v2-contracts.js
lib/opencode/darwin-managed-process.js
lib/opencode/health-contract.js
lib/opencode/inherited-canonical.js
lib/opencode/launch-contract.js
lib/opencode/login-shell-env.js
lib/opencode/provider-unprojected-fields.js
lib/opencode/skill-paths.js
lib/opencode/windows-registry-path.js
lib/outbound-proxy-runtime.js
lib/permission-auto-accept/contracts.js
lib/project-identity/routes.js
lib/quota/credentials/contracts.js
lib/quota/utils/contracts.js
lib/routing/contracts.js
lib/server-frame/bootstrap-runtime.js
lib/server-frame/cli-options.js
lib/server-frame/feature-routes-runtime.js
lib/session-folders/contracts.js
lib/session-knowledge/contracts.js
lib/session-knowledge/guards.js
lib/session-warming/contracts.js
lib/share-pages/contracts.js
lib/source-control/binding-types.js
lib/spaces/code-out-contracts.js
lib/spaces/command-contracts.js
lib/spaces/gatekeeper-program.cjs
lib/terminal/conpty/loader.cjs
lib/tracked-items/contracts.js
lib/trackers/extension-sites.js
lib/tunnels/contracts.js
lib/upstreams/contracts.js
lib/workflows/engine/agent-runner.js
lib/workflows/engine/execution.js
lib/workflows/engine/questions.js
runtime.js
vendor/account-core/bytes.js
vendor/account-core/connect.js
vendor/account-core/cutover.js
vendor/account-core/device-keys.js
vendor/account-core/enrolment.js
vendor/account-core/envelope.js
vendor/account-core/errors.js
vendor/account-core/fetch-timeout.js
vendor/account-core/head.js
vendor/account-core/ids.js
vendor/account-core/json.js
vendor/account-core/kdf.js
vendor/account-core/keyring.js
vendor/account-core/keys/action-error.js
vendor/account-core/keys/admit.js
vendor/account-core/keys/ceremonies.js
vendor/account-core/keys/contracts.js
vendor/account-core/keys/keys-api.js
vendor/account-core/keys/links.js
vendor/account-core/keys/runtime.js
vendor/account-core/merge/diff3.js
vendor/account-core/merge/fields.js
vendor/account-core/object-id.js
vendor/account-core/page.js
vendor/account-core/pages/inbox.js
vendor/account-core/pages/relay.js
vendor/account-core/people.js
vendor/account-core/protocol.js
vendor/account-core/recovery.js
vendor/account-core/wrap.js
```

### Check scripts run

535 check scripts passed on the new package compared with an old build; 3 were skipped because they need Docker or a complete packaged platform component:
`check-isolated-engine.mjs`, `check-isolated-place.mjs`, `check-frame-routes.mjs`.
