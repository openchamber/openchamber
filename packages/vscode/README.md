# OpenChamber VS Code Extension

[![GitHub stars](https://img.shields.io/github/stars/openchamber/openchamber?style=flat&logo=data%3Aimage%2Fsvg%2Bxml%3Bbase64%2CPHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIzMiIgaGVpZ2h0PSIzMiIgZmlsbD0iI2YxZWNlYyIgdmlld0JveD0iMCAwIDI1NiAyNTYiPjxwYXRoIGQ9Ik0yMjkuMDYsMTA4Ljc5bC00OC43LDQyLDE0Ljg4LDYyLjc5YTguNCw4LjQsMCwwLDEtMTIuNTIsOS4xN0wxMjgsMTg5LjA5LDczLjI4LDIyMi43NGE4LjQsOC40LDAsMCwxLTEyLjUyLTkuMTdsMTQuODgtNjIuNzktNDguNy00MkE4LjQ2LDguNDYsMCwwLDEsMzEuNzMsOTRMOTUuNjQsODguOGwyNC42Mi01OS42YTguMzYsOC4zNiwwLDAsMSwxNS40OCwwbDI0LjYyLDU5LjZMMjI0LjI3LDk0QTguNDYsOC40NiwwLDAsMSwyMjkuMDYsMTA4Ljc5WiIgb3BhY2l0eT0iMC4yIj48L3BhdGg%2BPHBhdGggZD0iTTIzOS4xOCw5Ny4yNkExNi4zOCwxNi4zOCwwLDAsMCwyMjQuOTIsODZsLTU5LTQuNzZMMTQzLjE0LDI2LjE1YTE2LjM2LDE2LjM2LDAsMCwwLTMwLjI3LDBMOTAuMTEsODEuMjMsMzEuMDgsODZhMTYuNDYsMTYuNDYsMCwwLDAtOS4zNywyOC44Nmw0NSwzOC44M0w1MywyMTEuNzVhMTYuMzgsMTYuMzgsMCwwLDAsMjQuNSwxNy44MkwxMjgsMTk4LjQ5bDUwLjUzLDMxLjA4QTE2LjQsMTYuNCwwLDAsMCwyMDMsMjExLjc1bC0xMy43Ni01OC4wNyw0NS0zOC44M0ExNi40MywxNi40MywwLDAsMCwyMzkuMTgsOTcuMjZabS0xNS4zNCw1LjQ3LTQ4LjcsNDJhOCw4LDAsMCwwLTIuNTYsNy45MWwxNC44OCw2Mi44YS4zNy4zNywwLDAsMS0uMTcuNDhjLS4xOC4xNC0uMjMuMTEtLjM4LDBsLTU0LjcyLTMzLjY1YTgsOCwwLDAsMC04LjM4LDBMNjkuMDksMjE1Ljk0Yy0uMTUuMDktLjE5LjEyLS4zOCwwYS4zNy4zNywwLDAsMS0uMTctLjQ4bDE0Ljg4LTYyLjhhOCw4LDAsMCwwLTIuNTYtNy45MWwtNDguNy00MmMtLjEyLS4xLS4yMy0uMTktLjEzLS41cy4xOC0uMjcuMzMtLjI5bDYzLjkyLTUuMTZBOCw4LDAsMCwwLDEwMyw5MS44NmwyNC42Mi01OS42MWMuMDgtLjE3LjExLS4yNS4zNS0uMjVzLjI3LjA4LjM1LjI1TDE1Myw5MS44NmE4LDgsMCwwLDAsNi43NSw0LjkybDYzLjkyLDUuMTZjLjE1LDAsLjI0LDAsLjMzLjI5UzIyNCwxMDIuNjMsMjIzLjg0LDEwMi43M1oiPjwvcGF0aD48L3N2Zz4%3D&logoColor=FFFCF0&labelColor=100F0F&color=66800B)](https://github.com/openchamber/openchamber/stargazers)
[![GitHub release](https://img.shields.io/github/v/release/openchamber/openchamber?style=flat&logo=data%3Aimage%2Fsvg%2Bxml%3Bbase64%2CPHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIzMiIgaGVpZ2h0PSIzMiIgZmlsbD0iI2YxZWNlYyIgdmlld0JveD0iMCAwIDI1NiAyNTYiPjxwYXRoIGQ9Ik0xMjgsMTI5LjA5VjIzMmE4LDgsMCwwLDEtMy44NC0xbC04OC00OC4xOGE4LDgsMCwwLDEtNC4xNi03VjgwLjE4YTgsOCwwLDAsMSwuNy0zLjI1WiIgb3BhY2l0eT0iMC4yIj48L3BhdGg%2BPHBhdGggZD0iTTIyMy42OCw2Ni4xNSwxMzUuNjgsMThhMTUuODgsMTUuODgsMCwwLDAtMTUuMzYsMGwtODgsNDguMTdhMTYsMTYsMCwwLDAtOC4zMiwxNHY5NS42NGExNiwxNiwwLDAsMCw4LjMyLDE0bDg4LDQ4LjE3YTE1Ljg4LDE1Ljg4LDAsMCwwLDE1LjM2LDBsODgtNDguMTdhMTYsMTYsMCwwLDAsOC4zMi0xNFY4MC4xOEExNiwxNiwwLDAsMCwyMjMuNjgsNjYuMTVaTTEyOCwzMmw4MC4zNCw0NC0yOS43NywxNi4zLTgwLjM1LTQ0Wk0xMjgsMTIwLDQ3LjY2LDc2bDMzLjktMTguNTYsODAuMzQsNDRaTTQwLDkwbDgwLDQzLjc4djg1Ljc5TDQwLDE3NS44MlptMTc2LDg1Ljc4aDBsLTgwLDQzLjc5VjEzMy44MmwzMi0xNy41MVYxNTJhOCw4LDAsMCwwLDE2LDBWMTA3LjU1TDIxNiw5MHY4NS43N1oiPjwvcGF0aD48L3N2Zz4%3D&logoColor=FFFCF0&labelColor=100F0F&color=205EA6)](https://github.com/openchamber/openchamber/releases/latest)
[![Discord](https://img.shields.io/badge/Discord-join.png?style=flat&labelColor=100F0F&color=8B7EC8&logo=discord&logoColor=FFFCF0)](https://discord.gg/ZYRSdnwwKA)
[![Support the project](https://img.shields.io/badge/Support-Project-black?style=flat&labelColor=100F0F&color=EC8B49&logo=patreon&logoColor=FFFCF0)](https://www.patreon.com/openchamber)

Select code in VS Code and ask an agent to explain it or make a change. Review the diff in your editor. For a second opinion, send the same task to several models and compare their solutions side by side.

The extension uses your installed [OpenCode CLI](https://opencode.ai).

![VS Code Extension](https://github.com/openchamber/openchamber/raw/HEAD/packages/vscode/extension.jpg)

**Like the extension? There's also a [desktop app and web version](https://github.com/openchamber/openchamber) with even more features.**

## What you get

- **Chat beside your code** — responsive layout that adapts to narrow and wide panels
- **Run on several models** — send one prompt to several models at once, compare the answers side by side, keep the best or fuse them
- **Right-click actions** — add context, explain selections, and improve code in-place
- **Click-to-open** — file paths in tool output open directly in your editor; edit-style results land in a focused diff view
- **Session editor panel** — keep chat sessions open alongside files
- **Theme-aware** — adapts to your VS Code light, dark, and high-contrast themes

Plus everything from the shared OpenChamber UI: branchable timeline, smart tool UIs, voice mode, Git workflows, and more.

## Commands

With no folder open, new sessions start in Chats. Each chat has its own directory
under `~/.config/openchamber/chats`. Open a workspace folder to use project sessions.

| Command | Description |
|---------|-------------|
| `OpenChamber: Focus Chat` | Focus the chat panel |
| `OpenChamber: New Session` | Start a new chat session |
| `OpenChamber: Open Sidebar` | Open the OpenChamber sidebar |
| `OpenChamber: Run on Several Models` | Open a new tab set up to run one prompt on several models |
| `OpenChamber: Open Session in Editor` | Open current or new session in an editor tab |
| `OpenChamber: Settings` | Open Settings in an editor tab. Repeat invocations reveal the same tab and leave the chat sidebar unchanged. |
| `OpenChamber: Restart API Connection` | Restart the private OpenCode server or reconnect to a shared or external server |
| `OpenChamber: Show OpenCode Status` | Debug info for development or bug reports |
| `OpenChamber: Generate Commit Message` | Fill VS Code's Source Control commit box from staged changes, or unstaged if nothing is staged |

### Right-click menu

Select code in the editor, right-click, and find the **OpenChamber** submenu:

| Action | Description |
|--------|-------------|
| Add to Context | Attach selection to your next prompt |
| Add Comment | Open a comment thread on the selected lines (or, from a line number, on that line). The comment stays anchored in the editor and goes out with your next message as a context card. The gutter `+` does the same once the extension is active. With `openchamber.lineCommentPlacement` set to `chat`, the note is written in the chat composer instead |
| Explain | Ask the agent to explain the selected code |
| Improve Code | Ask the agent to improve the selection in-place |

## Configuration

| Setting | Default | Description |
|---------|---------|-------------|
| `openchamber.apiUrl` | _(empty)_ | URL of an external OpenCode API server. Takes precedence over shared and private startup. Authenticates with `OPENCODE_PASSWORD` (or the legacy `OPENCODE_SERVER_PASSWORD`); when both are unset and the URL points at OpenCode's background service (`opencode service start`), the service's own password is used. |
| `openchamber.opencodeBinary` | _(empty)_ | Absolute path to the `opencode` CLI binary. Useful when PATH lookup fails. Requires window reload to apply. |
| `openchamber.useSharedOpenCodeService` | `false` | Reuse or start the OpenCode background service on the extension host. Reload the window to apply. |
| `openchamber.openSessionsInEditorTabs` | `false` | Keep the sidebar as a session list. Click a session to open it in the current editor group or reveal its existing tab. New sessions and notification actions open there too. Open tabs return when VS Code restores the window. Reload the window after changing this setting. |
| `openchamber.lineCommentPlacement` | `editor` | Where the text of a code comment is written: `editor` opens the native comment thread on the selected lines, `chat` files the comment as context in the chat composer and keeps the anchor in the editor. In `chat` placement the gutter `+` is not offered, because VS Code builds that thread itself with no extension hook to place its text in chat. |

`openchamber.apiUrl` and `openchamber.opencodeBinary` belong to one machine. In a Remote-SSH window the extension ignores the values from your local User settings: set them in the Remote or Workspace tab of the Settings editor. With no value on the server, the extension finds `opencode` there on its own.

Set the shared-service option in VS Code's **User** settings, or in **Remote** settings for SSH, WSL, and dev containers. It is independent of the Desktop switch. The extension leaves the shared service running when you close or reload the window. If it cannot connect, it shows an error; turn the option off and reload to return to a private worker.

npm metadata and OpenCode version checks use the registry from the extension host environment or the user's `.npmrc`, including scoped registries and authentication.

## Requirements

- [OpenCode CLI](https://opencode.ai) installed and available in PATH (or set `OPENCODE_BINARY` env var)
- VS Code 1.85+

<details>
<summary>Development</summary>

```bash
bun install
bun run vscode:dev
```

`bun run vscode:dev` now starts watchers + opens an Extension Development Host automatically. Webview UI changes use Vite HMR automatically.

Optional overrides:

- `OPENCHAMBER_VSCODE_BIN=cursor bun run vscode:dev`
- `OPENCHAMBER_VSCODE_DEV_WORKSPACE=/path/to/workspace bun run vscode:dev`
- `bun run vscode:dev /path/to/workspace`
- `OPENCHAMBER_VSCODE_REMOTE_DEBUGGING_PORT=9334 bun run vscode:dev` runs the host as its own VS Code instance in a throwaway profile, with Chrome DevTools Protocol on that port, even while another VS Code is open. The OpenChamber webview is the `vscode-webview://` iframe target; its document is that target's inner `iframe`. Stopping the script closes the instance and removes the profile. To keep the extension's OpenCode off your own config and sessions, set only `XDG_CONFIG_HOME`, `XDG_DATA_HOME`, `XDG_CACHE_HOME` and `XDG_STATE_HOME`: with a changed `HOME`, VS Code on macOS waits on a keychain prompt at startup and its debugging port never answers.

To package manually:

```bash
bun run --cwd packages/vscode build
cd packages/vscode && bunx vsce package --no-dependencies
```

Install locally: `code --install-extension packages/vscode/openchamber-*.vsix`

The Settings command regression check runs in the real extension host after
`bun run vscode:build`. With an isolated home and OpenCode data directories, run:

```bash
OPENCHAMBER_DISABLE_WEBVIEW_HMR=1 code --disable-extensions --skip-welcome \
  --user-data-dir=/path/to/temporary-profile \
  --extensions-dir=/path/to/temporary-extensions \
  --extensionDevelopmentPath="$PWD/packages/vscode" \
  --extensionTestsPath="$PWD/packages/vscode/src/settings-command.integration.cjs"
```

It checks null and omitted arguments, valid navigation, repeated invocation,
and rejection of malformed navigation. It is separate from `bun run test`
because it needs VS Code's extension API and window.

The managed restart check also runs in the extension host. On macOS or Linux,
use a new test profile with `openchamber.apiUrl` empty and
`openchamber.opencodeBinary` set to `<scratch>/opencode`. Keep your normal `HOME`.
Set `XDG_CONFIG_HOME`, `XDG_DATA_HOME`, `XDG_CACHE_HOME`, `XDG_STATE_HOME` and
`OPENCHAMBER_DATA_DIR` to directories under `<scratch>`. From `packages/vscode`, run:

```bash
bun x esbuild src/opencode-restart.integration.ts --bundle --platform=node \
  --format=cjs --main-fields=module,main --external:vscode --outfile=<scratch>/restart.cjs
```

Use the VS Code launch arguments above with `OPENCHAMBER_RESTART_TEST_DIR` set
to `<scratch>` and `--extensionTestsPath` pointing to `restart.cjs`. The fixture
requires `node` on `PATH`. The test checks that a failed startup reports failure
and that a retry reports success once the server is ready. It then makes the
server exit on its own three times, each time leaving a child that ignores
SIGTERM in its process group. The status must turn to `error` at once, and the
child must get no signal until a start, a Restart or a stop ends it. The second
time a detached descendant also keeps stderr open, so cleanup cannot finish:
the registry entry must stay and Restart must still bring a new server back.
The third time the exit comes while a CLI upgrade holds the manager and a stop
waits behind it. Between the second and third exits it stops the server with
SIGSTOP: the health check must answer false and the status turn to `error`, a
start must keep `error`, and after SIGCONT the health check must answer true
and the status return to `connected`. The test also starts with OpenCode still
running and stderr held open by a detached descendant. Both Stop and Restart
must report the cleanup timeout and keep the registry record.

</details>

## License

MIT
