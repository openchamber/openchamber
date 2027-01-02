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

The 618 JS paths below had no reference test importing them; only import,
export names and types were checked before. The check scripts in
`distribution/npm/check-*.mjs` are the behavioural checks for them. Each
script was run against the new package and the old package it targets:
scripts that compare two callers use the old `packages/web/build/server`
reference (`cc3aa12a9` baseline and `ee5b826bb2` main where the script uses
the newer generation); single-package scripts were run on both old and new
builds and their outputs/exit codes compared. The three scripts that needed
Docker or a full platform component were later run on the installed package:
`check-isolated-engine.mjs` and `check-isolated-place.mjs` passed (container
cleaned up), and `check-frame-routes.mjs` now verifies the served page instead
of the Express route count: it passes on the old package (1202/1199 routes) and
on the new package (0 routes, since Blood routes requests), while their JSON
answers stay available for comparison.

| Group | Paths | How proved |
|---|---:|---|
| Same | 1654 | 1017 paths pass the 2.12.1 baseline tests, 23 match newer ee5/main tests, and 614 of the 618 previously untested paths were proved same by exact source/byte/runtime-export identity or an old/new check that matched. |
| Difference | 4 | 1 intentional ee5/main generation difference (retired `nodeAgentSlots` update) and 3 recorded package differences below (the old npm wrapper lifecycle and two credential-helper paths). |
| Not checked | 1 | `lib/server-frame/feature-routes-runtime.js` route registration is not comparable through the packaged server; its idle methods matched and the reason is recorded below. |
| **Total JS paths** | **1659** | 1017 baseline + 23 main + 614 same check + 4 differences + 1 explicit reason = 1659. |

The raw full run recorded 1016 baseline-same paths and 2 own differences (including the intentional one below): the extra one was `lib/guests/package-watch.js`, whose watch-failure test hit Vite's 30 s timeout while the machine was heavily loaded. Rerunning `package-watch.test.js` alone passed all 11 tests in 15.6 s, so the table counts that path as same and reports the raw number here.

For the 618 paths that had no reference test:

| Result | Paths |
|---|---:|
| Same by old/new check or identity | 614 |
| Difference | 3 |
| Not checked (explicit reason below) | 1 |

### Audit of the 100 paths previously marked not checked

All 100 are now classified. Counts: 30 type-only/no-runtime-export modules,
30 vendor account-core sources identical to the old tree, 11 other source-identical
modules, 2 byte-identical built files, 2 thin entry re-exports with the same five
runtime exports, 21 behavioural modules whose old/new outputs matched, 3 recorded
differences, and 1 path with an explicit registration-coverage reason.

#### Same: 96 paths

**Type-only modules with no runtime exports (30).** Old build has `export {};`
(no runtime export), new build is empty (no runtime export); checked by import
inventory on both packages.

```
lib/account-sync/adapters/services.js
lib/browser-control/http-contracts.js
lib/client-auth/contracts.js
lib/dev-tunnel/contracts.js
lib/diagnostics/contracts.js
lib/event-stream/contracts.js
lib/git/network-storage-contracts.js
lib/guests/contracts.js
lib/guests/session-events-contracts.js
lib/guests/surface-contracts.js
lib/message-search/contracts.js
lib/notifications/contracts.js
lib/openchamber-control/contracts.js
lib/opencode-trust/contracts.js
lib/opencode/config-v2-contracts.js
lib/opencode/health-contract.js
lib/permission-auto-accept/contracts.js
lib/quota/credentials/contracts.js
lib/quota/utils/contracts.js
lib/routing/contracts.js
lib/session-folders/contracts.js
lib/session-knowledge/contracts.js
lib/session-warming/contracts.js
lib/share-pages/contracts.js
lib/source-control/binding-types.js
lib/spaces/code-out-contracts.js
lib/spaces/command-contracts.js
lib/tracked-items/contracts.js
lib/tunnels/contracts.js
lib/upstreams/contracts.js
```

**`vendor/account-core` sources identical to old (30).** Every built module's
source file in `packages/account-core/src` is byte-identical to the old tree's
source, and all 30 old/new runtime export-name lists are equal.

```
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

**Other source-identical modules (11).** The old and new source files are
byte-identical.

```
lib/dictation/local/multilingual-tts.js
lib/directory-reachability/thread-pool.js
lib/magic-prompts/service.js
lib/opencode-trust/mcp-writes.js
lib/opencode/darwin-managed-process.js
lib/opencode/inherited-canonical.js
lib/opencode/launch-contract.js
lib/opencode/login-shell-env.js
lib/opencode/provider-unprojected-fields.js
lib/opencode/skill-paths.js
lib/opencode/windows-registry-path.js
```

**Byte-identical built files (2).**

```
lib/spaces/gatekeeper-program.cjs
lib/terminal/conpty/loader.cjs
```

**Entry runtime re-exports with identical exports (2).** `runtime.js` and
`bundle.js` both export the same five runtime names as old `index.js`; the
package's `check-exports.mjs` verifies the same function identities.

```
bundle.js
runtime.js
```

**Behavioural modules matched old vs new (21).**

| Path | Proof (same output, exit code or asserted result on both builds) |
|---|---|
| `lib/desktop-host/options.js` | `audit-behavior.mjs`: option application, control keys and method results identical. |
| `lib/desktop-update-idle.js` | `audit-behavior.mjs`: 11 session activity cases identical. |
| `lib/dictation/local/espeak-phonemizer.js` | `test-espeak.mjs`: identical phonemizer outputs. |
| `lib/dictation/local/holos.js` | `check-local-speech-engine.mjs`: passes on new; passes on old with its oracle argument. |
| `lib/dictation/local/japanese-readings.js` | `audit-behavior.mjs`: identical readings/edge results. |
| `lib/dictation/local/sherpa-tts.js` | `test-sherpa.mjs` with fake native module: identical after temp-path normalisation. |
| `lib/dictation/local/worker-process.js` | `audit-worker.mjs`: identical IPC responses and exit codes. |
| `lib/dictation/local/worker-runtime.js` | `audit-worker.mjs`: identical IPC responses and exit codes. |
| `lib/environment/composition.js` | `audit-env-compose.mjs`: same runtime keys and registered route call. |
| `lib/git/ssh-wrapper-runtime.js` | `check-git-ssh.mjs`: passes on new; same output on old with `--oracle`. |
| `lib/git/ssh-wrapper.js` | `check-git-ssh.mjs`: passes on new; same output on old with `--oracle`. |
| `lib/machine-work/provision-jobs.js` | `check-machine-work.mjs`: 160 groups match. |
| `lib/outbound-proxy-runtime.js` | `audit-behavior.mjs`: identical proxy values/warnings across invalid and saved values. |
| `lib/project-identity/routes.js` | `audit-behavior.mjs`: same route keys and response values. |
| `lib/server-frame/bootstrap-runtime.js` | `audit-bootstrap.mjs`: same HTTP settings, setup result, dependency and app call order. |
| `lib/server-frame/cli-options.js` | `audit-behavior.mjs`: identical parsed options/errors. |
| `lib/session-knowledge/guards.js` | `audit-behavior.mjs`: identical guard results. |
| `lib/trackers/extension-sites.js` | `check-trackers.mjs`: 153 steps and 7 logs match. |
| `lib/workflows/engine/agent-runner.js` | `check-workflow-run.mjs`: 11 reports, 14 answers, 18 run steps match. |
| `lib/workflows/engine/execution.js` | `check-workflow-run.mjs`: same differential result. |
| `lib/workflows/engine/questions.js` | `check-workflow-run.mjs`: same differential result. |

#### Recorded differences: 3 paths

| Path | Difference in words | Status |
|---|---|---|
| `index.js` | Valid start/stop, signal listeners (unchanged), duplicate-start error, steady health/auth responses, SSE auth, and repeated start were compared on both packages. Old `startWebUiServer` returned five extra controller members (`getOpenCodeProcessInfo`, `getTunnelUrl`, `getQuitRiskStatus`, `getUpdateIdleStatus`, `getWorkingSessions`); new returns the documented embedded handle (10 keys). Invalid port/host errors and the duplicate-start message differ; old shutdown left the listening server open and failed restart after an error, while new closes and restarts cleanly. New also did not pass caller `OPENCHAMBER_RUNTIME` into the child (old runtime web vs new desktop when a desktop token is used). | Recorded; new fixes the old shutdown/restart defect. The missing controller members and runtime forwarding are left for the lead's decision (desktop Blood uses its own handle). |
| `lib/git/credential-helper.js` | Normal requests match; for a broker answer over 64 KiB, old truncates/accepts it with exit 0 while new exits 1. | Old unsafe behaviour not restored. |
| `lib/git/credential-helper-runtime.js` | Same oversized broker answer difference as `credential-helper.js`. | Old unsafe behaviour not restored. |

`OPENCHAMBER_DIST_DIR` was found missing during `check-frame-routes.mjs` on the
new package (the old server served the named dist; new Blood used the
component dist). This audit took that fix in `server/access.blood`: Blood now
honours a non-empty `OPENCHAMBER_DIST_DIR` ahead of its local dist, resolving
it relative to the working folder as the old package did, and an explicit
override bypasses the installed-dist path rule. A review then showed the
override was still stricter than old for a missing or symlinked dist folder
and for symlinked pages/assets; those now follow links and allow a missing
folder only for the explicit variable, while the built-in pages keep their
rule. Proof: the same temporary dist folder containing `index.html`,
`other.html`, `sw.js` and `assets/a.js` was served by old and rebuilt Blood
through the package API with `OPENCHAMBER_DIST_DIR` set; all four returned the
same 200 status, content-type and body on both. A missing folder starts and
answers 404 pages with a working API; a symlinked dist folder and symlinked
`index.html`/`assets/a.js` serve the linked files on both.

#### Explicit reason: 1 path

| Path | Why not checked | What was checked |
|---|---|---|
| `lib/server-frame/feature-routes-runtime.js` | Its `registerRoutes` only composes route modules for an embedding server; the new package's `index.js` dispatches through Blood, so `check-frame-routes.mjs` gets an empty `expressApp` and cannot compare route registration. An old server with the new frame modules overlaid did not finish within 7 minutes (it started and answered both passes then stalled before output), and the package documentation says that script is only for 2.12.1 or an overlaid copy. | `audit-feature-idle.mjs`: all five runtime keys, both unsupported errors (name/message/code/status) and `publishRepositoryCredentialEndpoint`/`stopFolderWatches` results match old exactly. |

### Other check findings

- `check-spaces.mjs` expected installed gatekeeper results
  `[200,200,400,400]` while its own old oracle expects `[200,200,200,400]`;
  new `lib/spaces/gatekeeper-program.cjs` is byte-identical to old and returns
  `[200,200,200,400]` on both. The expectation now matches parity and the
  script passes on the installed package.
- `check-frame-routes.mjs` no longer asserts an Express route count. It now
  verifies the served page and passes on old and new packages; old reports
  1202/1199 routes, new reports 0 because Blood routes requests.
- The embedded npm bridge lost the client address, so login attempts counted
  under the no-IP bucket: new allowed three wrong passwords and locked on the
  fourth, old allowed ten and locked on the eleventh. Both servers now
  allow ten wrong attempts, answer 429 on the eleventh and re-admit after
  `Retry-After: 900` seconds.
- The bridge names the accepted socket address in `x-openchamber-embedded-peer`,
  which it always drops from the client, and passes forwarding headers through
  untouched. An invented `x-forwarded-for` had made every local request look
  proxied: secrets typed at `http://localhost` were refused and people behind
  one local proxy shared a login limit. Project secrets and the full `/health`
  were closed to local callers even before that. 65 identical requests from
  loopback, a local proxy and a LAN address now give the old answers.
- Static edge paths now answer as old: `/.hidden.html`, `/%zz`,
  `/..%2Fprivate`, `/a%00` and `/.env` serve the SPA page (200); a malformed
  asset path such as `/missing%zz.js` gets the old Express 404 page. The npm
  bridge rewrites a malformed percent target before Blood's stricter parser,
  and `ocstatic` follows links only for an explicit `OPENCHAMBER_DIST_DIR`.
- The two credential-helper wrappers keep the new 64 KiB broker bound. A normal
  Git push cannot reach it: the credential protocol carries a username and a
  provider token of at most a few hundred bytes, not a 64 KiB body. Old
  truncated an oversized broker answer and exited 0; new exits 1.
- `check-isolated-engine.mjs` exit 0: `{"available":true,"version":"29.1.3","os":"linux","arch":"amd64","hostIsolation":true}`,
  offline command produced `offline`; container removed.
- `check-isolated-place.mjs` exit 0, including its Docker section.
