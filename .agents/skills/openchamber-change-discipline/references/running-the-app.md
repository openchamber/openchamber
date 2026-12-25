# Running the app to prove a change

Choose the smallest runtime that reproduces the behavior. Reuse a compatible isolated instance you control or start one on free ports.

Dev, verify, React Lab app, web builds and Electron can rewrite the same built-in extensions or staged OpenCode server. Use a separate worktree with its own dependencies and outputs for concurrent preparation, or reuse matching artifacts. Give each run its own ports, profile and data.

Verify and React Lab app share two stand slots by default across worktrees using the same user's temporary directory. `--keep` holds a slot until shutdown. `--attach` reuses a stand and the component lab runs outside the queue. Both still consume resources.

Automate Chrome on macOS with `--disable-features=MacAppCodeSignClone` to avoid leaving large app copies in `$TMPDIR` after forced stops.

Run automated React Lab checks headless, the default in both modes. Use `--headed` for visible interaction or checks that need a real compositor. App `--keep` alone stays headless. Follow [React Lab cleanup](../../../../tools/react-lab/README.md#cleanup) even after errors or a forced stop.

| Change lives in | Run it with |
|---|---|
| Component layout or interaction reproducible with synthetic props and providers | [React Lab component scene](../../../../tools/react-lab/README.md): Inspect the requested state and interaction. For a visual comparison `start` captures the baseline and `after` the change; look at both frames. A pixel diff alone proves only that pixels changed. Use `replay` for a fresh mount. Finish with `close` even if `after` fails. |
| Chat, composer or Git diff that needs the surrounding web app | [React Lab app](../../../../tools/react-lab/app/README.md) opens a fixture session in `chat`, `diff` or `split`. Inspect the result yourself. It runs no verify assertions. For interaction, run `--keep` in a background shell job and send SIGTERM to its printed `pid` when done. |
| User flow a verify scenario already exercises and checks | Run [the matching scenario](../../../../scripts/verify/DOCUMENTATION.md) with `bun run verify -- <id>`. |
| Shared UI or server behavior the scene, fixture or scenario cannot reproduce | `OPENCHAMBER_HMR_UI_PORT=<port> OPENCHAMBER_HMR_API_PORT=<port> bun run dev`, then the browser panel at `http://localhost:<ui-port>`. For real sessions, turns or extensions, use the isolated setup below. |
| Mobile web | The same server at `/mobile.html`, the panel at the mobile viewport |
| Electron main, preload, native windows | `electron:dev` with a debugging port, driven over CDP (`desktop-shell`, *Validation*) |
| The in-app browser panel and its agent actions | `electron:dev`, then the actions through that instance's control route (`packages/web/server/lib/browser-control/DOCUMENTATION.md`) |
| VS Code extension host or webview | `vscode:dev` with a debugging port, driven over CDP (`packages/vscode/README.md`) |
| Behavior only the packaged app has: client auth headers, the updater | The installed app over CDP (`desktop-shell`, *Validation*) |
| Capacitor shell | The iOS Simulator (`serve-sim`); timing, motion and keyboard latency on a device (`performance-engineering`, `references/ios-webkit.md`) |
| Pure logic | A deterministic test that fails without the change |

A scenario with real sessions, OpenCode turns or extensions runs in an isolated dev instance, set up and driven as `live-dev-instance.md` describes: a plain `bun run dev` writes the user's own settings and sessions.

Open Vite through `localhost` in the desktop browser panel: the desktop app lifts Chromium's connection cap for `127.0.0.1`, and the panel then overruns Vite and resets connections. Reuse a matching desktop build where packaging is unchanged. Stop each instance by its own process id or process group, never by a name pattern that would stop someone else's.

The panel's browser actions run in the app the agent itself works from, so they cannot reach a change to the panel's own code until that app is rebuilt; the `electron:dev` route above covers it before.


## Refactoring under the behavior net

For a split, move or rewrite, an existing test that covers the full contract is enough on the edited code. For gaps in coverage or a direct comparison of user flows, run the same scenario on both versions, e.g. `bun run verify -- composer.send chat.footer`. Reuse matching evidence. A detached worktree can supply a missing baseline after editing. Isolate any baseline failure that could hide a regression.

Use `bun run verify -- --list composer` to find a zone and `bun run verify -- --changed --list` to see what the diff selects. A green run with zero scenarios proves nothing. For new app scenarios see `scripts/verify/DOCUMENTATION.md`. Keep `sources` current through renames and splits. When markup moves, adjust selectors in `vocabulary.json` without weakening what the scenario checks.

`bun run verify -- --changed` runs scenarios mapped to the diff in an isolated instance. Resolve new failures and flag affected behavior left unverified. For a large merge or release with push and CI authorization, `gh workflow run "pr checks" --ref <branch>` can run it on the pushed branch. Confirm a positive scenario count in the log.

For long runs use a background command and continue independent work. `--attach <run>/stand.json` reuses a kept stand. Account for shared artifacts and stand slots described above and wait for required results before claiming success.
